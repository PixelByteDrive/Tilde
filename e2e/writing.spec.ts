import { desk } from './desk';
import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  addMessage,
  assignConversation,
  createAgent,
  createConversation,
  createDb,
  customers,
  mailboxes,
  mergeConversations,
} from '@tilde/db';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

/**
 * Runs beside the other files, on the same desk. So each test has a person of its own, and
 * tickets that start out resolved and are theirs.
 */
async function setup(page: Page, name: string, tickets = 1) {
  const db = createDb(process.env.DATABASE_URL!);
  const run = randomUUID().slice(0, 8);
  const [email, password] = [`${name}-${run}@example.com`, 'correct horse battery'];
  const agent = await createAgent(db, { email, name, password });
  const [mailbox] = await db.select().from(mailboxes).orderBy(mailboxes.id).limit(1);
  const customer = `quinn-${run}@example.org`;
  const [{ id: customerId } = { id: 0 }] = await db
    .insert(customers)
    .values({ primaryEmail: customer, name: 'Quinn Abara' })
    .returning();
  const ids: number[] = [];
  const subject = `Kiln manual ${run}`;
  for (let n = 0; n < tickets; n++) {
    const { id } = await createConversation(db, {
      subject: n ? `${subject} (${n + 1})` : subject,
      mailboxId: mailbox!.id,
      customerId,
      status: 'closed',
    });
    await assignConversation(db, id, { assigneeId: agent.id });
    const bodyText = 'Could you send me the manual for the small kiln?';
    await addMessage(db, id, { direction: 'inbound', bodyText, authorCustomerId: customerId });
    ids.push(id);
  }
  await db.$client.end();

  const signedIn = await page.request.post('/api/auth/login', { data: { email, password } });
  expect(signedIn.ok()).toBe(true);
  const open = async (target: Page) => {
    await target.goto(`/#${ids[0]}`);
    await expect(target.getByRole('button', { name: 'Sign out' })).toBeVisible();
  };
  await open(page);
  return { ids, subject, customer, run, open };
}

/** In both themes. */
async function shot(page: Page, name: string) {
  const save = (path: string) =>
    page.screenshot({ path: `test-results/${path}.png`, animations: 'disabled' });
  await save(name);
  await page.emulateMedia({ colorScheme: 'light' });
  await save(`${name}-light`);
  await page.emulateMedia({ colorScheme: 'dark' });
}

async function fitsOnPhone(page: Page, name: string) {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(300);
  await shot(page, name);
  const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - innerWidth');
  expect(overflow).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 800 });
}

const mailpit = async (path: string) => fetch(`http://127.0.0.1:8026/api/v1/${path}`);
async function sentWith(subject: string) {
  const query = encodeURIComponent(`subject:"${subject}"`);
  return ((await (await mailpit(`search?query=${query}`)).json()) as { messages: { ID: string }[] })
    .messages;
}
/** The one mail with this subject, once it has arrived. */
async function delivered(subject: string) {
  await expect.poll(async () => (await sentWith(subject)).length).toBe(1);
  const [{ ID } = { ID: '' }] = await sentWith(subject);
  const mail = (await (await mailpit(`message/${ID}`)).json()) as {
    Text: string;
    HTML: string;
    Attachments: { PartID: string; FileName: string }[];
  };
  const files = await Promise.all(
    mail.Attachments.map(async ({ PartID, FileName }) => {
      const part = await (await mailpit(`message/${ID}/part/${PartID}`)).arrayBuffer();
      return { name: FileName, bytes: Buffer.from(part) };
    }),
  );
  return { ...mail, files };
}

/** Drops or pastes a file, as the browser would report it. */
async function hand(target: Locator, how: 'drop' | 'paste', name: string, text: string) {
  await target.evaluate(
    (element, { how, name, text }) => {
      // The tests are not compiled with the browser's types.
      type Made = { items: { add(file: File): void } };
      const browser = globalThis as unknown as Record<string, new (...args: unknown[]) => Made>;
      const { DataTransfer, ClipboardEvent, DragEvent } = browser;
      const send = (event: unknown) => element.dispatchEvent(event as never);
      const data = new DataTransfer!();
      data.items.add(new File([text], name, { type: 'text/plain' }));
      const options = { bubbles: true, cancelable: true };
      if (how === 'paste') {
        send(new ClipboardEvent!('paste', { ...options, clipboardData: data }));
        return;
      }
      for (const type of ['dragenter', 'dragover', 'drop']) {
        send(new DragEvent!(type, { ...options, dataTransfer: data }));
      }
    },
    { how, name, text },
  );
}

