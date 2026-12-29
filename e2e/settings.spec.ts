import { expect, type Page, test } from '@playwright/test';

/** The newest password link Mailpit holds for an address. */
async function linkSentTo(address: string) {
  const api = 'http://127.0.0.1:8026/api/v1';
  let link: string | undefined;
  await expect
    .poll(async () => {
      const found = (await (await fetch(`${api}/search?query=to:${address}`)).json()) as {
        messages: { ID: string }[];
      };
      const [newest] = found.messages;
      if (!newest) return undefined;
      const { Text } = (await (await fetch(`${api}/message/${newest.ID}`)).json()) as {
        Text: string;
      };
      return (link = /http:\/\/localhost:5199\/#reset\/[\w-]+/.exec(Text)?.[0]);
    })
    .toBeDefined();
  return link!;
}

async function signIn(page: Page, email: string, password = 'correct horse battery') {
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
}

test('an admin manages mailboxes and accounts', async ({ page, browser }) => {
  await signIn(page, 'ann@example.com');
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Integrations' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Connected' })).toContainText('IMAP and SMTP');
  await page.screenshot({ path: 'test-results/settings-integrations.png' });

  await page.getByRole('button', { name: /^Sender name for/ }).click();
  await page.getByRole('textbox', { name: 'Sender name' }).fill('Acme Support');
  await expect(page.getByRole('dialog')).toContainText('Acme Support <');
  await page.screenshot({ path: 'test-results/settings-sender.png' });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  await page.getByRole('link', { name: 'Connect IMAP and SMTP' }).click();
  await page.getByLabel('Support address').fill('sales@example.com');
  await page.getByLabel('Password').fill('nope');
  await page.getByLabel('IMAP server').fill('127.0.0.1');
  await page.getByLabel('IMAP port').fill('1');
  await page.getByLabel('SMTP server').fill('127.0.0.1');
  await page.getByRole('button', { name: 'Check and connect' }).click();
  await expect(page.getByRole('alert')).toContainText('Cannot reach the IMAP server');
  await expect(page.getByLabel('Support address')).toHaveValue('sales@example.com');
  await page.screenshot({ path: 'test-results/settings-imap.png', fullPage: true });
  await page.getByRole('link', { name: 'Cancel' }).click();
  await page.getByRole('link', { name: 'Connect Resend' }).click();
  await expect(page.getByLabel('API key')).toBeVisible();
  await page.screenshot({ path: 'test-results/settings-resend.png' });
  await page.getByRole('link', { name: 'Cancel' }).click();
  await page.screenshot({ path: 'test-results/settings-services.png', fullPage: true });

  // Signing in: the provider's own page is as far as a test can follow.
  await page.getByRole('link', { name: 'Connect Microsoft 365' }).click();
  await expect(page.getByLabel('Redirect URI to register')).toHaveValue(
    'http://localhost:5199/api/oauth/microsoft/callback',
  );
  await page.screenshot({ path: 'test-results/settings-microsoft.png', fullPage: true });
  await page.getByLabel('Support address').fill('support@example.com');
  await page.getByLabel('Client ID').fill('client');
  await page.getByLabel('Client secret').fill('secret');
  await page.route('https://login.microsoftonline.com/**', (route) =>
    route.fulfill({ body: 'Microsoft sign-in' }),
  );
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Microsoft sign-in')).toBeVisible();
  // Coming back without having signed in.
  await page.goto('/api/oauth/microsoft/callback?state=nope');
  await expect(page.getByRole('alert')).toContainText('took too long');

  await page.getByRole('link', { name: 'Connect Amazon SES' }).click();
  await expect(page.getByLabel('S3 bucket')).toBeVisible();
  await page.getByRole('link', { name: 'Cancel' }).click();
  await page.getByRole('link', { name: 'Connect Postmark' }).click();
  await expect(page.getByLabel('Server API token')).toBeVisible();
  await expect(page.getByText('Mail already there')).toHaveCount(0);

  // The answer Resend would give, since there is no account to ask.
  await page.route('**/api/mailboxes/1/receiving', (route) =>
    route.fulfill({
      json: {
        state: 'waiting',
        domain: 'help.example.org',
        record: { name: 'help', value: 'receive.forge.rmta.net', priority: 10 },
      },
    }),
  );
  await page.goto('/#settings/integrations/1');
  await expect(page.getByRole('cell', { name: 'receive.forge.rmta.net' })).toBeVisible();
  await page.screenshot({ path: 'test-results/settings-dns.png' });

  await page.getByRole('link', { name: 'Accounts' }).click();
  await page.getByRole('button', { name: 'Add account' }).click();
  await page.getByLabel('Name').fill('Cleo');
  // Its own address each run, since Mailpit keeps earlier mail.
  const email = `cleo-${Date.now()}@example.com`;
  await page.getByLabel('Email').fill(email);
  await page.screenshot({ path: 'test-results/settings-add-account.png' });
  await page.getByRole('dialog').getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  const cleo = page.getByRole('listitem', { name: 'Cleo' });
  await expect(cleo).toContainText(email);

  await expect(cleo).toContainText('Invited');

  const theirs = await (await browser.newContext()).newPage();
  await theirs.goto(await linkSentTo(email));
  await theirs.getByLabel('New password').fill('first long password');
  await theirs.getByLabel('Repeat it').fill('first long password');
  await theirs.screenshot({ path: 'test-results/choose-password.png' });
  await theirs.getByRole('button', { name: 'Set password' }).click();
  await theirs.getByRole('button', { name: 'Reset password' }).click();
  await theirs.screenshot({ path: 'test-results/forgot-password.png' });
  await theirs.getByRole('button', { name: 'Back to sign in' }).click();
  await signIn(theirs, email, 'first long password');
  await expect(theirs.getByRole('link', { name: 'Settings' })).toBeVisible();
  await theirs.goto('/#settings/accounts');
  await expect(theirs.getByRole('heading', { name: 'Accounts' })).toBeHidden();

  const chosen = (name: string) => page.getByLabel(`Role of ${name}`).locator('option:checked');
  await cleo.getByLabel('Role of Cleo').selectOption('Admin');
  await expect(theirs.getByRole('heading', { name: 'Accounts' })).toBeVisible();
  await expect(chosen('Cleo')).toHaveText('Admin');

  await cleo.getByRole('button', { name: 'More actions for Cleo' }).click();
  await page.getByRole('menuitem', { name: 'Remove access' }).click();
  await page.getByRole('button', { name: 'Remove access' }).click();
  await expect(cleo).toContainText('No access');
  await expect(theirs.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await page.screenshot({ path: 'test-results/settings-accounts.png' });

  // The last admin who can sign in stays one.
  await page.getByLabel('Role of Ann').selectOption('Agent');
  await expect(page.getByText('The last admin has to stay one')).toBeVisible();
  await expect(chosen('Ann')).toHaveText('Admin');

  await page.setViewportSize({ width: 390, height: 800 });
  await page.screenshot({ path: 'test-results/settings-phone.png' });
  await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
  await page.getByRole('link', { name: 'Inbox' }).click();
  await expect(page.getByText('No ticket open')).toBeVisible();
});

