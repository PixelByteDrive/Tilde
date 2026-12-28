import { useMutation, useQueryClient } from '@tanstack/react-query';
import { strings } from '@tilde/shared/strings';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T = void>(path: string, body?: unknown, method?: string): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const { error } = (await response.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(error ?? strings.api.requestFailed(response.status), response.status);
  }
  const type = response.headers.get('content-type') ?? '';
  return (type.includes('json') ? await response.json() : undefined) as T;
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