const box = (page: Page | Locator, name: string) =>
  page.getByRole('textbox', { name, exact: true });

test('files go out with a reply as they are, and stay with a note', async ({ page }) => {
  const { subject } = await setup(page, 'Dora');
  const ticket = page.getByRole('region', { name: 'Ticket' });
  const files = ticket.getByRole('list', { name: 'Attached files' });
  const photo = randomBytes(400_000);

  // One upload is held back, to see it on its way.
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/api/uploads?filename=kiln-photo.png', async (route) => {
    await held;
    await route.continue();
  });
  await box(ticket, 'Reply').fill('Here is the manual, with a photo of the label.');
  const picker = page.waitForEvent('filechooser');
  await ticket.getByRole('button', { name: 'Attach files' }).click();
  await (
    await picker
  ).setFiles([
    { name: 'kiln-photo.png', mimeType: 'image/png', buffer: photo },
    {
      name: 'whole-archive.zip',
      mimeType: 'application/zip',
      buffer: Buffer.alloc(26 * 1024 ** 2),
    },
  ]);
  await expect(ticket.getByRole('alert')).toHaveText(
    'whole-archive.zip is not attached. It is larger than 25 MB.',
  );
  await expect(ticket.getByRole('progressbar', { name: 'Uploading kiln-photo.png' })).toBeVisible();
  const send = ticket.getByRole('button', { name: 'Send reply' });
  await expect(send).toBeDisabled();

  await hand(box(ticket, 'Reply'), 'drop', 'manual.txt', 'Mind the heat.\n');
  await hand(box(ticket, 'Reply'), 'paste', 'pasted.txt', 'From the clipboard');
  await expect(files.getByRole('listitem')).toHaveCount(3);
  await shot(page, 'attachments');
  await fitsOnPhone(page, 'attachments-phone');
  release();
  await expect(send).toBeEnabled();
  await expect(box(ticket, 'Reply')).toHaveText('Here is the manual, with a photo of the label.');

  // Taken off by keyboard, and the message about the large one put away.
  await files.getByRole('button', { name: 'Remove pasted.txt' }).focus();
  await page.keyboard.press('Enter');
  await expect(files.getByRole('listitem')).toHaveCount(2);
  await ticket.getByRole('button', { name: /^Dismiss the message/ }).click();
  await expect(ticket.getByRole('alert')).toBeHidden();
  await expect(ticket.getByText('Draft saved')).toBeVisible();

  // They are still there after a reload.
  await page.reload();
  await expect(files.getByRole('listitem')).toHaveCount(2);
  await send.click();
  const mail = await delivered(subject);
  expect(mail.files.map((f) => f.name).sort()).toEqual(['kiln-photo.png', 'manual.txt']);
  expect(mail.files.find((f) => f.name === 'kiln-photo.png')!.bytes.equals(photo)).toBe(true);
  expect(mail.files.find((f) => f.name === 'manual.txt')!.bytes.toString()).toBe(
    'Mind the heat.\n',
  );
  await expect(files).toBeHidden();

  // The message lists them, and they download like a customer's.
  const sent = page.locator('article[data-direction="outbound"]');
  const saved = page.waitForEvent('download');
  await sent.getByRole('link', { name: 'Download kiln-photo.png' }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe('kiln-photo.png');
  expect((await readFile(await download.path())).equals(photo)).toBe(true);

  // On a note, nothing is emailed.
  await ticket.getByRole('radio', { name: 'Internal note' }).click();
  await box(ticket, 'Internal note').fill('Their old invoice, for us.');
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'invoice.pdf', mimeType: 'application/pdf', buffer: photo });
  await expect(files.getByRole('listitem')).toHaveCount(1);
  await ticket.getByRole('button', { name: 'Add note' }).click();
  const note = page.locator('article[data-direction="note"]');
  await expect(note.getByRole('link', { name: 'Download invoice.pdf' })).toBeAttached();
  await shot(page, 'attachments-sent');
  await page.waitForTimeout(6000); // Longer than the sender takes to look for mail.
  expect(await sentWith(subject)).toHaveLength(1);
});

