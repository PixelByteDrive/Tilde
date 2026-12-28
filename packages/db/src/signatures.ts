import { htmlToText, sanitizeHtml } from '@tilde/shared/html';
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

/** A message with its writer's signature under it. `-- ` is how mail apps know one in text. */
export function sign(message: { text: string; html?: string }, signature: string) {
  return {
    text: `${message.text}\n\n-- \n${htmlToText(signature)}`,
    html: message.html === undefined ? undefined : `${message.html}<br>${signature}`,
  };
}
