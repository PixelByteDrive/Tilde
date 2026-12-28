import type { Draft as Saved, DraftRecipients, Upload } from '@tilde/shared';
import { MAX_FILE_BYTES, MAX_FILES, MAX_MESSAGE_BYTES } from '@tilde/shared/files';
import { strings } from '@tilde/shared/strings';
import { ApiError } from './api';
import { uuid } from './lib/uuid';

/**
 * What someone is writing, and keeping it on the server. Drafts live outside the components that
 * show them, so that leaving a ticket or closing a window never drops what is not saved yet.
 *
 * Two tabs may have the same draft open. Every save names the version it was written on top of,
 * and the server refuses one that is not on top of the latest. A tab with nothing unsaved quietly
 * follows the latest version. One with unsaved text asks which of the two to keep.
 */

/** Which draft: the reply or note on a ticket, or a new message. */
export type Place = { conversationId: number; kind: 'reply' | 'note' } | { id: string };

export interface Body {
  html: string;
  /** Null until someone changes who a reply goes to. */
  recipients: DraftRecipients | null;
  subject: string;
  mailboxId: number | null;
  leaveOutSignature: boolean;
  /** The ticket this sends something on from. */
  forwardOf: number | null;
  files: Upload[];
}

export type Saving = Omit<Body, 'files'> & {
  uploadIds: number[];
  /** The version this was written on top of. */
  base: string | null;
  version: string;
};

/** A save that was not on top of the latest version, which is null if that was sent or discarded. */
export class Stale extends Error {
  constructor(readonly latest: Saved | null) {
    super(strings.errors.draftChanged);
  }
}

export interface Remote {
  /** With `leaving`, the page is going away and will not see the answer. */
  save(place: Place, draft: Saving, leaving?: boolean): Promise<Saved>;
  discard(id: string, version: string): Promise<void>;
  upload?(
    file: File,
    options: { signal: AbortSignal; onProgress: (percent: number) => void },
  ): Promise<Upload>;
}

export interface Uploading {
  key: string;
  filename: string;
  size: number;
  percent: number;
}

/** A file that is not attached, and why. `file` is there when trying again can help. */
export interface Refused {
  key: string;
  filename: string;
  reason: string;
  file?: File;
}

export interface State {
  body: Body;
  /** `conflict`: another tab saved a newer version, and someone has to choose. */
  status: 'clean' | 'unsaved' | 'failed' | 'conflict';
  /** The server has a version of it. */
  stored: boolean;
  sending: boolean;
  /** Goes up when the text changes other than by typing, so the editor has to load it. */
  epoch: number;
  /** Why the last save failed. */
  error?: Error;
  /** In a conflict, the other version. Null if it was sent or discarded. */
  other?: Saved | null;
  uploading: Uploading[];
  refused: Refused[];
}

/** What to send. */
export interface Outgoing {
  body: Body;
  draftVersion?: string;
  requestId: string;
}

const SAVE_AFTER_MS = 800;
const RETRY_MS = [2000, 5000, 15_000, 30_000];
/** What browsers still send for a page that is going away. */
const LEAVING_LIMIT = 60_000;

const EMPTY: Body = {
  html: '',
  recipients: null,
  subject: '',
  mailboxId: null,
  leaveOutSignature: false,
  forwardOf: null,
  files: [],
};

export const hasText = (html: string) => html.replace(/<[^>]*>/g, '').trim() !== '';

/** Nothing worth keeping: no text, files, subject or people. */
export function isBlank({ html, files, subject, recipients }: Body) {
  const people = recipients
    ? [...recipients.to, ...recipients.cc, ...recipients.bcc, ...Object.values(recipients.typed)]
    : [];
  return !hasText(html) && files.length === 0 && !subject.trim() && !people.some(Boolean);
}

/** Whether trying the same thing again later can help. */
const passing = (error: unknown) =>
  !(error instanceof ApiError) || error.status >= 500 || error.status === 429;