test('drafts survive a reload, two tabs, a bad connection and a merge', async ({
  page,
  context,
}) => {
  const { ids, open, subject, customer } = await setup(page, 'Emil', 2);
  const ticket = page.getByRole('region', { name: 'Ticket' });
  const saved = ticket.getByText('Draft saved');
  const reply = box(ticket, 'Reply');

  await reply.fill('I will look for it in the');
  await ticket.getByRole('button', { name: 'Add Bcc' }).click();
  await box(ticket, 'Bcc').fill('archive@example.com, half@');
  await expect(saved).toBeVisible();
  await ticket.getByRole('radio', { name: 'Internal note' }).click();
  await box(ticket, 'Internal note').fill('Ask Ann where it is');
  await expect(saved).toBeVisible();

  // Undo stays within one text.
  await ticket.getByRole('radio', { name: 'Reply' }).click();
  await reply.focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(reply).not.toContainText('Ask Ann');

  await page.reload();
  await expect(reply).toHaveText('I will look for it in the');
  await expect(ticket.getByRole('button', { name: /^Remove archive@/ })).toBeVisible();
  await expect(box(ticket, 'Bcc')).toHaveValue('half@');
  await expect(ticket.getByRole('radio', { name: /Internal note.*draft/ })).toBeVisible();
  await box(ticket, 'Bcc').fill('');
  await expect(saved).toBeHidden();
  await expect(saved).toBeVisible();
  await shot(page, 'draft-saved');

  // Another tab follows along while nothing is unsaved there.
  const other = await context.newPage();
  await open(other);
  const theirs = other.getByRole('region', { name: 'Ticket' });
  await expect(box(theirs, 'Reply')).toHaveText('I will look for it in the');
  await box(theirs, 'Reply').fill('I will look for it in the cellar.');
  await expect(theirs.getByText('Draft saved')).toBeVisible();
  await expect(reply).toHaveText('I will look for it in the cellar.');

  // When both write, neither is overwritten: whoever is behind chooses.
  await page.route('**/drafts*', (route) => route.abort());
  await page.route('**/drafts/reply', (route) => route.abort());
  await reply.fill('I found it in the attic.');
  await expect(ticket.getByText('Not saved. Trying again…')).toBeVisible();
  await expect(reply).toHaveText('I found it in the attic.');
  await shot(page, 'draft-not-saved');
  await box(theirs, 'Reply').fill('It is not in the cellar.');
  await expect(theirs.getByText('Draft saved')).toBeVisible();
  await page.unroute('**/drafts*');
  await page.unroute('**/drafts/reply');
  const notice = ticket.getByRole('alert');
  await expect(notice).toContainText('This draft was changed somewhere else');
  await expect(notice).toContainText('It is not in the cellar.');
  await expect(reply).toHaveText('I found it in the attic.');
  await expect(ticket.getByRole('button', { name: 'Send reply' })).toBeDisabled();
  await shot(page, 'draft-conflict');
  await fitsOnPhone(page, 'draft-conflict-phone');
  await notice.getByRole('button', { name: 'Keep this version' }).click();
  await expect(saved).toBeVisible();
  await expect(box(theirs, 'Reply')).toHaveText('I found it in the attic.');

  // It goes along when the ticket is merged, also with what is being typed.
  await page.goto(`/#${ids[1]}`);
  await expect(ticket.getByRole('heading', { level: 2 })).toHaveText(`${subject} (2)`);
  await page.goto(`/#${ids[0]}`);
  await expect(reply).toHaveText('I found it in the attic.');
  const db = createDb(process.env.DATABASE_URL!);
  await mergeConversations(db, ids[0]!, ids[1]!);
  await db.$client.end();
  await expect(page).toHaveURL(new RegExp(`#${ids[1]}$`));
  await expect(reply).toHaveText('I found it in the attic.');
  await expect(ticket.getByRole('radio', { name: /Internal note.*draft/ })).toBeVisible();

  // Discarded, and brought back.
  await ticket.getByRole('button', { name: 'Discard draft' }).click();
  await expect(reply).toHaveText('');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(reply).toHaveText('I found it in the attic.');
  await expect(saved).toBeVisible();

  // Sent from here, it goes in the other tab too.
  await expect(box(theirs, 'Reply')).toHaveText('I found it in the attic.');
  await ticket.getByRole('button', { name: 'Send reply' }).click();
  await expect(page.locator('article[data-direction="outbound"]')).toHaveCount(1);
  await expect(reply).toHaveText('');
  await expect(box(theirs, 'Reply')).toHaveText('');
  await page.reload();
  await expect(ticket.getByRole('radio', { name: /Internal note.*draft/ })).toBeVisible();
  await expect(reply).toHaveText('');
  expect((await delivered(`${subject} (2)`)).Text).toContain('attic');
  await expect(page.locator('aside')).toContainText(customer);
});