test('a developer reads tickets and writes notes, and nothing else', async ({ page, browser }) => {
  await signIn(page, 'ann@example.com');
  await page.goto('/#settings/roles');
  await page.getByRole('link', { name: 'Add role' }).click();
  await page.getByLabel('Name').fill('Developer');
  await page.getByRole('checkbox', { name: 'Write internal notes' }).click();
  await page.screenshot({ path: 'test-results/settings-role.png', fullPage: true });
  await page.getByRole('button', { name: 'Add role' }).click();
  const developer = page.getByRole('listitem', { name: 'Developer' });
  await expect(developer).toContainText('Write internal notes');
  await expect(developer).toContainText('Not used');

  await page.getByRole('link', { name: 'Accounts' }).click();
  await page.getByLabel('Role of Bob').selectOption('Developer');
  await page.getByRole('link', { name: 'Roles', exact: true }).click();
  await expect(developer).toContainText('Used by 1');
  await page.screenshot({ path: 'test-results/settings-roles.png' });

  const theirs = await (await browser.newContext()).newPage();
  await signIn(theirs, 'bob@example.com');
  await theirs.goto('/#1');
  const ticket = theirs.getByRole('region', { name: 'Ticket' });
  await expect(ticket.getByRole('textbox', { name: 'Internal note' })).toBeVisible();
  for (const name of ['Reply', 'Claim', 'Assign', 'Snooze', 'Resolve']) {
    await expect(ticket.getByRole('button', { name, exact: true })).toHaveCount(0);
    await expect(ticket.getByRole('radio', { name, exact: true })).toHaveCount(0);
  }
  await ticket.getByRole('button', { name: 'More actions', exact: true }).click();
  await expect(theirs.getByRole('menuitem', { name: 'Mark as unread' })).toBeVisible();
  for (const name of [
    'Merge into another ticket…',
    'Split into a new ticket…',
    'Forward the last message…',
    'Forward the conversation…',
    'Spam',
    'Move to trash',
  ]) {
    await expect(theirs.getByRole('menuitem', { name })).toHaveCount(0);
  }
  await theirs.keyboard.press('Escape');
  await expect(theirs.getByRole('button', { name: 'Compose' })).toHaveCount(0);
  const directForward = await theirs.request.post('/api/conversations/1/forward', {
    data: {},
  });
  expect(directForward.status()).toBe(403);
  const noteEditor = ticket.getByRole('textbox', { name: 'Internal note' });
  await noteEditor.click();
  await theirs.keyboard.type('This is a bug on our side.');
  await theirs.keyboard.press('Control+Enter');
  const note = theirs.locator('article[data-direction="note"]').last();
  await expect(note.frameLocator('iframe').locator('body')).toContainText('a bug on our side');
  await theirs.screenshot({ path: 'test-results/developer-ticket.png' });
  // Asking the API directly, with the session the page has, gets no further.
  const direct = await theirs.request.post('/api/conversations/1/replies', {
    data: { text: 'Hi' },
  });
  expect(direct.status()).toBe(403);

  // More permissions show up without signing in again.
  await developer.getByRole('link', { name: 'Edit Developer' }).click();
  await page.getByRole('checkbox', { name: 'Write to customers' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(theirs.getByRole('radio', { name: 'Reply' })).toBeVisible({ timeout: 15_000 });

  // Deleting is refused while someone has it.
  await developer.getByRole('link', { name: 'Edit Developer' }).click();
  await page.getByRole('button', { name: 'Delete role' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete role' }).click();
  await expect(page.getByRole('dialog')).toContainText('still used by 1 account');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await page.goto('/#settings/accounts');
  await page.getByLabel('Role of Bob').selectOption('Agent');
  await page.goto('/#settings/roles');
  await expect(developer).toContainText('Not used');
  await developer.getByRole('link', { name: 'Edit Developer' }).click();
  await page.getByRole('button', { name: 'Delete role' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete role' }).click();
  await expect(page.getByRole('listitem', { name: 'Agent' })).toBeVisible();
  await expect(developer).toHaveCount(0);
});
