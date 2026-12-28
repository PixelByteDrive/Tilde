import { expect, test } from '@playwright/test';
import nodemailer from 'nodemailer';

test('an agent works a ticket end to end with the keyboard', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('ann@example.com');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.keyboard.press('Enter');

  const unclaimed = page.getByRole('region', { name: 'Unclaimed' });
  const mine = page.getByRole('region', { name: 'My tickets' });
  await expect(unclaimed.locator('[data-ticket]')).toHaveCount(2);
  const card = unclaimed.getByRole('button', { name: /Cannot reset my password/ });
  await expect(card.getByText('Unread', { exact: true })).toBeAttached();
  await expect(card).toContainText('Priya Nair (priya@example.org)');
  await expect(page.getByRole('region', { name: 'Other tickets' })).toBeVisible();

  // Walk to the ticket.
  const heading = page.getByRole('heading', { level: 2 });
  await page.keyboard.press('j');
  await expect(heading).toBeVisible();
  if ((await heading.textContent()) !== 'Cannot reset my password') {
    await page.keyboard.press('j');
  }
  await expect(heading).toHaveText('Cannot reset my password');
  await expect(card.getByText('Unread', { exact: true })).not.toBeAttached();

  await page.keyboard.press('c');
  await expect(mine.getByRole('button', { name: /Cannot reset/ })).toBeVisible();
  await expect(unclaimed.getByRole('button', { name: /Cannot reset/ })).toBeHidden();

  await page.keyboard.press('r');
  await page.keyboard.type('Try this ');
  await page.getByRole('button', { name: 'Bold' }).click();
  await page.keyboard.type('new link');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByText('Sent', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Reply' })).toHaveText('');

  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await page.keyboard.type('Told them on the phone too.');
  await page.keyboard.press('Control+Enter');
  const body = (kind: string) =>
    page.locator(`article[data-direction="${kind}"]`).frameLocator('iframe').locator('body');
  await expect(body('note')).toContainText('Told them on the phone');
  await expect(body('outbound').locator('strong')).toHaveText('new link');

  // Add a teammate from the menu, which stays open for more.
  await page.keyboard.press('Escape');
  await page.keyboard.press('a');
  const bob = page.getByRole('menuitemcheckbox', { name: 'Bob' });
  await expect(page.getByRole('menuitemcheckbox', { name: 'Ann' })).toBeChecked();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Ann' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(bob).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(bob).toBeChecked();
  await expect(page.getByTestId('ticket-state')).toContainText('Ann, Bob');
  await page.keyboard.press('Escape');

  await expect(page.getByRole('menu')).toBeHidden();
  await page.keyboard.press('s');
  await expect(page.getByRole('menuitem', { name: '3 hours' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('ticket-state')).toContainText('snoozed until');

  await expect(page.getByRole('menu')).toBeHidden();
  await page.keyboard.press('e');
  await expect(page.getByTestId('ticket-state')).toContainText('Resolved');
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible();

  // Spam lives in the menu beside Resolve.
  await page.getByRole('button', { name: 'Reopen' }).click();
  await expect(page.getByRole('button', { name: 'Resolve' })).toBeVisible();
  await page.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Spam' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  // The drawer can be made wider from its edge.
  const divider = page.getByRole('separator', { name: 'Resize ticket list' });
  await divider.focus();
  await page.keyboard.press('ArrowRight');
  await expect(divider).toHaveAttribute('aria-valuenow', '320');
  await divider.blur();
  // The page, and the frame mail is shown in, follow the system without a reload.
  const mail = page.locator('article[data-direction="outbound"]').frameLocator('iframe');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(10, 10, 10)');
  await expect(mail.locator('body')).toHaveCSS('color', 'rgb(250, 250, 250)');
  await page.screenshot({ path: 'test-results/inbox-dark.png' });

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(mail.locator('body')).toHaveCSS('color', 'rgb(10, 10, 10)');
  await page.waitForTimeout(600); // Let the colour transitions finish.
  await page.screenshot({ path: 'test-results/inbox-light.png' });

  await page.keyboard.press('/');
  await page.keyboard.type('reset');
  await expect(page.getByRole('navigation').locator('[data-ticket]')).toHaveCount(1);
  await page.getByRole('searchbox').fill('');

  // Filtering shows one list across the groups.
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Open' }).click();
  await page.keyboard.press('Escape');
  const results = page.getByRole('region', { name: 'Results' }).locator('[data-ticket]');
  await expect(results).toHaveCount(2);
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('menuitem', { name: 'Clear filters' }).click();

  // Write to someone new.
  await page.getByRole('button', { name: 'Compose' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('To', { exact: true }).fill('grace@example.org');
  await dialog.getByLabel('Subject').fill('Your order');
  const text = dialog.getByRole('textbox', { name: 'Message' });
  await text.fill('It shipped.');
  // Formatting and links change the message, and must not send it.
  await text.press('ControlOrMeta+a');
  await dialog.getByRole('button', { name: 'Bold' }).click();
  await dialog.getByRole('button', { name: 'Link' }).click();
  await dialog.getByLabel('Link address').fill('example.org/track');
  await dialog.getByLabel('Link address').press('Enter');
  await expect(text.locator('a[href="https://example.org/track"] strong')).toHaveText(
    'It shipped.',
  );
  await dialog.getByRole('button', { name: 'Link' }).click();
  await dialog.getByLabel('Link address').fill('example.org/parcel');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(text.locator('a')).toHaveAttribute('href', 'https://example.org/parcel');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Your order');
  await expect(body('outbound').locator('a strong')).toHaveText('It shipped.');
  // We wrote last, so this waits on them: only the customer can make it a "Response".
  await expect(page.getByTestId('ticket-state')).toContainText('Follow up');

  // Reply and put it away in one go.
  await page.getByRole('textbox', { name: 'Reply' }).fill('Any questions, just ask.');
  await page.getByRole('button', { name: 'Send and snooze' }).click();
  await page.getByRole('menuitem', { name: 'Tomorrow' }).click();
  await expect(page.getByTestId('ticket-state')).toContainText('snoozed until');

  // Close the drawer and bring it back.
  await page.getByRole('button', { name: 'Close drawer' }).click();
  await page.getByRole('button', { name: 'Open drawer' }).click();

  // Resolve from the list, without opening the ticket.
  const other = unclaimed.locator('li').filter({ hasText: 'Hostile formatting' });
  await expect(other).toContainText('New ticket');
  await other.hover();
  const resolve = other.getByRole('button', { name: 'Resolve ticket' });
  await expect(resolve).toHaveText('Resolve');
  // When that fails, it says so.
  await page.route('**/actions', (route) =>
    route.fulfill({ status: 500, json: { error: 'The desk is on fire' } }),
  );
  await resolve.click();
  await expect(page.getByText('The desk is on fire')).toBeVisible();
  await page.unroute('**/actions');
  await other.hover();
  await resolve.click();
  await expect(other).toBeHidden();

  // Names open profiles, except in the list, where they are part of a button.
  await expect(page.locator('[data-ticket] a')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/profile-links.png' });
  // The customer, from the panel beside the ticket.
  await page.getByRole('link', { name: 'grace@example.org' }).last().click();
  const recipient = page.getByRole('dialog', { name: 'grace@example.org' });
  await expect(recipient).toContainText('Customer');
  await expect(recipient.getByRole('link', { name: /Your order/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/profile-customer.png' });
  // The link it copies leads to the same profile as a page of its own.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await recipient.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByText('Copied', { exact: true })).toBeVisible();
  const copied = await page.evaluate<string>('navigator.clipboard.readText()');
  expect(copied).toMatch(/#customer\/\d+$/);
  await page.keyboard.press('Escape');
  await expect(recipient).toBeHidden();
  await page.goto(copied);
  const own = page.getByRole('region', { name: 'grace@example.org' });
  await expect(own.getByRole('link', { name: /Your order/ })).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.screenshot({ path: 'test-results/profile-page.png' });
  await page.goBack();
  // And oneself, from the foot of the drawer. Picking a ticket there opens it.
  await page.getByRole('link', { name: 'Ann', exact: true }).last().click();
  const profile = page.getByRole('dialog', { name: 'Ann' });
  await expect(profile).toContainText('ann@example.com');
  await expect(profile).toContainText('Active');
  const assigned = profile.getByRole('link', { name: /Cannot reset my password/ });
  await expect(assigned).toBeVisible();
  await page.screenshot({ path: 'test-results/profile-agent.png' });
  await assigned.click();
  await expect(profile).toBeHidden();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Cannot reset my password');
});

test('shows formatted mail without running anything in it', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('bob@example.com');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Resolved' }).click();
  await page.keyboard.press('Escape');
  // Its subject is in the button's name; the hover actions have names of their own.
  await page.getByRole('button', { name: /Hostile formatting/ }).click();

  await expect(page.frameLocator('iframe[title="Email body"]').locator('b')).toHaveText('there');
  // Only the number of unread tickets can go before the name. Mail cannot write there.
  await expect(page).toHaveTitle(/^(\(\d+\) )?Tilde$/);

  // A long message is cut short until asked for.
  const message = page.locator('article[data-direction="inbound"]');
  const height = async () => (await message.boundingBox())!.height;
  await expect(message.getByRole('button', { name: 'Show more' })).toBeVisible();
  const short = await height();
  expect(short).toBeLessThan(220);
  await message.getByRole('button', { name: 'Show more' }).click();
  await expect.poll(height).toBeGreaterThan(short + 200);
  await message.getByRole('button', { name: 'Show less' }).click();
  await expect.poll(height).toBe(short);

  // Without room beside the ticket, the customer opens over it.
  await expect(page.getByRole('button', { name: 'Customer' })).toBeHidden();
  await page.setViewportSize({ width: 900, height: 800 });
  await page.getByRole('button', { name: 'Customer' }).click();
  await expect(page.getByRole('dialog', { name: 'Customer' })).toContainText('mallory@example.net');
});

test('right-clicking offers what can be done to a thing', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const copied = () => page.evaluate<string>('navigator.clipboard.readText()');
  const menu = page.getByRole('menu').first();
  const choose = (name: string) => page.getByRole('menuitem', { name, exact: true }).click();

  await page.goto('/');
  await page.getByLabel('Email').fill('ann@example.com');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.keyboard.press('Enter');

  // A ticket in the list, without opening it.
  await page.getByRole('searchbox').fill('reset');
  // Not the placeholders shown while a list loads, which have no text.
  const card = page
    .getByRole('region', { name: 'Results' })
    .locator('li')
    .filter({ hasText: /\S/ });
  await expect(card).toHaveCount(1);
  await card.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Assign' }).hover();
  await page.getByRole('menuitemcheckbox', { name: 'Bob' }).waitFor();
  await page.screenshot({ path: 'test-results/menu-ticket.png' });
  await page.getByRole('menuitem', { name: 'Unassign everyone' }).click();
  await expect(card).toContainText('Unclaimed');
  await expect(menu).toBeHidden();
  await card.click({ button: 'right' });
  await choose('Claim');
  await expect(card).toContainText('Ann');
  await card.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Resolve' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Claim' })).toBeHidden();
  await choose('Spam');
  // Search leaves spam out, and a ticket there offers only what it allows.
  await expect(card).toHaveText('Nothing here.');
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Spam' }).click();
  await page.keyboard.press('Escape');
  await expect(card).toContainText('Cannot reset');
  await card.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Assign' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Resolve' })).toBeHidden();
  await expect(page.getByRole('menuitem', { name: 'Snooze' })).toBeHidden();
  await choose('Not spam');
  await expect(card).toHaveText('Nothing here.');
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('menuitem', { name: 'Clear filters' }).click();
  await expect(card).toContainText('Cannot reset');
  await card.click({ button: 'right' });
  await choose('Copy link');
  await expect(page.getByText('Copied')).toBeVisible();
  const link = await copied();
  expect(link).toMatch(/^http:\/\/localhost:5199\/#\d+$/);
  await card.click({ button: 'right' });
  const opened = context.waitForEvent('page');
  await choose('Open in new tab');
  await expect(await opened).toHaveURL(link);
  await expect(page.getByText('No ticket open')).toBeVisible();

  // A message in the frame that mail is shown in.
  await page.getByRole('searchbox').fill('Hostile');
  await card.getByRole('button', { name: /Hostile/ }).click();
  const article = page.locator('article[data-direction="inbound"]');
  const text = article.frameLocator('iframe').getByText('A long line of the story.').first();
  // On a word, which macOS selects by itself. That is not text someone selected.
  const word = { button: 'right', position: { x: 20, y: 8 } } as const;
  await text.click(word);
  await expect(page.getByRole('menuitem', { name: 'Copy text' })).toBeVisible();
  await page.screenshot({ path: 'test-results/menu-message.png' });
  const frame = (await article.locator('iframe').boundingBox())!;
  const place = (await menu.boundingBox())!;
  expect(place.y).toBeGreaterThan(frame.y);
  await choose('Copy text');
  await expect.poll(copied).toContain('A long line of the story.');
  await expect(menu).toBeHidden();
  // Selected text keeps the browser's menu, inside the frame and out.
  await text.selectText();
  await text.click({ button: 'right' });
  await page.waitForTimeout(300);
  await expect(menu).toBeHidden();
  const email = page.locator('aside').getByText('mallory@example.net');
  await email.selectText();
  await email.click({ button: 'right' });
  await page.waitForTimeout(300);
  await expect(menu).toBeHidden();
  await page.evaluate('getSelection().removeAllRanges()');
  await email.click(word);
  await choose('Copy email address');
  await expect.poll(copied).toBe('mallory@example.net');

  // A mailbox and an account in settings.
  await page.getByRole('link', { name: 'Settings' }).click();
  const mailbox = page.getByRole('region', { name: 'Connected' }).getByRole('listitem').first();
  await mailbox.click({ button: 'right' });
  await choose('Sender name');
  await expect(page.getByRole('dialog')).toContainText('How your mail appears');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Accounts' }).click();
  await page.getByRole('listitem', { name: 'Bob' }).click({ button: 'right' });
  await page.screenshot({ path: 'test-results/menu-account.png' });
  await choose('Remove access');
  await expect(page.getByRole('dialog')).toContainText('Remove access for Bob?');
  await page.keyboard.press('Escape');
  await page.getByRole('listitem', { name: 'Ann' }).click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Send password reset' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Remove access' })).toBeHidden();
});

