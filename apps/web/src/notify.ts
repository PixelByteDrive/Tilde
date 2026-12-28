import type { Notification as Item } from '@tilde/shared';
import { strings } from '@tilde/shared/strings';
import { useSyncExternalStore } from 'react';

/**
 * Notifications of the browser, while Tilde is open in a tab. The browser allows them per device,
 * so what someone chose is kept there too.
 */

const words = strings.notifications;

export interface Choices {
  on: boolean;
  kinds: Record<Item['kind'], boolean>;
  sound: boolean;
}

const DEFAULTS: Choices = {
  on: false,
  kinds: { new: true, answer: true, assigned: true },
  sound: false,
};

function saved(): Choices {
  try {
    const found = JSON.parse(localStorage.getItem('notifications') ?? '{}') as Partial<Choices>;
    return { ...DEFAULTS, ...found, kinds: { ...DEFAULTS.kinds, ...found.kinds } };
  } catch {
    return DEFAULTS;
  }
}

let choices = saved();
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function choose(change: Partial<Choices>) {
  choices = { ...choices, ...change };
  try {
    localStorage.setItem('notifications', JSON.stringify(choices));
  } catch {
    // Kept for as long as this tab is open.
  }
  changed();
}
export const useChoices = () => useSyncExternalStore(subscribe, () => choices);

/** Whether the browser shows them: `ask` until someone has answered it. */
export type Support = 'ready' | 'ask' | 'blocked' | 'insecure' | 'unsupported';

/** Set when the browser has them, but not for a page, as on Android. */
let refused = false;

function support(): Support {
  // Browsers offer them only over HTTPS, and on this machine itself.
  if (!isSecureContext) return 'insecure';
  if (!('Notification' in globalThis) || refused) return 'unsupported';
  return ({ granted: 'ready', denied: 'blocked', default: 'ask' } as const)[
    Notification.permission
  ];
}

/** Follows a change made in the browser's own settings, which some browsers do not report. */
function subscribeToSupport(listener: () => void) {
  const stop = subscribe(listener);
  addEventListener('focus', listener);
  let status: PermissionStatus | undefined;
  navigator.permissions?.query({ name: 'notifications' }).then(
    (found) => {
      status = found;
      status.addEventListener('change', listener);
    },
    () => {},
  );
  return () => {
    stop();
    removeEventListener('focus', listener);
    status?.removeEventListener('change', listener);
  };
}
export const useSupport = () => useSyncExternalStore(subscribeToSupport, support);

interface Shown {
  title: string;
  body: string;
  /** The same in every tab, so that the system replaces one with the other at worst. */
  tag: string;
  /** What a click opens. Without it, a click only brings Tilde to the front. */
  conversationId?: number;
}

function show({ title, body, tag, conversationId }: Shown) {
  // Silent, because the sound is a choice of its own.
  const shown = new Notification(title, { body, tag, silent: true });
  shown.onclick = () => {
    window.focus();
    if (conversationId) location.hash = String(conversationId);
    shown.close();
  };
}

/** Asks the browser, which has to follow a click, and shows a first one to prove that it works. */
export async function turnOn() {
  if (support() === 'ask') await Notification.requestPermission();
  if (support() === 'ready') {
    try {
      show({ title: words.works, body: words.worksDetail, tag: 'tilde' });
      choose({ on: true });
    } catch {
      refused = true;
    }
  }
  changed();
  return support();
}

let audio: AudioContext | undefined;

/** Two short tones. Browsers stay silent until someone has clicked in the page. */
export async function chime() {
  try {
    audio ??= new AudioContext();
    if (audio.state !== 'running') {
      await Promise.race([audio.resume(), new Promise((done) => setTimeout(done, 500))]);
      // Otherwise it would sound at the next click, whenever that is.
      if ((audio.state as string) !== 'running') return;
    }
    for (const [at, pitch] of [660, 880].entries()) {
      const start = audio.currentTime + at * 0.12;
      const [tone, volume] = [audio.createOscillator(), audio.createGain()];
      tone.frequency.value = pitch;
      volume.gain.setValueAtTime(0.0001, start);
      volume.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);
      tone.connect(volume).connect(audio.destination);
      tone.start(start);
      tone.stop(start + 0.3);
    }
  } catch {
    // A notification without its sound is still one.
  }
}

/** More than this at once become one that counts them. */
const MOST = 3;

/** What to show for these, which come newest first. A ticket is named once. */
export function summarize(items: Item[]): Shown[] {
  const latest = [
    ...new Map(items.toReversed().map((item) => [item.conversationId, item])).values(),
  ];
  if (latest.length > MOST) {
    const count = (kind: Item['kind']) => latest.filter((item) => item.kind === kind).length;
    return [
      {
        title: words.many(latest.length),
        body: words.counts(count('new'), count('answer'), count('assigned')),
        tag: `event-${items[0]!.id}`,
      },
    ];
  }
  return latest.map(({ id, kind, customer, subject, by, conversationId }) => ({
    title: kind === 'assigned' ? words.assigned(by) : words[kind](customer),
    body: subject,
    tag: `event-${id}`,
    conversationId,
  }));
}

/** For browsers that refuse storage. */
let shownHere: number[] = [];

/** The ones no other tab has shown. Tabs take turns, so only one of them gets each. */
async function claim(items: Item[]) {
  const take = () => {
    let shown = shownHere;
    try {
      shown = [...shown, ...(JSON.parse(localStorage.getItem('notified') ?? '[]') as number[])];
    } catch {
      // Then the tag has to do: the system shows one per tag.
    }
    const mine = items.filter((item) => !shown.includes(item.id));
    shownHere = [...shownHere, ...mine.map((item) => item.id)].slice(-300);
    try {
      const all = [...new Set([...shown, ...mine.map((item) => item.id)])];
      localStorage.setItem('notified', JSON.stringify(all.slice(-300)));
    } catch {
      // As above.
    }
    return mine;
  };
  if (!navigator.locks) return take();
  return navigator.locks.request('tilde-notified', async () => {
    const mine = take();
    // Storage reaches other tabs a moment after it is written.
    if (mine.length > 0) await new Promise((done) => setTimeout(done, 100));
    return mine;
  });
}

/** Shows what is new, once, in whichever tab gets there first. */
export async function announce(items: Item[]) {
  const { on, kinds, sound } = choices;
  if (!on || support() !== 'ready') return;
  const wanted = items.filter((item) => kinds[item.kind]);
  if (wanted.length === 0) return;
  const mine = await claim(wanted);
  // No need to be told about the ticket you are looking at.
  const looking = document.hasFocus() ? Number(location.hash.slice(1)) : 0;
  const notes = summarize(mine.filter((item) => item.conversationId !== looking));
  if (notes.length === 0) return;
  for (const note of notes) show(note);
  if (sound) void chime();
}
