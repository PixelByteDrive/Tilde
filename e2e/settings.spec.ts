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

  await cleo.getByLabel('Role of Cleo').selectOption('admin');
  await expect(theirs.getByRole('heading', { name: 'Accounts' })).toBeVisible();
  await expect(cleo.getByLabel('Role of Cleo')).toHaveValue('admin');

  await cleo.getByRole('button', { name: 'More actions for Cleo' }).click();
  await page.getByRole('menuitem', { name: 'Remove access' }).click();
  await page.getByRole('button', { name: 'Remove access' }).click();
  await expect(cleo).toContainText('No access');
  await expect(theirs.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await page.screenshot({ path: 'test-results/settings-accounts.png' });

  // The last admin who can sign in stays one.
  await page.getByLabel('Role of Ann').selectOption('agent');
  await expect(page.getByText('The last admin cannot be made an agent')).toBeVisible();
  await expect(page.getByLabel('Role of Ann')).toHaveValue('admin');

  await page.setViewportSize({ width: 390, height: 800 });
  await page.screenshot({ path: 'test-results/settings-phone.png' });
  await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
  await page.getByRole('link', { name: 'Inbox' }).click();
  await expect(page.getByText('No ticket open')).toBeVisible();
});
