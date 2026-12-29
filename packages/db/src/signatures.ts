import { htmlToText, sanitizeHtml } from '@tilde/shared/html';
import { strings } from '@tilde/shared/strings';
import { eq } from 'drizzle-orm';
import type { Executor } from './client';
import { agents } from './schema';

export async function getSignature(db: Executor, agentId: number) {
  const [agent] = await db
    .select({ html: agents.signatureHtml })
    .from(agents)
    .where(eq(agents.id, agentId));
  return agent?.html ?? null;
}

/** Cleaned like any message. One with no text in it is none. Returns what was kept. */
export async function setSignature(db: Executor, agentId: number, html: string | null) {
  const clean = sanitizeHtml(html ?? '');
  const signatureHtml = htmlToText(clean) ? clean : null;
  await db.update(agents).set({ signatureHtml }).where(eq(agents.id, agentId));
  return signatureHtml;
}

/** `insert` goes before the line that begins what is sent on, or at the end without one. */
function above(body: string, line: string | undefined, insert: string) {
  const at = line === undefined ? -1 : body.indexOf(line);
  if (at < 0) return `${body.trimEnd()}${insert}`;
  return `${body.slice(0, at).trimEnd()}${insert}\n\n${body.slice(at)}`;
}

/**
 * A message with its writer's signature under what they wrote, which is above what they send on
 * from someone else. `-- ` is how mail apps know a signature in text.
 */
export function sign(
  message: { text: string; html?: string },
  signature: string,
  forwarded = false,
) {
  const { marker } = strings.forward;
  const [line, paragraph] = forwarded ? [marker, `<p>${marker}</p>`] : [];
  return {
    text: above(message.text, line, `\n\n-- \n${htmlToText(signature)}`),
    html:
      message.html === undefined ? undefined : above(message.html, paragraph, `<br>${signature}`),
  };
}