test('a new message is kept when its window closes', async ({ page }) => {
  const { run } = await setup(page, 'Fern');
  const dialog = page.getByRole('dialog');
  const drafts = page.getByRole('region', { name: 'Drafts' });
  await expect(drafts).toBeHidden();

  // Nothing written is nothing to keep.
  await page.getByRole('button', { name: 'Compose' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(drafts).toBeHidden();

  await page.getByRole('button', { name: 'Compose' }).click();
  await box(dialog, 'To').fill(`gil-${run}@example.org `);
  await dialog.getByLabel('Subject').fill(`Workshop ${run}`);
  await box(dialog, 'Message').fill('The workshop is on');
  // Closed at once, before the pause that saves it.
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  const row = drafts.getByRole('button', { name: new RegExp(`Workshop ${run}`) });
  await expect(row).toContainText(`gil-${run}@example.org`);
  await expect(page.getByText('Draft saved')).toBeHidden();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(row).toBeVisible();
  await shot(page, 'draft-list');

  await row.click();
  await expect(box(dialog, 'Message')).toHaveText('The workshop is on');
  await expect(dialog.getByLabel('Subject')).toHaveValue(`Workshop ${run}`);
  await dialog
    .locator('input[type=file]')
    .setInputFiles({ name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('10:00') });
  await expect(dialog.getByText('Draft saved')).toBeVisible();
  await shot(page, 'draft-compose');
  await dialog.getByRole('button', { name: 'Discard draft' }).click();
  await expect(dialog).toBeHidden();
  await expect(drafts).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await row.click();
  await expect(dialog.getByRole('list', { name: 'Attached files' })).toContainText('plan.txt');

  // On a phone the way back is in the drawer too.
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole('button', { name: 'Open drawer' }).click();
  await shot(page, 'draft-list-phone');
  await row.click();
  await expect(box(dialog.last(), 'Message')).toHaveText('The workshop is on');
  await shot(page, 'draft-compose-phone');
  const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - innerWidth');
  expect(overflow).toBeLessThanOrEqual(0);
  // The window stays open when a phone is turned.
  await page.setViewportSize({ width: 1280, height: 800 });

  await box(dialog, 'Message').press('ControlOrMeta+Enter');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(`Workshop ${run}`);
  await expect(drafts).toBeHidden();
  const mail = await delivered(`Workshop ${run}`);
  expect(mail.files.map((f) => f.bytes.toString())).toEqual(['10:00']);
  // Not left open, for the tests that count open tickets.
  await page.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(page.getByTestId('ticket-state')).toContainText('Resolved');
});

test('a signature goes on replies, never on notes', async ({ page }) => {
  const { ids, subject } = await setup(page, 'Hana', 2);
  const ticket = page.getByRole('region', { name: 'Ticket' });
  const signature = ticket.locator('iframe[title="Your signature"]').contentFrame().locator('body');

  // An agent finds only their own page in settings, whatever address they try.
  await page.goto('/#settings/accounts');
  await expect(page.getByRole('heading', { name: 'Signature' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Settings' }).getByRole('link')).toHaveText([
    'Signature',
    'Notifications',
  ]);
  const editor = box(page, 'Signature');
  await editor.click();
  await page.getByRole('button', { name: 'Bold' }).click();
  await page.keyboard.type('Hana Sato');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Bold' }).click();
  await page.keyboard.type('Kiln Works, Porto');
  await shot(page, 'signature-settings');
  await fitsOnPhone(page, 'signature-settings-phone');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Signature saved')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  await expect(page.getByText('Signature saved')).toBeHidden();

  await page.getByRole('link', { name: 'Inbox' }).click();
  await page.goto(`/#${ids[0]}`);
  await expect(signature).toHaveText(/Hana Sato\s*Kiln Works, Porto/);
  // By itself it is nothing to send, or to keep.
  await expect(ticket.getByRole('button', { name: 'Send reply' })).toBeDisabled();
  await expect(ticket.getByRole('button', { name: 'Discard draft' })).toBeHidden();
  await ticket.getByRole('radio', { name: 'Internal note' }).click();
  await expect(ticket.locator('iframe[title="Your signature"]')).toBeHidden();
  await box(ticket, 'Internal note').fill('They have the small one.');
  await ticket.getByRole('button', { name: 'Add note' }).click();
  const body = (kind: string) =>
    page.locator(`article[data-direction="${kind}"]`).last().frameLocator('iframe').locator('body');
  await expect(body('note')).toHaveText('They have the small one.');

  await ticket.getByRole('radio', { name: 'Reply' }).click();
  await box(ticket, 'Reply').fill('It is on its way.');
  await shot(page, 'signature-composer');
  await fitsOnPhone(page, 'signature-composer-phone');
  await ticket.getByRole('button', { name: 'Send reply' }).click();
  await expect(body('outbound')).toContainText('Hana Sato');
  const mail = await delivered(subject);
  expect(mail.Text.replaceAll('\r', '')).toContain(
    'It is on its way.\n\n-- \nHana Sato\nKiln Works, Porto',
  );
  expect(mail.HTML).toMatch(/It is on its way\.<\/p>.*<strong>Hana Sato<\/strong>/s);

  // Left out of one message, which is remembered with the draft.
  await page.goto(`/#${ids[1]}`);
  await expect(ticket.getByRole('heading', { level: 2 })).toHaveText(`${subject} (2)`);
  await box(ticket, 'Reply').fill('Just this.');
  await ticket.getByRole('button', { name: 'Leave out signature' }).click();
  await expect(ticket.getByText('Draft saved')).toBeVisible();
  await page.reload();
  await expect(ticket.getByRole('button', { name: 'Add signature' })).toBeVisible();
  await ticket.getByRole('button', { name: 'Send reply' }).click();
  expect((await delivered(`${subject} (2)`)).Text.trim()).toBe('Just this.');
  await expect(signature).toContainText('Hana Sato');
});

test('on a phone the reply box opens over the ticket, and collapses again', async ({ page }) => {
  const { db, ids } = await desk(page, 'Noor', ['closed']);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/#${ids[0]}`);
  const ticket = page.getByRole('region', { name: 'Ticket' });
  const sheet = page.getByRole('dialog');
  await expect(ticket.getByRole('textbox', { name: 'Reply' })).toHaveCount(0);
  await expect(ticket.getByRole('button', { name: 'Internal note' })).toBeVisible();
  await expect(ticket.getByRole('article').first()).toBeVisible();
  await shot(page, 'composer-collapsed-phone');

  await ticket.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(box(sheet, 'Reply')).toBeFocused();
  await page.keyboard.type('On my way.');
  await expect(sheet.getByText('Draft saved')).toBeVisible();
  await shot(page, 'composer-expanded-phone');
  const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - innerWidth');
  expect(overflow).toBeLessThanOrEqual(0);

  await sheet.getByRole('button', { name: 'Collapse' }).click();
  await expect(sheet).toBeHidden();
  await ticket.getByRole('button', { name: /^Reply/ }).click();
  await expect(box(sheet, 'Reply')).toHaveText('On my way.');
  await sheet.getByRole('button', { name: 'Send reply' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('article[data-direction="outbound"]')).toHaveCount(1);
  await db.$client.end();
});
