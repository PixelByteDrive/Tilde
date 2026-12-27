import { connectedMailboxes, getMailbox, saveSyncCursor } from '@tilde/db';
import type { Folder, InboundMessage, MailTransport } from '@tilde/transports';
import { type IngestDeps, ingestMessage } from './incoming';
import { type Mailbox, openTransport } from './mailbox';

/** What mailboxes.sync_cursor holds. Null means nobody has chosen how to start yet. */
interface SyncState {
  /** Transport cursor for the inbox. */
  inbox: string | null;
  /** Transport cursor for the Sent folder. Unset on mailboxes connected before it was read. */
  sent?: string;
  /** Start fresh: nothing received before this is ever filed. */
  since?: string;
  /** Present while history is being imported. */
  import?: { sent: string | null; end: Record<Folder, string> };
}

/** Allows for the mail server's clock being behind ours. */
const CLOCK_SKEW_MS = 5 * 60_000;

/**
 * Chooses how a newly connected mailbox starts. `fresh` files only mail arriving from now
 * on. `import` also brings in the inbox and Sent folder as closed, read conversations. The
 * sync job does the work, and resumes it if interrupted.
 */
export async function connectMailbox(
  deps: IngestDeps,
  mailboxId: number,
  mode: 'import' | 'fresh',
  open = openTransport,
) {
  const mailbox = await getMailbox(deps.db, mailboxId);
  if (!mailbox) throw new Error(`Mailbox ${mailboxId} not found`);
  const transport = await open(mailbox, deps.storage, deps.secretKey);
  const inbox = await transport.latestCursor('inbox');
  const state: SyncState =
    mode === 'fresh'
      ? { inbox, sent: await transport.latestCursor('sent'), since: new Date().toISOString() }
      : {
          inbox: null,
          import: { sent: null, end: { inbox, sent: await transport.latestCursor('sent') } },
        };
  if (!(await saveSyncCursor(deps.db, mailboxId, mailbox.syncCursor, JSON.stringify(state)))) {
    throw new Error(`Mailbox ${mailboxId} changed while connecting. Try again.`);
  }
}

/**
 * Files everything waiting in one mailbox. The cursor is saved only after the mail before
 * it is stored. Do not run two of these for one mailbox at once.
 */
export async function syncMailbox(
  deps: IngestDeps,
  mailboxId: number,
  transport: MailTransport,
  stopped: () => boolean = () => false,
) {
  const mailbox = await getMailbox(deps.db, mailboxId);
  if (!mailbox?.syncCursor) return;
  let saved = mailbox.syncCursor;
  const state = JSON.parse(saved) as SyncState;

  /** False if someone reconnected the mailbox meanwhile, which ends this run. */
  async function save() {
    const next = JSON.stringify(state);
    if (next !== saved && !(await saveSyncCursor(deps.db, mailboxId, saved, next))) return false;
    saved = next;
    return true;
  }

  if (state.import && !(await importHistory(deps, mailbox, transport, state, save, stopped)))
    return;

  const earliest = state.since ? Date.parse(state.since) - CLOCK_SKEW_MS : 0;

  /** Files a folder's new mail. False if the run has to end. */
  async function follow(folder: Folder) {
    while (!stopped()) {
      const cursor = state[folder] ?? null;
      const { messages, nextCursor } = await transport.fetchSince(cursor, { folder });
      for (const message of messages) {
        if (stopped()) return false;
        // Only matters if the server renumbers the folder and offers old mail again.
        if (message.receivedAt.getTime() < earliest) continue;
        const source = folder === 'sent' ? 'live-sent' : 'live';
        await ingestMessage(deps, mailbox!, message, source);
      }
      const done = messages.length === 0 && nextCursor === cursor;
      state[folder] = nextCursor;
      if (!(await save())) return false;
      if (done) return true;
    }
    return false;
  }

  // The inbox first, so a reply in Sent finds what it answers.
  if (!(await follow('inbox'))) return;
  if (state.sent === undefined) {
    state.sent = await transport.latestCursor('sent');
    await save();
  } else {
    await follow('sent');
  }
}