export class Draft {
  state: State = {
    body: EMPTY,
    status: 'clean',
    stored: false,
    sending: false,
    epoch: 0,
    uploading: [],
    refused: [],
  };
  /** How many components show it. */
  watchers = 0;
  private listeners = new Set<() => void>();
  /** The version on the server that `state.body` was written on top of. */
  private base: string | null = null;
  private id: string | null = null;
  /** Versions this tab has made, to know one of its own whose answer was lost. */
  private made = new Set<string>();
  private saving?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private tries = 0;
  /** When this last changed on the server by our doing, on the clock of `Drafts`. */
  private touched = 0;
  private uploads = new Map<string, AbortController>();
  /** The same key is sent again if a send is retried, so it cannot go out twice. */
  private requestId = uuid();

  constructor(
    public place: Place,
    private all: Drafts,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private set(change: Partial<State>) {
    this.state = { ...this.state, ...change, stored: this.base !== null };
    for (const listener of this.listeners) listener();
    this.all.changed(this);
  }

  get blank() {
    return isBlank(this.state.body) && this.state.uploading.length === 0;
  }

  /** There is something here that the server does not have. */
  get unsaved() {
    return this.state.status !== 'clean' || this.state.uploading.length > 0;
  }

  /** Leaving the page now would lose something. */
  get atRisk() {
    const { status, uploading, body } = this.state;
    if (status === 'failed' || status === 'conflict' || uploading.length > 0) return true;
    return status === 'unsaved' && (!!this.saving || body.html.length > LEAVING_LIMIT / 2);
  }

  change(change: Partial<Body>) {
    if (this.state.sending) return;
    this.requestId = uuid();
    const body = { ...this.state.body, ...change };
    if (this.state.status === 'conflict') return this.set({ body });
    this.set({ body, status: 'unsaved', error: undefined });
    this.tries = 0;
    this.saveIn(SAVE_AFTER_MS);
  }

  /**
   * Fills it in to begin with. Nothing is saved until someone changes it, so closing it untouched
   * leaves no draft behind.
   */
  begin(body: Partial<Body>) {
    this.set({ body: { ...this.state.body, ...body }, epoch: this.state.epoch + 1 });
  }

  /** Nobody has changed it, and the server does not have it. */
  get untouched() {
    return this.state.status === 'clean' && !this.state.stored && !this.state.sending;
  }

  /** Brings back what was discarded. */
  restore(body: Body) {
    this.set({ epoch: this.state.epoch + 1 });
    this.change(body);
  }

  private saveIn(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), ms);
  }

  /** Saves now, if there is anything to save. Never throws: `state` says how it went. */
  async save(leaving = false): Promise<void> {
    clearTimeout(this.timer);
    if (this.saving) {
      await this.saving;
      // What changed meanwhile has been given a timer of its own, unless nobody waits for it.
      if (this.state.status !== 'unsaved') return;
    }
    const { status, sending } = this.state;
    if (sending || (status !== 'unsaved' && status !== 'failed')) return;
    this.saving = this.saveOnce(leaving).finally(() => (this.saving = undefined));
    await this.saving;
  }

  private async saveOnce(leaving: boolean) {
    const { body } = this.state;
    const { files, ...rest } = body;
    this.touched = this.all.tick();
    try {
      if (isBlank(body)) {
        if (this.base) await this.all.remote.discard(this.id!, this.base);
        this.base = null;
      } else {
        const version = uuid();
        this.made.add(version);
        const uploadIds = files.map((file) => file.id);
        const saving = { ...rest, uploadIds, base: this.base, version };
        const saved = await this.all.remote.save(this.place, saving, leaving);
        this.base = saved.version;
        this.id = saved.id;
      }
      this.tries = 0;
      const same = this.state.body === body;
      this.set({ status: same ? 'clean' : 'unsaved', error: undefined });
      if (!same) this.saveIn(SAVE_AFTER_MS);
    } catch (error) {
      if (error instanceof Stale) {
        if (error.latest && this.made.has(error.latest.version)) {
          // Our own earlier save, whose answer never arrived.
          this.base = error.latest.version;
          this.id = error.latest.id;
          this.saveIn(0);
        } else this.set({ status: 'conflict', other: error.latest, error: undefined });
      } else {
        this.set({ status: 'failed', error: error as Error });
        if (passing(error)) this.saveIn(RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)]!);
      }
    } finally {
      this.touched = this.all.tick();
    }
  }

  /** What the server had at `asked`. Null for no draft. */
  received(latest: Saved | null, asked: number) {
    // An answer from before our own last save says nothing new.
    if (asked < this.touched || this.saving || this.state.sending) return;
    if (this.state.status === 'conflict') return this.set({ other: latest });
    if (this.state.status !== 'clean' || (latest?.version ?? null) === this.base) return;
    this.adopt(latest);
  }

  /** Takes over a version from the server in place of what is here. */
  private adopt(latest: Saved | null) {
    clearTimeout(this.timer);
    this.base = latest?.version ?? null;
    this.id = latest?.id ?? null;
    this.requestId = uuid();
    const { html, recipients, subject, mailboxId, leaveOutSignature, forwardOf, files } =
      latest ?? EMPTY;
    this.set({
      body: { html, recipients, subject, mailboxId, leaveOutSignature, forwardOf, files },
      status: 'clean',
      epoch: this.state.epoch + 1,
      error: undefined,
      other: undefined,
    });
  }

  keepMine() {
    this.base = this.state.other?.version ?? null;
    this.id = this.state.other?.id ?? this.id;
    this.set({ status: 'unsaved', other: undefined });
    void this.save();
  }

  takeOther() {
    this.adopt(this.state.other ?? null);
  }

  /** Sends it with `work`, which has to pass on the version. What was sent is then gone from here. */
  async send<T>(work: (outgoing: Outgoing) => Promise<T>): Promise<T> {
    clearTimeout(this.timer);
    this.set({ sending: true });
    // A save under way decides which version is the latest.
    await this.saving;
    this.touched = this.all.tick();
    try {
      if (this.state.status === 'conflict') throw new Error(strings.errors.draftChanged);
      const { requestId } = this;
      const draftVersion = this.base ?? undefined;
      const result = await work({ body: this.state.body, draftVersion, requestId });
      this.touched = this.all.tick();
      this.adopt(null);
      this.set({ sending: false, refused: [] });
      return result;
    } catch (error) {
      this.set({ sending: false });
      if (this.state.status !== 'clean') this.saveIn(SAVE_AFTER_MS);
      throw error;
    }
  }

  /** Returns what it was, for `restore`. Throws, keeping everything, if the server cannot be told. */
  async discard(): Promise<Body> {
    clearTimeout(this.timer);
    this.cancelUploads();
    await this.saving;
    const { body } = this.state;
    this.touched = this.all.tick();
    if (this.base) {
      try {
        await this.all.remote.discard(this.id!, this.base);
      } catch (error) {
        if (error instanceof Stale) this.set({ status: 'conflict', other: error.latest });
        else if (this.state.status !== 'clean') this.saveIn(SAVE_AFTER_MS);
        throw error;
      }
    }
    this.touched = this.all.tick();
    this.adopt(null);
    this.set({ refused: [] });
    return body;
  }

  /** Uploads files and adds them, or says why not. */
  attach(files: File[]) {
    for (const file of files) {
      const { body, uploading } = this.state;
      const all = [...body.files, ...uploading];
      const total = all.reduce((sum, { size }) => sum + size, file.size);
      let reason: string | undefined;
      if (file.size > MAX_FILE_BYTES) reason = strings.files.tooLarge;
      else if (all.length >= MAX_FILES) reason = strings.files.tooMany;
      else if (total > MAX_MESSAGE_BYTES) reason = strings.files.tooLargeTogether;
      if (reason) this.refuse(file.name, reason);
      else void this.upload(file);
    }
  }

  refuse(filename: string, reason: string, file?: File) {
    this.set({ refused: [...this.state.refused, { key: uuid(), filename, reason, file }] });
  }

  /** Takes a refused file off the list, or puts it through again. */
  settle(key: string, again = false) {
    const found = this.state.refused.find((file) => file.key === key);
    this.set({ refused: this.state.refused.filter((file) => file.key !== key) });
    if (again && found?.file) this.attach([found.file]);
  }

  private async upload(file: File) {
    const key = uuid();
    const stop = new AbortController();
    this.uploads.set(key, stop);
    const { name: filename, size } = file;
    this.set({ uploading: [...this.state.uploading, { key, filename, size, percent: 0 }] });
    const others = () => this.state.uploading.filter((upload) => upload.key !== key);
    try {
      const uploaded = await this.all.remote.upload!(file, {
        signal: stop.signal,
        onProgress: (percent) =>
          this.set({
            uploading: this.state.uploading.map((u) => (u.key === key ? { ...u, percent } : u)),
          }),
      });
      if (stop.signal.aborted) return;
      this.set({ uploading: others() });
      this.change({ files: [...this.state.body.files, uploaded] });
    } catch (error) {
      if (stop.signal.aborted) return;
      this.set({ uploading: others() });
      this.refuse(filename, (error as Error).message, passing(error) ? file : undefined);
    } finally {
      this.uploads.delete(key);
    }
  }

  /** Stops one upload, or all of them. */
  cancelUploads(key?: string) {
    for (const [each, stop] of this.uploads) if (!key || each === key) stop.abort();
    this.set({
      uploading: key ? this.state.uploading.filter((upload) => upload.key !== key) : [],
    });
  }

  /** Forgets everything here, without telling the server. */
  drop() {
    this.cancelUploads();
    this.adopt(null);
  }
}

