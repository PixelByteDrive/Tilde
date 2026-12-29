import { ConnectionProblem } from './problem';

/**
 * A mail service's refusal. `responseCode` speaks SMTP, so that `sendOutcome` reads it: only
 * answers that show nothing was accepted get one.
 */
export class HttpError extends Error {
  readonly responseCode: number | undefined;
  constructor(
    service: string,
    readonly status: number,
    detail = '',
  ) {
    super(`${service}: HTTP ${status}${detail && ` ${detail}`}`);
    this.name = 'HttpError';
    if (status === 429 || status === 503) this.responseCode = 400;
    else if (status >= 400 && status < 500) this.responseCode = 500;
  }
}

/**
 * Fetches, throwing `HttpError` for anything but success. Reads that are told to slow down are
 * tried again. Nothing else is, since it may have been acted on.
 */
export async function request(
  service: string,
  url: string,
  init: RequestInit = {},
  timeoutMs = 30_000,
): Promise<Response> {
  const read = (init.method ?? 'GET') === 'GET';
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (response.ok) return response;
    if (!read || response.status !== 429 || attempt === 3) {
      // For the logs. It names what was wrong with the request, and holds no credentials.
      const detail = (await response.text().catch(() => '')).slice(0, 200);
      throw new HttpError(service, response.status, detail);
    }
    await response.body?.cancel();
    const seconds = Number(response.headers.get('retry-after')) || 1;
    await new Promise((resolve) => setTimeout(resolve, Math.min(seconds, 10) * 1000));
  }
}

/** Null for something that no longer exists. */
export const orNull = <T>(work: Promise<T>): Promise<T | null> =>
  work.catch((error) => {
    if (error instanceof HttpError && error.status === 404) return null;
    throw error;
  });

/** The body up to `limit` bytes. An oversized one is cut down to its headers. */
export async function readRaw(response: Response, limit: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop early cancels the download.
  for await (const chunk of response.body!) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > limit) break;
  }
  return cutToLimit(Buffer.concat(chunks), limit);
}

export function cutToLimit(raw: Buffer, limit: number) {
  if (raw.length <= limit) return { raw, oversized: false };
  const end = raw.indexOf('\r\n\r\n');
  return { raw: raw.subarray(0, end < 0 || end > limit ? limit : end + 4), oversized: true };
}

/** Runs a settings check, saying what to fix in words that are safe to show. */
export async function checked<T>(
  work: Promise<T>,
  problems: { refused: string; unreachable: string },
): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof ConnectionProblem) throw error;
    const refused = error instanceof HttpError && [400, 401, 403, 404].includes(error.status);
    throw new ConnectionProblem(refused ? problems.refused : problems.unreachable);
  }
}

/** Calls `onChange` now and then, for services that have to be asked. */
export function poll(onChange: () => void, everyMs: number) {
  const first = setTimeout(onChange, 0);
  const timer = setInterval(onChange, everyMs);
  return async () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