/** Reads both folders side by side, oldest first, so that replies find what they answer. */
async function importHistory(
  deps: IngestDeps,
  mailbox: Mailbox,
  transport: MailTransport,
  state: SyncState,
  save: () => Promise<boolean>,
  stopped: () => boolean,
) {
  const history = state.import!;
  const folders = (['sent', 'inbox'] as const).map((folder) => ({
    folder,
    cursor: folder === 'sent' ? history.sent : state.inbox,
    queue: [] as InboundMessage[],
    done: false,
  }));

  while (!stopped()) {
    for (const f of folders) {
      if (f.done || f.queue.length > 0) continue;
      // The last batch is stored, so its position can be saved.
      if (f.folder === 'sent') history.sent = f.cursor;
      else state.inbox = f.cursor;
      if (!(await save())) return false;
      const batch = await transport.fetchSince(f.cursor, {
        folder: f.folder,
        upTo: history.end[f.folder],
      });
      f.done = batch.messages.length === 0 && batch.nextCursor === f.cursor;
      f.cursor = batch.nextCursor;
      f.queue = batch.messages;
    }
    const waiting = folders.filter((f) => f.queue.length > 0);
    if (waiting.length === 0) {
      if (folders.every((f) => f.done)) break;
      continue;
    }
    // Sent comes first in the list, so it wins a tie.
    const next = waiting.reduce((a, b) =>
      b.queue[0]!.receivedAt < a.queue[0]!.receivedAt ? b : a,
    );
    await ingestMessage(deps, mailbox, next.queue.shift()!, `import-${next.folder}`);
  }
  if (stopped()) return false;

  state.inbox = history.end.inbox;
  state.sent = history.end.sent;
  delete state.import;
  return save();
}

/** Watches every connected mailbox and files new mail. Returns a function that stops. */
export function startIngest(
  deps: IngestDeps,
  { open = openTransport, refreshMs = 60_000 } = {},
): () => Promise<void> {
  interface Watched {
    credentialsRef: string | null;
    stop: () => Promise<void>;
  }
  const watched = new Map<number, Watched>();
  let stopped = false;

  async function watch(mailbox: Mailbox) {
    const { id, credentialsRef } = mailbox;
    const transport = await open(mailbox, deps.storage, deps.secretKey);
    let running: Promise<void> | undefined;
    let again = false;
    let closed = false;
    // One sync at a time. A change seen during a run causes one more run.
    function sync() {
      again = true;
      running ??= (async () => {
        while (again && !closed) {
          again = false;
          await syncMailbox(deps, id, transport, () => closed).catch((error: Error) => {
            // Query errors carry mail contents, so log only the underlying cause.
            console.error(
              `Mailbox ${id}: sync failed: ${((error.cause ?? error) as Error).message}`,
            );
          });
        }
        running = undefined;
      })();
    }
    const unwatch = transport.watch(sync);
    watched.set(id, {
      credentialsRef,
      async stop() {
        closed = true;
        await unwatch();
        await running;
      },
    });
    sync();
  }

  async function refresh() {
    for (const mailbox of await connectedMailboxes(deps.db)) {
      const current = watched.get(mailbox.id);
      if (stopped || current?.credentialsRef === mailbox.credentialsRef) continue;
      await current?.stop();
      watched.delete(mailbox.id);
      await watch(mailbox).catch((error: Error) =>
        console.error(`Mailbox ${mailbox.id}: cannot open: ${error.message}`),
      );
    }
  }

  let refreshing: Promise<void> | undefined;
  function tick() {
    refreshing ??= refresh()
      .catch((error: Error) => console.error(`Cannot list mailboxes: ${error.name}`))
      .finally(() => (refreshing = undefined));
  }
  tick();
  const timer = setInterval(tick, refreshMs);

  return async () => {
    stopped = true;
    clearInterval(timer);
    await refreshing;
    await Promise.all([...watched.values()].map((w) => w.stop()));
  };
}
