import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { assignConversation, createAgent, storeIncoming } from '@tilde/db';
import { randomUUID } from 'node:crypto';
import { desk, onPhone, open, shot } from './desk';

interface Shown {
  title: string;
  body: string;
}

/** Stands in for the browser's own notifications, which a test cannot see. */
async function watch(context: BrowserContext, permission: 'granted' | 'denied' | 'default') {
  await context.addInitScript((permission) => {
    const page = globalThis as unknown as {
      shown: unknown[];
      Notification: unknown;
      localStorage: Record<string, string>;
    };
    page.shown = [];
    page.Notification = class {
      static permission = page.localStorage.answered ?? permission;
      static requestPermission() {
        this.permission = page.localStorage.answered = 'granted';
        return Promise.resolve('granted');
      }
      onclick?: () => void;
      constructor(title: string, { body }: { body: string }) {
        page.shown.push(Object.assign(this, { title, body }));
      }
      close() {}
    };
  }, permission);
}
/** What this tab has shown that names one desk. Others are busy at the same time. */
const shown = async (page: Page, run: string) =>
  (await page.evaluate<Shown[]>('shown.map(({ title, body }) => ({ title, body }))')).filter(
    ({ body }) => body.includes(run),
  );

test('one tab says what is new, and not what I did myself', async ({ page, context }) => {
  await watch(context, 'default');
  const { db, run, agent, customer, mailboxId, ids, subjects } = await desk(page, 'Ida', [
    'closed',
    'closed',
    'closed',
  ]);
  const { id: bob } = await createAgent(db, { email: `bo-${run}@example.com`, name: 'Bo' });
  for (const id of ids.slice(0, 2)) await assignConversation(db, id, { remove: agent.id, by: bob });

  // Nothing is asked until someone turns them on.
  await open(page, ids[2]);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: 'Notifications' }).click();
  const master = page.getByRole('switch', { name: 'Show notifications' });
  await expect(master).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Answers' })).toBeDisabled();
  await master.click();
  await expect(master).toBeChecked();
  expect(await page.evaluate('shown.length')).toBe(1);
  // Mail on other tests' tickets would otherwise be counted in.
  await page.getByRole('checkbox', { name: 'New tickets' }).click();
  await shot(page, 'notifications-settings');
  await onPhone(page, 'notifications-settings-phone');
  await page.setViewportSize({ width: 1280, height: 800 });

  // It is kept on this device, and another tab follows.
  await page.reload();
  await expect(master).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'New tickets' })).not.toBeChecked();
  const other = await context.newPage();
  await open(other, ids[2]);
  await page.getByRole('link', { name: 'Inbox' }).click();
  await expect(page.getByText('No ticket open')).toBeVisible();
  const all = async () => [...(await shown(page, run)), ...(await shown(other, run))];
  // Both have asked what was there before they opened.
  await page.waitForTimeout(2000);

  // Someone assigns me one, I take another, and a customer answers on a third.
  await assignConversation(db, ids[0]!, { add: agent.id, by: bob });
  await expect.poll(all).toEqual([{ title: 'Bo assigned you a ticket', body: subjects[0] }]);
  await page.goto(`/#${ids[1]}`);
  await page.getByRole('button', { name: 'Claim', exact: true }).click();
  await expect(page.getByTestId('ticket-state')).toContainText('Ida');
  await storeIncoming(db, {
    mailboxId,
    rfcMessageId: `<${randomUUID()}@example.org>`,
    direction: 'inbound',
    customer: { email: customer, name: null },
    conversationId: ids[0]!,
    needsReview: false,
    subject: subjects[0]!,
    participants: [],
    message: {
      bodyText: 'It fell.',
      bodyHtmlSanitized: null,
      rawMimeRef: 'x',
      providerMessageId: 'x',
    },
    attachments: [],
    importedAt: null,
    reopens: false,
    event: { automated: null },
  });
  await expect.poll(all).toContainEqual({ title: `Quinn ${run} answered`, body: subjects[0] });
  // Longer than both take to ask again.
  await page.waitForTimeout(11_000);
  expect(await all()).toHaveLength(2);

  // Clicking one opens its ticket, in the tab that showed it.
  const [tab] = (await shown(page, run)).length > 0 ? [page] : [other];
  await tab!.evaluate(
    (run) =>
      (globalThis as unknown as { shown: (Shown & { onclick(): void })[] }).shown
        .find(({ body }) => body.includes(run))!
        .onclick(),
    run,
  );
  await expect(tab!.getByRole('heading', { level: 2 })).toHaveText(subjects[0]!);
  await db.$client.end();
});

test('says so when the browser blocks them', async ({ page, context }) => {
  await watch(context, 'denied');
  const { db } = await desk(page, 'Jon', []);
  await open(page).catch(() => {});
  await page.goto('/#settings/notifications');
  await expect(page.getByRole('alert')).toContainText('Your browser blocks notifications');
  await expect(page.getByRole('switch', { name: 'Show notifications' })).toBeDisabled();
  await shot(page, 'notifications-blocked');
  await db.$client.end();
});

test('a tab in the background still asks what is new, and nothing else', async ({ page }) => {
  const { db, ids, agent } = await desk(page, 'Kim', ['closed']);
  await open(page, ids[0]);
  await expect(page.getByRole('heading', { level: 2 })).toBeVisible();
  await page.evaluate(`
    for (const [name, value] of [['hidden', true], ['visibilityState', 'hidden']])
      Object.defineProperty(document, name, { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));`);
  await page.waitForTimeout(1000);
  const asked: string[] = [];
  page.on('request', (request) => asked.push(new URL(request.url()).pathname));
  await page.waitForTimeout(22_000);
  expect(asked.length).toBeGreaterThanOrEqual(1);
  expect(asked.length).toBeLessThanOrEqual(4);
  expect(new Set(asked)).toEqual(new Set(['/api/notifications']));

  // An unread ticket of theirs is counted in the title, and marked on the icon.
  await db.$client.unsafe(
    `update conversations set status = 'open' where id = ${ids[0]!};
     delete from conversation_reads where agent_id = ${agent.id}`,
  );
  await expect(page).toHaveTitle(/^\(\d+\) Tilde$/);
  await expect(page.locator('link[rel=icon]')).toHaveAttribute('href', '/tilde-unread.svg');
  await db.$client.unsafe(`update conversations set status = 'closed' where id = ${ids[0]!}`);
  await db.$client.end();
});
