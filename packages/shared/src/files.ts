import { strings } from './locales/en';

/** Cleaning what strangers and browsers say about text and files, and how large files may be. */

/** For one file, in mail that arrives and in mail we send. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** For all files of one message. Most mail providers refuse more than about this much. */
export const MAX_MESSAGE_BYTES = MAX_FILE_BYTES;
export const MAX_FILES = 50;

/** Cuts to length and removes what Postgres refuses: NUL and lone surrogates. */
export function clean(value: string, max: number) {
  return value
    .slice(0, max)
    .replaceAll('\0', '')
    .replace(/\p{Surrogate}/gu, '\uFFFD');
}

/** A single line, without control or text direction characters. */
export function cleanLine(value: string, max: number) {
  return clean(value.replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim(), max);
}

export function safeFilename(name: string | undefined) {
  const base = cleanLine((name ?? '').split(/[/\\]/).at(-1)!, 1000).replace(/[<>:"|?*]/g, '_');
  const trimmed = base.replace(/^[. ]+/, '');
  // Keep the end, which holds the extension.
  return clean(trimmed.slice(-200), 200) || strings.mail.unnamedAttachment;
}

export const safeContentType = (type: string) =>
  /^[\w.+-]{1,100}\/[\w.+-]{1,100}$/.test(type) ? type.toLowerCase() : 'application/octet-stream';
