import { expect, type Page, test } from '@playwright/test';
import { desk, delivered, onPhone, open, shot } from './desk';

/** A reply with a Bcc, a note, and a customer's file: everything that could go astray. */
async function conversation(page: Page, name: string) {
  const made = await desk(page, name, ['closed']);
  const [id] = made.ids;
  const upload = async (filename: string, text: string) => {
    const response = await page.request.post(`/api/uploads?filename=${filename}`, {
      headers: { 'content-type': 'text/plain' },
      data: Buffer.from(text),
    });
    return ((await response.json()) as { id: number }).id;
  };
  const post = async (path: string, data: object) =>
    expect((await page.request.post(`/api/conversations/${id}/${path}`, { data })).ok()).toBe(true);
  await post('replies', {
    html: '<p>Here is the <b>drawing</b> of it.</p>',
    to: [`other-${made.run}@example.org`],
    bcc: [`hidden-${made.run}@example.org`],
    uploadIds: [await upload('drawing.txt', 'a ladder')],
  });
  await post('notes', {
    text: 'They still owe us money.',
    uploadIds: [await upload('invoice.txt', '100')],
  });
  return made;
}

test('a message goes to someone new, on a ticket of its own', async ({ page }) => {
  const { db, run, ids, subjects, customer } = await conversation(page, 'Lea');
  const subject = `Fwd: ${subjects[0]}`;
  await open(page, ids[0]);
  const drafts = page.getByRole('region', { name: 'Drafts' });
  const dialog = page.getByRole('dialog');
  const text = dialog.getByRole('textbox', { name: 'Message' });

  // Opened and closed untouched, it leaves nothing behind.
  await page.locator('article[data-direction="inbound"]').waitFor();
  await page.keyboard.press('f');
  await expect(dialog.getByRole('heading', { name: 'Forward' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(drafts).toBeHidden();

  // From the menu of a message, which notes do not have it in.
  const note = page.locator('article[data-direction="note"]');
  await note.getByRole('button', { name: 'Message actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Copy text' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Forward…' })).toBeHidden();
  await page.keyboard.press('Escape');
  const sent = page.locator('article[data-direction="outbound"]');
  await sent.getByRole('button', { name: 'Message actions' }).click();
  await page.getByRole('menuitem', { name: 'Forward…' }).click();

  await expect(dialog.getByLabel('Subject')).toHaveValue(subject);
  await expect(dialog.getByRole('button', { name: /^Remove .* from/ })).toHaveCount(0);
  await expect(text).toContainText('---------- Forwarded message ----------');
  await expect(text).toContainText(`To: other-${run}@example.org`);
  await expect(text).not.toContainText('hidden-');
  await expect(dialog.getByRole('list', { name: 'Attached files' })).toContainText('drawing.txt');
  await expect(dialog.getByRole('button', { name: 'Send' })).toBeDisabled();

  // Written above it, closed, and picked up from the drafts.
  await dialog.getByLabel('To', { exact: true }).fill(`maker-${run}@example.net `);
  await text.focus();
  await page.keyboard.type('Can you make this one?');
  await expect(dialog.getByText('Draft saved')).toBeVisible();
  await shot(page, 'forward');
  await onPhone(page, 'forward-phone');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  await drafts.getByRole('button', { name: new RegExp(run) }).click();
  await expect(dialog.getByRole('heading', { name: 'Forward' })).toBeVisible();
  await expect(text).toContainText('Can you make this one?');
  await dialog.getByRole('button', { name: 'Send' }).click();

  await expect(page.getByRole('heading', { level: 2 })).toHaveText(subject);
  await expect(page.locator('aside')).toContainText(`maker-${run}@example.net`);
  const link = new URL(page.url()).hash;
  await page.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(page.getByTestId('ticket-state')).toContainText('Resolved');
  const mail = await delivered(subject);
  expect(mail.people).toEqual([`maker-${run}@example.net`]);
  expect(mail.files).toEqual([{ name: 'drawing.txt', text: 'a ladder' }]);
  expect(mail.Text).toMatch(/Can you make this one\?\s+-+ Forwarded message -+\s+From: /);
  for (const body of [mail.Text, mail.HTML]) {
    expect(body).not.toContain('owe us');
    expect(body).not.toContain('hidden-');
    expect(body).not.toContain(customer);
  }

  // The original says who has it, and links there.
  await page.goto(`/#${ids[0]}`);
  const told = page.locator('article[data-direction="note"]').last().frameLocator('iframe');
  await expect(told.locator('body')).toContainText(`Forwarded to maker-${run}@example.net`);
  await expect(told.locator('a')).toHaveAttribute('href', new RegExp(`${link}$`));
  await shot(page, 'forward-note');
  await db.$client.end();
});

test('a whole conversation goes along without its notes', async ({ page }) => {
  const { db, run, ids } = await conversation(page, 'Max');
  await open(page, ids[0]);
  await page.getByRole('button', { name: 'More actions' }).click();
  await shot(page, 'forward-menu');
  await page.getByRole('menuitem', { name: 'Forward the conversation…' }).click();
  const dialog = page.getByRole('dialog');
  const text = dialog.getByRole('textbox', { name: 'Message' });
  await expect(text).toContainText('Rung 1 is loose.');
  await expect(text).toContainText('Here is the drawing of it.');
  await expect(text).not.toContainText('owe us');
  const files = dialog.getByRole('list', { name: 'Attached files' }).getByRole('listitem');
  await expect(files).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Remove drawing.txt' }).click();
  await expect(files).toHaveCount(0);
  const subject = `Two rungs ${run}`;
  await dialog.getByLabel('Subject').fill(subject);
  await dialog.getByLabel('To', { exact: true }).fill(`maker-${run}@example.net`);
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(subject);
  await page.getByRole('button', { name: 'Resolve', exact: true }).click();
  const mail = await delivered(subject);
  expect(mail.files).toEqual([]);
  expect(mail.Text.match(/Forwarded message/g)).toHaveLength(2);
  expect(mail.Text).not.toContain('owe us');
  await db.$client.end();
});
