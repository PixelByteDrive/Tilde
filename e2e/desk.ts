import { expect, type Page } from '@playwright/test';
import {
  addMessage,
  assignConversation,
  createAgent,
  createConversation,
  createDb,
  customers,
  mailboxes,
} from '@tilde/db';
import { randomUUID } from 'node:crypto';

/**
 * A desk of one's own beside the other tests: a person, a customer, and tickets that are theirs
 * and not open, because other tests count the open ones.
 */
export async function desk(page: Page, name: string, tickets: ('closed' | 'snoozed')[]) {
  const db = createDb(process.env.DATABASE_URL!);
  const run = randomUUID().slice(0, 8);
  const [email, password] = [`${name}-${run}@example.com`, 'correct horse battery'];
  const agent = await createAgent(db, { email, name, password });
  const [mailbox] = await db.select().from(mailboxes).orderBy(mailboxes.id).limit(1);
  const customer = `quinn-${run}@example.org`;
  const [{ id: customerId } = { id: 0 }] = await db
    .insert(customers)
    .values({ primaryEmail: customer, name: `Quinn ${run}` })
    .returning();
  const ids: number[] = [];
  const subjects = tickets.map((_, n) => `Ladder ${n + 1} ${run}`);
  for (const [n, status] of tickets.entries()) {
    const { id } = await createConversation(db, {
      subject: subjects[n]!,
      mailboxId: mailbox!.id,
      customerId,
      status,
      snoozedUntil: status === 'snoozed' ? new Date(Date.now() + 86_400_000) : null,
    });
    await assignConversation(db, id, { add: agent.id, by: agent.id });
    const bodyText = `Rung ${n + 1} is loose.`;
    await addMessage(db, id, { direction: 'inbound', bodyText, authorCustomerId: customerId });
    ids.push(id);
  }
  const signedIn = await page.request.post('/api/auth/login', { data: { email, password } });
  expect(signedIn.ok()).toBe(true);
  return { db, run, agent, customer, customerId, mailboxId: mailbox!.id, ids, subjects };
}

export async function open(page: Page, hash: string | number = '') {
  await page.goto(`/#${hash}`);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
}

/** Lists every ticket of one desk, whatever its status, by searching for its customer. */
export async function find(page: Page, run: string, statuses: string[] = []) {
  await page.getByRole('searchbox').fill(`quinn ${run}`);
  if (statuses.length > 0) {
    await page.getByRole('button', { name: 'Filter' }).click();
    for (const name of statuses) await page.getByRole('menuitemcheckbox', { name }).click();
    await page.keyboard.press('Escape');
  }
  // Not with Escape, which empties a search box.
  await page.getByRole('searchbox').blur();
  return page.getByRole('region', { name: 'Results' }).locator('li').filter({ hasText: /\S/ });
}

/** In both themes. */
export async function shot(page: Page, name: string) {
  const save = (path: string) =>
    page.screenshot({ path: `test-results/${path}.png`, animations: 'disabled' });
  await save(name);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(200);
  await save(`${name}-light`);
  await page.emulateMedia({ colorScheme: 'dark' });
}

export async function onPhone(page: Page, name: string) {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(300);
  await shot(page, name);
  const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - innerWidth');
  expect(overflow).toBeLessThanOrEqual(0);
}

const mailpit = async (path: string) => fetch(`http://127.0.0.1:8026/api/v1/${path}`);

/** The one mail with this subject, once it has arrived. */
export async function delivered(subject: string) {
  const query = encodeURIComponent(`subject:"${subject}"`);
  const found = async () =>
    ((await (await mailpit(`search?query=${query}`)).json()) as { messages: { ID: string }[] })
      .messages;
  await expect.poll(async () => (await found()).length).toBe(1);
  const { ID } = (await found())[0]!;
  type Person = { Address: string };
  const mail = (await (await mailpit(`message/${ID}`)).json()) as {
    Text: string;
    HTML: string;
    To: Person[];
    Cc: Person[] | null;
    Bcc: Person[] | null;
    Attachments: { PartID: string; FileName: string }[];
  };
  const files = await Promise.all(
    mail.Attachments.map(async ({ PartID, FileName }) => {
      const part = await (await mailpit(`message/${ID}/part/${PartID}`)).arrayBuffer();
      return { name: FileName, text: Buffer.from(part).toString() };
    }),
  );
  const people = [mail.To, mail.Cc, mail.Bcc].flatMap((list) => list ?? []).map((p) => p.Address);
  return { ...mail, files, people };
}
