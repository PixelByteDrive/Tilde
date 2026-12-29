import type { Draft } from '@tilde/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api';
import { Drafts, type Remote, Stale, type Saving } from './draft';

const place = { conversationId: 7, kind: 'reply' } as const;

/** What the API does, with one draft. */
function server() {
  let current: Draft | null = null;
  const remote = {
    save: vi.fn(async (_place: unknown, { base, version, ...rest }: Saving) => {
      if ((current?.version ?? null) !== base) throw new Stale(current);
      current = {
        ...rest,
        version,
        files: [],
        id: 'one',
        kind: 'reply',
        conversationId: 7,
        updatedAt: '',
      };
      return current;
    }),
    discard: vi.fn(async (_id: string, version: string) => {
      if (current && current.version !== version) throw new Stale(current);
      current = null;
    }),
  } satisfies Remote;
  return { remote, get: () => current, set: (next: Draft | null) => (current = next) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const setup = () => {
  const api = server();
  const tab = () => {
    const drafts = new Drafts(api.remote);
    const draft = drafts.at(place);
    /** What fetching the ticket's drafts every few seconds does. */
    const poll = () => drafts.received(7, api.get() ? [api.get()!] : [], drafts.now());
    return { drafts, draft, poll };
  };
  return { ...api, tab };
};
const soon = () => vi.advanceTimersByTimeAsync(1000);

describe('a draft', () => {
  it('that was filled in to begin with is only saved once someone changes it', async () => {
    const { remote, tab } = setup();
    const { draft, poll } = tab();
    draft.begin({ html: '<p>Sent on</p>', forwardOf: 3 });
    await soon();
    poll();
    expect(remote.save).not.toHaveBeenCalled();
    expect(draft.untouched).toBe(true);
    expect(draft.state.body.html).toBe('<p>Sent on</p>');
    draft.change({ subject: 'Fwd' });
    await soon();
    expect(remote.save.mock.calls[0]![1]).toMatchObject({ forwardOf: 3, subject: 'Fwd' });
    expect(draft.untouched).toBe(false);
  });

  it('is saved once typing stops, and is there in another tab', async () => {
    const { remote, tab } = setup();
    const [one, two] = [tab(), tab()];
    one.draft.change({ html: '<p>He</p>' });
    await vi.advanceTimersByTimeAsync(300);
    one.draft.change({ html: '<p>Hello</p>' });
    expect(one.draft.state.status).toBe('unsaved');
    await soon();
    expect(remote.save).toHaveBeenCalledTimes(1);
    expect(one.draft.state).toMatchObject({ status: 'clean', stored: true });
    two.poll();
    expect(two.draft.state.body.html).toBe('<p>Hello</p>');
    expect(two.draft.state.epoch).toBe(1);
  });

  it('is not made for nothing, and goes when everything in it is taken out', async () => {
    const { remote, get, tab } = setup();
    const { draft } = tab();
    draft.change({ html: '<p></p>', leaveOutSignature: true });
    await soon();
    expect(remote.save).not.toHaveBeenCalled();
    draft.change({ html: '<p>x</p>' });
    await soon();
    draft.change({ html: '<p></p>' });
    await soon();
    expect(get()).toBeNull();
    draft.change({ html: '<p>y</p>' });
    await soon();
    expect(get()?.html).toBe('<p>y</p>');
  });

  it('keeps what was typed when a save fails, says so, and tries again', async () => {
    const { remote, get, tab } = setup();
    const { draft, poll } = tab();
    remote.save.mockRejectedValueOnce(new TypeError('offline'));
    remote.save.mockRejectedValueOnce(new ApiError('down', 502));
    draft.change({ html: '<p>x</p>' });
    await soon();
    expect(draft.state).toMatchObject({ status: 'failed', body: { html: '<p>x</p>' } });
    poll();
    expect(draft.state.body.html).toBe('<p>x</p>');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(draft.state.status).toBe('clean');
    expect(get()?.html).toBe('<p>x</p>');
  });

  it('does not repeat a save that was refused until something changes', async () => {
    const { remote, tab } = setup();
    const { draft } = tab();
    remote.save.mockRejectedValueOnce(new ApiError('A file is no longer there', 404));
    draft.change({ html: '<p>x</p>' });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(remote.save).toHaveBeenCalledTimes(1);
    expect(draft.state.error?.message).toContain('no longer there');
    draft.change({ html: '<p>xy</p>' });
    await soon();
    expect(draft.state).toMatchObject({ status: 'clean', error: undefined });
  });

  it('saves again what changed during a save', async () => {
    const { remote, get, tab } = setup();
    const { draft } = tab();
    const real = remote.save.getMockImplementation()!;
    remote.save.mockImplementationOnce(async (...args) => {
      await new Promise((done) => setTimeout(done, 500));
      return real(...args);
    });
    draft.change({ html: '<p>1</p>' });
    await vi.advanceTimersByTimeAsync(900);
    draft.change({ html: '<p>2</p>' });
    await vi.advanceTimersByTimeAsync(3000);
    expect(get()?.html).toBe('<p>2</p>');
    expect(draft.state.status).toBe('clean');
  });
});

describe('two tabs', () => {
  /** Two tabs that both changed the same draft. */
  async function conflict() {
    const all = setup();
    const [old, other] = [all.tab(), all.tab()];
    old.draft.change({ html: '<p>1</p>' });
    await soon();
    other.poll();
    other.draft.change({ html: '<p>newer</p>' });
    await soon();
    old.draft.change({ html: '<p>1 and more</p>' });
    await soon();
    return { ...all, old, other };
  }

  it('do not overwrite each other: whoever is behind is asked', async () => {
    const { get, old } = await conflict();
    expect(get()?.html).toBe('<p>newer</p>');
    expect(old.draft.state).toMatchObject({
      status: 'conflict',
      body: { html: '<p>1 and more</p>' },
      other: { html: '<p>newer</p>' },
    });
    // Typing on does not save over it either.
    old.draft.change({ html: '<p>1 and more!</p>' });
    await soon();
    expect(get()?.html).toBe('<p>newer</p>');
  });

  it('can keep this version', async () => {
    const { get, old, other } = await conflict();
    old.draft.keepMine();
    await soon();
    expect(get()?.html).toBe('<p>1 and more</p>');
    expect(old.draft.state.status).toBe('clean');
    other.poll();
    expect(other.draft.state.body.html).toBe('<p>1 and more</p>');
  });

  it('can take the other version', async () => {
    const { get, old } = await conflict();
    old.draft.takeOther();
    expect(old.draft.state).toMatchObject({ status: 'clean', body: { html: '<p>newer</p>' } });
    old.draft.change({ html: '<p>newer still</p>' });
    await soon();
    expect(get()?.html).toBe('<p>newer still</p>');
  });

  it('see it go when it was sent elsewhere, unless they were still writing', async () => {
    const { set, tab } = setup();
    const [idle, busy] = [tab(), tab()];
    idle.draft.change({ html: '<p>1</p>' });
    await soon();
    busy.poll();
    set(null);
    idle.poll();
    expect(idle.draft.state).toMatchObject({ body: { html: '' }, stored: false });
    busy.draft.change({ html: '<p>1, and</p>' });
    await soon();
    expect(busy.draft.state).toMatchObject({ status: 'conflict', other: null });
    expect(busy.draft.state.body.html).toBe('<p>1, and</p>');
  });

  it('are not needed for a save whose answer was lost', async () => {
    const { remote, get, tab } = setup();
    const { draft } = tab();
    const real = remote.save.getMockImplementation()!;
    remote.save.mockImplementationOnce(async (...args) => {
      await real(...args);
      throw new TypeError('connection lost');
    });
    draft.change({ html: '<p>1</p>' });
    await soon();
    draft.change({ html: '<p>1 2</p>' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(draft.state.status).toBe('clean');
    expect(get()?.html).toBe('<p>1 2</p>');
  });

  it('are not taken back by an answer from before the latest save', async () => {
    const { get, drafts, draft } = (() => {
      const all = setup();
      return { ...all, ...all.tab() };
    })();
    const asked = drafts.now();
    draft.change({ html: '<p>1</p>' });
    await soon();
    drafts.received(7, [], asked);
    expect(draft.state.body.html).toBe('<p>1</p>');
    const [before, first] = [drafts.now(), get()!];
    draft.change({ html: '<p>2</p>' });
    await soon();
    drafts.received(7, [first], before);
    expect(draft.state.body.html).toBe('<p>2</p>');
  });
});

describe('sending', () => {
  it('names the version it sends, and starts afresh', async () => {
    const { get, set, tab } = setup();
    const { draft } = tab();
    draft.change({ html: '<p>1</p>' });
    await soon();
    const { version } = get()!;
    draft.change({ html: '<p>1 2</p>' });
    const send = vi.fn(async () => void set(null));
    await draft.send(send);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ draftVersion: version, body: expect.anything() }),
    );
    await soon();
    expect(get()).toBeNull();
    expect(draft.state).toMatchObject({ status: 'clean', stored: false, body: { html: '' } });
  });

  it('keeps everything when it fails', async () => {
    const { get, tab } = setup();
    const { draft } = tab();
    draft.change({ html: '<p>1</p>' });
    await expect(draft.send(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    expect(draft.state.body.html).toBe('<p>1</p>');
    await soon();
    expect(get()?.html).toBe('<p>1</p>');
  });

  it('can be discarded instead, and brought back', async () => {
    const { get, tab } = setup();
    const { draft } = tab();
    draft.change({ html: '<p>1</p>' });
    await soon();
    const old = await draft.discard();
    expect(get()).toBeNull();
    expect(draft.state).toMatchObject({ body: { html: '' }, stored: false });
    draft.restore(old);
    await soon();
    expect(get()?.html).toBe('<p>1</p>');
  });
});

describe('all drafts', () => {
  it('are forgotten when someone else signs in, and kept for the same person', async () => {
    const { remote, tab } = setup();
    const { drafts, draft } = tab();
    drafts.forAgent(1);
    remote.save.mockRejectedValue(new ApiError('Not signed in', 401));
    drafts.at(place).change({ html: '<p>of Ann</p>' });
    await soon();
    await vi.advanceTimersByTimeAsync(120_000);
    // Trying again could save it as someone else's.
    expect(remote.save).toHaveBeenCalledTimes(1);
    remote.save.mockReset();
    remote.save.mockRejectedValue(new TypeError('x'));
    drafts.forAgent(1);
    await soon();
    expect(remote.save).toHaveBeenCalledTimes(1);
    drafts.forAgent(2);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(remote.save).toHaveBeenCalledTimes(1);
    expect(drafts.at(place).state.body.html).toBe('');
    expect(draft.state.body.html).toBe('');
  });

  it('follow a ticket that was merged, with what is not saved yet', async () => {
    const { remote, tab } = setup();
    const { drafts, draft } = tab();
    draft.change({ html: '<p>typing</p>' });
    drafts.follow(7, 9);
    expect(drafts.at({ conversationId: 9, kind: 'reply' }).state.body.html).toBe('<p>typing</p>');
    await soon();
    expect(remote.save.mock.calls[0]![0]).toEqual({ conversationId: 9, kind: 'reply' });
    expect(drafts.at(place).state.body.html).toBe('');
  });
});

describe('files', () => {
  const file = (name: string, size: number) => ({ name, size }) as File;
  const MB = 1024 * 1024;
  function uploads() {
    const { remote } = server();
    let id = 0;
    const waiting: ((error?: Error) => void)[] = [];
    const upload: NonNullable<Remote['upload']> = (f, { onProgress }) =>
      new Promise((resolve, reject) => {
        onProgress(50);
        waiting.push((error) =>
          error ? reject(error) : resolve({ id: ++id, filename: f.name, size: f.size }),
        );
      });
    const drafts = new Drafts({ ...remote, upload });
    return { remote, draft: drafts.at(place), waiting };
  }

  it('are refused with a reason when they do not fit, counting those still on their way', () => {
    const { draft } = uploads();
    draft.attach([file('a', 20 * MB), file('b', 6 * MB), file('c', 26 * MB), file('d', 5 * MB)]);
    expect(draft.state.uploading.map((u) => [u.filename, u.percent])).toEqual([
      ['a', 50],
      ['d', 50],
    ]);
    expect(draft.state.refused.map((r) => [r.filename, r.reason])).toEqual([
      ['b', 'The files on one message can be 25 MB together.'],
      ['c', 'It is larger than 25 MB.'],
    ]);
  });

  it('are saved with the draft once uploaded, and can be stopped or tried again', async () => {
    const { remote, draft, waiting } = uploads();
    draft.attach([file('a', 1), file('b', 1), file('c', 1)]);
    draft.cancelUploads(draft.state.uploading[1]!.key);
    waiting[0]!();
    waiting[1]!();
    waiting[2]!(new Error('interrupted'));
    await soon();
    expect(draft.state.body.files.map((f) => f.filename)).toEqual(['a']);
    expect(remote.save.mock.calls[0]![1].uploadIds).toEqual([1]);
    expect(draft.state.refused).toMatchObject([{ filename: 'c', reason: 'interrupted' }]);
    draft.settle(draft.state.refused[0]!.key, true);
    waiting[3]!();
    await soon();
    expect(draft.state.refused).toEqual([]);
    expect(draft.state.body.files.map((f) => f.filename)).toEqual(['a', 'c']);
  });
});
