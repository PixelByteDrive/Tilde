/**
 * A cursor over a service that may list a message a little after later ones. It remembers what
 * it has seen near its newest point, and looks again that far back.
 */
export interface Listed {
  id: string;
  /** When the service says it arrived, in milliseconds. */
  at: number;
}

export interface Mark {
  at: number;
  seen: [id: string, at: number][];
}

const WINDOW_MS = 10 * 60_000;

export function readMark(cursor: string | null): Mark {
  if (!cursor) return { at: 0, seen: [] };
  const { at, seen } = JSON.parse(cursor) as Partial<Mark>;
  if (!Number.isFinite(at) || !Array.isArray(seen)) throw new Error('Invalid mail cursor');
  return { at: at!, seen };
}

/** Listing from here finds everything a mark has not seen. */
export const listFrom = (mark: Mark) => Math.max(0, mark.at - WINDOW_MS);

export function advance(mark: Mark, { id, at }: Listed): Mark {
  const newest = Math.max(mark.at, at);
  const seen = [...mark.seen, [id, at] as Mark['seen'][number]];
  return { at: newest, seen: seen.filter((entry) => entry[1] >= newest - WINDOW_MS) };
}

/** The next to fetch, oldest first. `upTo` is a mark of everything, from `markAll`. */
export function pick<T extends Listed>(items: T[], mark: Mark, batch: number, upTo?: Mark) {
  const seen = new Set(mark.seen.map(([id]) => id));
  const before = new Set(upTo?.seen.map(([id]) => id));
  return items
    .filter(({ id, at }) => at >= listFrom(mark) && !seen.has(id))
    .filter(({ id, at }) => !upTo || at < upTo.at || before.has(id))
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
    .slice(0, batch);
}

export const markAll = (items: Listed[]) => items.reduce(advance, { at: 0, seen: [] });
