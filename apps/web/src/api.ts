import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Upload } from '@tilde/shared';
import { strings } from '@tilde/shared/strings';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The whole answer, for the few that say more than what went wrong. */
    readonly answer: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

const failure = (status: number, answer: Record<string, unknown>) =>
  new ApiError((answer.error as string) ?? strings.api.requestFailed(status), status, answer);

export async function api<T = void>(
  path: string,
  body?: unknown,
  method?: string,
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    throw failure(response.status, await response.json().catch(() => ({})));
  }
  const type = response.headers.get('content-type') ?? '';
  return (type.includes('json') ? await response.json() : undefined) as T;
}

/** Uploads a file to send later. Not with fetch, which cannot tell how far along it is. */
export function uploadFile(
  file: File,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (percent: number) => void },
) {
  return new Promise<Upload>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', `/api/uploads?filename=${encodeURIComponent(file.name)}`);
    request.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    request.responseType = 'json';
    request.upload.onprogress = ({ loaded, total }) =>
      onProgress(Math.floor((loaded / (total || 1)) * 100));
    request.onload = () => {
      if (request.status === 201) resolve(request.response as Upload);
      else reject(failure(request.status, (request.response as Record<string, unknown>) ?? {}));
    };
    request.onerror = () => reject(new Error(strings.files.interrupted));
    signal.addEventListener('abort', () => request.abort());
    request.send(file);
  });
}

/**
 * A change to the desk. Everything on screen is fetched again afterwards. `onError` is for
 * changes made where there is no room to show what went wrong.
 */
export function useChange<T = void>(
  work: (input: T) => Promise<unknown>,
  onError?: (error: Error) => void,
) {
  const queries = useQueryClient();
  return useMutation({ mutationFn: work, onError, onSettled: () => queries.invalidateQueries() });
}

export function ago(date: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 60_000));
  if (minutes < 60) return strings.time.minutes(minutes);
  if (minutes < 1440) return strings.time.hours(Math.floor(minutes / 60));
  return strings.time.days(Math.floor(minutes / 1440));
}