const keyOf = (place: Place) =>
  'id' in place ? `new:${place.id}` : `${place.conversationId}:${place.kind}`;

/** Every draft this tab has open, or still has to save. */
export class Drafts {
  private all = new Map<string, Draft>();
  private agentId?: number;
  private clock = 0;
  private listeners = new Set<() => void>();
  private snapshot: Draft[] = [];

  constructor(
    readonly remote: Remote,
    /** Told of every change, to say so where the draft itself is not on screen. */
    private onChange: (draft: Draft) => void = () => {},
  ) {}

  now = () => this.clock;
  tick = () => ++this.clock;

  at(place: Place): Draft {
    const key = keyOf(place);
    let draft = this.all.get(key);
    if (!draft) this.all.set(key, (draft = new Draft(place, this)));
    return draft;
  }

  changed(draft: Draft) {
    this.onChange(draft);
    this.snapshot = [...this.all.values()].filter((d) => 'id' in d.place);
    for (const listener of this.listeners) listener();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Drafts of new messages that this tab knows of. */
  newOnes = () => this.snapshot;

  /** Someone's drafts on a ticket, or with null of new messages, as they were at `asked`. */
  received(conversationId: number | null, latest: Saved[], asked: number) {
    if (conversationId === null) for (const { id } of latest) this.at({ id });
    for (const draft of this.all.values()) {
      const { place } = draft;
      if ('id' in place) {
        if (conversationId !== null) continue;
        draft.received(latest.find((d) => d.id === place.id) ?? null, asked);
      } else if (place.conversationId === conversationId) {
        draft.received(latest.find((d) => d.kind === place.kind) ?? null, asked);
      }
    }
  }

  /** Moves what is not saved yet along with a ticket that was merged. */
  follow(from: number, into: number) {
    for (const kind of ['reply', 'note'] as const) {
      const old = keyOf({ conversationId: from, kind });
      const place = { conversationId: into, kind };
      const draft = this.all.get(old);
      const there = this.all.get(keyOf(place));
      if (!draft?.unsaved || there?.unsaved) continue;
      this.all.delete(old);
      draft.place = place;
      this.all.set(keyOf(place), draft);
    }
  }

  /** What one person left unsaved must never be saved as another's. */
  forAgent(agentId: number) {
    if (this.agentId !== undefined && this.agentId !== agentId) this.forget();
    else for (const draft of this.all.values()) if (draft.state.error) void draft.save();
    this.agentId = agentId;
  }

  forget() {
    const all = [...this.all.values()];
    this.all.clear();
    for (const draft of all) draft.drop();
  }

  async save(leaving = false) {
    await Promise.all([...this.all.values()].map((draft) => draft.save(leaving)));
  }

  get atRisk() {
    return [...this.all.values()].some((draft) => draft.atRisk);
  }
}
