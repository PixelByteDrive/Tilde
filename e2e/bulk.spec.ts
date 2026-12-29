import { expect, test } from '@playwright/test';
import { conversations } from '@tilde/db';
import { eq } from 'drizzle-orm';
import { desk, find, onPhone, open, shot } from './desk';

test('several tickets change at once, and one that cannot stays behind', async ({ page }) => {
  const { db, run, ids, subjects } = await desk(page, 'Nora', [
    'snoozed',
    'snoozed',
    'closed',
    'snoozed',
    'closed',
  ]);
  await open(page);
  const cards = await find(page, run);
  await expect(cards).toHaveCount(5);
  // The latest first, so the fifth is at the top.
  const card = (n: number) => cards.filter({ hasText: subjects[n - 1] });
  const box = (n: number) => card(n).getByRole('checkbox');
  const bar = page.getByRole('region', { name: 'Selected tickets' });

  await expect(bar).toBeHidden();
  await expect(box(4)).toBeHidden();
  await card(4).hover();
  await expect(box(4)).toBeVisible();
  await box(4).click();
  await expect(bar).toContainText('1 selected');
  await expect(box(1)).toBeVisible();
  await box(1).click({ modifiers: ['Shift'] });
  await expect(bar).toContainText('4 selected');
  await shot(page, 'bulk');
  // Refreshing the lists leaves it alone.
  await page.waitForResponse((r) => r.url().includes('/api/search'));
  await page.waitForResponse((r) => r.url().includes('/api/search'));
  await expect(bar).toContainText('4 selected');

  const snoozed = async () =>
    (await db.select().from(conversations).where(eq(conversations.id, ids[0]!)))[0]!.snoozedUntil;
  const before = await snoozed();
  await bar.getByRole('button', { name: 'Snooze' }).click();
  await page.getByRole('menuitem', { name: 'Next week' }).click();
  await expect(page.getByText('Snoozed 3 of 4 tickets')).toBeVisible();
  await expect(page.getByText(`“${subjects[2]}”: Cannot snooze a resolved ticket.`)).toBeVisible();
  await shot(page, 'bulk-partly');
  // Only that one is still selected.
  await expect(bar).toContainText('1 selected');
  await expect(box(3)).toBeChecked();
  expect(await snoozed()).not.toEqual(before);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Undone')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden();
  expect(await snoozed()).toEqual(before);

  // Everything that is loaded, then a tag on all of it.
  await bar.getByRole('button', { name: 'Select all 5' }).click();
  await expect(bar).toContainText('5 selected');
  await bar.getByRole('button', { name: 'Add or remove a tag' }).click();
  await page.getByRole('dialog').getByLabel('Tag', { exact: true }).fill(`wood-${run}`);
  await shot(page, 'bulk-tag');
  await page.getByRole('button', { name: 'Add tag' }).click();
  await expect(page.getByText('Tagged 5 tickets')).toBeVisible();
  await expect(bar).toContainText('5 selected');

  // A ticket that is no longer listed is not selected either.
  await page.getByRole('searchbox').fill(subjects[1]!);
  await expect(cards).toHaveCount(1);
  await expect(bar).toContainText('1 selected');
  await bar.getByRole('button', { name: 'Clear selection' }).click();
  await expect(bar).toBeHidden();
  await db.$client.end();
});