const mailbox = process.env.E2E_MAILBOX!;

/** Mail from a customer, as the mail server would receive it. */
async function arrive(mail: Record<string, unknown>) {
  const smtp = nodemailer.createTransport({ host: '127.0.0.1', port: 3025, ignoreTLS: true });
  await smtp.sendMail({ to: mailbox, text: 'Hello', ...mail });
  smtp.close();
}

/** Who Mailpit delivered the newest message with this subject to. */
async function deliveredTo(subject: string) {
  const api = 'http://127.0.0.1:8026/api/v1';
  let mail: Record<string, { Address: string }[]> | undefined;
  await expect
    .poll(async () => {
      const query = encodeURIComponent(`subject:"${subject}"`);
      const found = (await (await fetch(`${api}/search?query=${query}`)).json()) as {
        messages: { ID: string }[];
      };
      if (!found.messages[0]) return false;
      mail = (await (await fetch(`${api}/message/${found.messages[0].ID}`)).json()) as typeof mail;
      return true;
    })
    .toBe(true);
  const list = (field: string) => (mail![field] ?? []).map((a) => a.Address).sort();
  return { to: list('To'), cc: list('Cc'), bcc: list('Bcc') };
}

test('a reply reaches everyone, and only them', async ({ page }) => {
  const run = Date.now();
  const at = (name: string) => `${name}-${run}@example.org`;
  const [ada, bob, eve, grace] = ['ada', 'bob', 'eve', 'grace'].map(at) as [
    string,
    string,
    string,
    string,
  ];
  const subject = `Projector ${run}`;
  await arrive({
    from: `Ada Lovelace <${ada}>`,
    cc: bob,
    subject,
    messageId: `<one-${run}@example.org>`,
  });

  await page.goto('/');
  await page.getByLabel('Email').fill('bob@example.com');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.keyboard.press('Enter');

  // Found by who wrote it, and by the beginning of a word.
  const results = page.getByRole('region', { name: 'Results' }).locator('[data-ticket]');
  await page.getByRole('searchbox').fill('lovel');
  await expect(results).toHaveCount(1);
  await page.getByRole('searchbox').fill('Proj');
  await expect(results).toHaveCount(1);
  await results.click();

  const composer = page.getByRole('region', { name: 'Ticket' });
  const to = composer.getByRole('textbox', { name: 'To', exact: true });
  const cc = composer.getByRole('textbox', { name: 'Cc', exact: true });
  const bcc = composer.getByRole('textbox', { name: 'Bcc', exact: true });
  const names = (box: typeof to) =>
    box
      .locator('xpath=..')
      .getByRole('button')
      .evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')!.split(' ')[1]));
  const send = composer.getByRole('button', { name: 'Send reply' });
  await expect.poll(() => names(to)).toEqual([ada]);
  expect(await names(cc)).toEqual([bob]);

  // Someone else answers, so the reply is to them. The message says who wrote it.
  await arrive({
    from: `Grace Hopper <${grace}>`,
    cc: ada,
    subject: `Re: ${subject}`,
    inReplyTo: `<one-${run}@example.org>`,
    messageId: `<two-${run}@example.org>`,
  });
  await expect.poll(() => names(to)).toEqual([grace]);
  expect(await names(cc)).toEqual([ada, bob]);
  const inbound = page.locator('article[data-direction="inbound"]');
  await expect(inbound.first()).toContainText(`Ada Lovelace (${ada})`);
  await expect(inbound.last()).toContainText(`Grace Hopper (${grace})`);
  await page.screenshot({ path: 'test-results/reply-recipients.png' });

  // By keyboard alone: take Bob off, and add Eve on Bcc.
  await cc.focus();
  await page.keyboard.press('Backspace');
  expect(await names(cc)).toEqual([ada]);
  await composer.getByRole('button', { name: 'Add Bcc' }).focus();
  await page.keyboard.press('Enter');
  await expect(bcc).toBeFocused();
  await page.keyboard.type('eve@');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('“eve@” is not an email address');
  await composer.getByRole('textbox', { name: 'Reply' }).fill('Which room is it in?');
  await expect(send).toBeDisabled();
  await page.screenshot({ path: 'test-results/reply-recipients-wrong.png' });
  await bcc.fill(`Eve <${eve}>`);
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(send).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect.poll(() => names(bcc)).toEqual([eve]);
  await page.screenshot({ path: 'test-results/reply-recipients-bcc.png' });

  // Fetching the ticket again, or leaving it, changes nothing that was chosen.
  await page.waitForResponse((r) => /\/conversations\/\d+$/.test(r.url()));
  await page.waitForResponse((r) => /\/conversations\/\d+$/.test(r.url()));
  const link = page.url();
  await page.goto(link.replace(/#.*/, '#999999'));
  await expect(page.getByText('Cannot open this ticket')).toBeVisible();
  await page.goto(link);
  await expect.poll(() => names(cc)).toEqual([ada]);
  expect(await names(bcc)).toEqual([eve]);

  await send.click();
  expect(await deliveredTo(`Re: ${subject}`)).toEqual({ to: [grace], cc: [ada], bcc: [eve] });
  // The next reply starts from the ticket again, which knows nothing of Eve.
  await expect.poll(() => names(cc)).toEqual([ada, bob]);
  await expect(page.locator('body')).not.toContainText(eve);

  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/reply-recipients-phone.png' });
  const overflow = await page.evaluate<number>('document.documentElement.scrollWidth - innerWidth');
  expect(overflow).toBeLessThanOrEqual(0);
});

test('writes to several people at once', async ({ page }) => {
  const subject = `Maintenance ${Date.now()}`;
  await page.goto('/');
  await page.getByLabel('Email').fill('bob@example.com');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Compose' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('To', { exact: true })).toBeFocused();
  await page.keyboard.type('Ada <ada@example.org>, bob@example.org ');
  await expect(dialog.getByRole('button', { name: /^Remove / })).toHaveCount(2);
  await dialog.getByLabel('Cc', { exact: true }).fill('carol@example.org');
  await dialog.getByLabel('Subject').fill(subject);
  await dialog.getByRole('textbox', { name: 'Message' }).fill('We are down for an hour tonight.');
  await page.screenshot({ path: 'test-results/compose-recipients.png' });
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(subject);
  expect(await deliveredTo(subject)).toEqual({
    to: ['ada@example.org', 'bob@example.org'],
    cc: ['carol@example.org'],
    bcc: [],
  });
  await expect(page.locator('aside')).toContainText('ada@example.org');
});

test('a ticket flagged for its threading can be marked as checked', async ({ page }) => {
  const run = Date.now();
  const id = (n: string) => `<${n}-${run}@example.org>`;
  const from = `Kay <kay-${run}@example.org>`;
  await arrive({ from, subject: `First ${run}`, messageId: id('first') });
  await arrive({ from, subject: `Second ${run}`, messageId: id('second') });
  // Names messages of both tickets, so where it belongs is a guess.
  await arrive({ from, subject: `Both ${run}`, references: [id('first'), id('second')] });

  await page.goto('/');
  await page.getByLabel('Email').fill('bob@example.com');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.keyboard.press('Enter');
  await page.getByRole('searchbox').fill(`kay-${run}`);
  const results = page.getByRole('region', { name: 'Results' }).locator('[data-ticket]');
  await expect(results).toHaveCount(2);
  await results.first().click();
  const badge = page.getByText('check the threading');
  await expect(badge).toBeVisible();
  await results.first().click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Mark as checked' })).toBeVisible();
  await page.screenshot({ path: 'test-results/check-threading.png' });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Mark as checked' }).click();
  await expect(badge).toBeHidden();
  await results.first().click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Copy link' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Mark as checked' })).toBeHidden();
});
