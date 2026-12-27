import { expect, test } from '@playwright/test';

test('an agent works a ticket end to end with the keyboard', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('ann@example.com');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.keyboard.press('Enter');

  const unclaimed = page.getByRole('region', { name: 'Unclaimed' });
  const mine = page.getByRole('region', { name: 'My tickets' });
  await expect(unclaimed.locator('[data-ticket]')).toHaveCount(2);
  const card = unclaimed.getByRole('button', { name: /Cannot reset my password/ });
  await expect(card.getByLabel('Unread')).toBeVisible();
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
  await expect(card.getByLabel('Unread')).toBeHidden();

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

  // Assign to a teammate from the menu.
  await page.keyboard.press('Escape');
  await page.keyboard.press('a');
  const bob = page.getByRole('menuitem', { name: 'Bob' });
  await expect(page.getByRole('menuitem', { name: 'Ann' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(bob).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('ticket-state')).toContainText('Bob');

  await expect(page.getByRole('menu')).toBeHidden();
  await page.keyboard.press('s');
  await expect(page.getByRole('menuitem', { name: '3 hours' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('ticket-state')).toContainText('snoozed until');

  await expect(page.getByRole('menu')).toBeHidden();
  await page.keyboard.press('e');
  await expect(page.getByTestId('ticket-state')).toContainText('closed');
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
  await page.screenshot({ path: 'test-results/inbox-dark.png' });

  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(600); // Let the colour transitions finish.
  await page.screenshot({ path: 'test-results/inbox-light.png' });

  await page.keyboard.press('/');
  await page.keyboard.type('reset');
  await expect(page.getByRole('navigation').locator('[data-ticket]')).toHaveCount(1);
});

test('shows formatted mail without running anything in it', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('bob@example.com');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /Hostile formatting/ }).click();

  await expect(page.frameLocator('iframe[title="Email body"]').locator('b')).toHaveText('there');
  await expect(page).toHaveTitle('Tilde');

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
});