test('selecting works by keyboard, and on a phone', async ({ page }) => {
  const { db, run, ids } = await desk(page, 'Otis', ['closed', 'closed', 'closed']);
  await open(page, ids[2]);
  const cards = await find(page, run);
  await expect(cards).toHaveCount(3);
  const bar = page.getByRole('region', { name: 'Selected tickets' });
  await page.keyboard.press('x');
  await expect(bar).toContainText('1 selected');
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await expect(page).toHaveURL(new RegExp(`#${ids[0]}$`));
  await page.keyboard.press('Shift+X');
  await expect(bar).toContainText('3 selected');
  // The keys are for all of them now.
  await page.keyboard.press('u');
  await expect(page.getByText('Marked 3 tickets as unread')).toBeVisible();
  await expect(cards.first().getByText('Unread', { exact: true })).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();

  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole('button', { name: 'Open drawer' }).click();
  await find(page, run);
  await expect(cards).toHaveCount(3);
  // A long press opens this menu.
  await cards.first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Select' }).click();
  await expect(bar).toContainText('1 selected');
  await cards.nth(1).getByRole('checkbox').click();
  await expect(bar).toContainText('2 selected');
  // What it says does not cover the bar.
  await bar.getByRole('button', { name: 'Mark as read or unread' }).click();
  await page.getByRole('menuitem', { name: 'Mark as read' }).click();
  const said = page.getByRole('listitem').filter({ hasText: 'Marked 2 tickets as read' });
  await expect(said).toBeVisible();
  await page.waitForTimeout(500);
  const [message, tools] = [(await said.boundingBox())!, (await bar.boundingBox())!];
  expect(message.y + message.height).toBeLessThan(tools.y);
  await onPhone(page, 'bulk-phone');
  await db.$client.end();
});

test('the trash keeps a ticket, with its new mail, until it is restored', async ({ page }) => {
  const { db, run, ids, subjects } = await desk(page, 'Pia', ['closed', 'closed']);
  await open(page, ids[0]);
  const state = page.getByTestId('ticket-state');
  const trash = page.getByRole('region', { name: 'Trash' });
  const group = trash.getByRole('button', { name: 'Trash', exact: true });
  await expect(group).toHaveAttribute('aria-expanded', 'false');

  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Move to trash' }).click();
  await expect(page.getByText('Moved 1 ticket to the trash')).toBeVisible();
  await expect(page.getByText('New messages there stay in the trash too.')).toBeVisible();
  await expect(state).toContainText('nobody is told');
  await group.click();
  const card = trash.locator('li').filter({ hasText: subjects[0] });
  await expect(card).toBeVisible();
  await shot(page, 'trash');

  // Back from the list, and there again with the keyboard.
  await card.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Resolve' })).toBeHidden();
  await shot(page, 'trash-menu');
  await page.getByRole('menuitem', { name: 'Restore' }).click();
  await expect(card).toBeHidden();
  await expect(state).toContainText('New ticket');
  await page.keyboard.press('t');
  await expect(state).toContainText('Trash');
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(state).toContainText('New ticket');
  await page.keyboard.press('e');
  await expect(state).toContainText('Resolved');

  // Undo puts a resolved ticket back as resolved, not as open.
  const cards = await find(page, run, ['Resolved', 'Trash']);
  await expect(cards).toHaveCount(2);
  await cards.first().hover();
  await cards.first().getByRole('checkbox').click();
  await page.getByRole('button', { name: 'Select all 2' }).click();
  await page.getByRole('region', { name: 'Selected tickets' }).getByLabel('Move to trash').click();
  await expect(cards.filter({ hasText: 'Trash' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(cards.filter({ hasText: 'Resolved' })).toHaveCount(2);
  await db.$client.end();
});

test('a ticket marked as unread stays so until it is opened again', async ({ page }) => {
  const { db, run, ids } = await desk(page, 'Remy', ['closed', 'closed']);
  await open(page, ids[0]);
  const cards = await find(page, run);
  const unread = cards.last().getByText('Unread', { exact: true });
  await expect(cards).toHaveCount(2);
  await expect(unread).not.toBeAttached();

  await page.keyboard.press('u');
  await expect(unread).toBeAttached();
  for (let n = 0; n < 2; n++) {
    await page.waitForResponse((r) => r.url().includes(`/conversations/${ids[0]}/messages`));
  }
  await expect(unread).toBeAttached();
  await shot(page, 'unread');
  // Clicking it, though it is open already, opens it again.
  await cards
    .last()
    .getByRole('button', { name: /Ladder/ })
    .first()
    .click();
  await expect(unread).not.toBeAttached();

  // The same after going somewhere else and back.
  await cards.last().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Mark as unread' }).click();
  await expect(unread).toBeAttached();
  await page.goto(`/#${ids[1]}`);
  await expect(page.getByRole('heading', { level: 2 })).toContainText('Ladder 2');
  await expect(unread).toBeAttached();
  await page.goto(`/#${ids[0]}`);
  await expect(unread).not.toBeAttached();
  await db.$client.end();
});
