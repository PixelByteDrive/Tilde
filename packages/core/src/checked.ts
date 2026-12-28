import { ZodError } from 'zod';
import { Rejected } from './errors';

/** Parses a list, and when an entry is wrong says which one, so that people know where to look. */
export function checked<T>(place: (n: number, fix: string) => string, parse: () => T): T {
  try {
    return parse();
  } catch (error) {
    if (!(error instanceof ZodError)) throw error;
    const [issue] = error.issues;
    const at = issue!.path[0];
    throw new Rejected(
      typeof at === 'number' ? place(at + 1, issue!.message) : issue!.message,
      400,
    );
  }
}
