import { expect, test } from '@playwright/test';

test('an agent works a ticket end to end with the keyboard', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('ann@example.com');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.keyboard.press('Enter');

  const unclaimed = page.getByRole('region', { name: 'Unclaimed' });
  const mine = page.getByRole('region', { name: 'Mine' });
  await expect(unclaimed.locator('[data-ticket]')).toHaveCount(2);
  const card = unclaimed.getByRole('button', { name: /Cannot reset my password/ });
  await expect(card.getByLabel('Unread')).toBeVisible();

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
  await page.keyboard.type('Try this new link.');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByText('Sent', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Reply' })).toHaveValue('');

  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await page.keyboard.type('Told them on the phone too.');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('article.note')).toContainText('Told them on the phone');

  // Assign to a teammate from the menu.
  await page.keyboard.press('Escape');
  await page.keyboard.press('a');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ticket header p')).toContainText('Bob');

  await page.keyboard.press('s');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ticket header p')).toContainText('snoozed until');

  await page.keyboard.press('e');
  await expect(page.locator('.ticket header p')).toContainText('closed');
  await page.screenshot({ path: 'test-results/inbox.png' });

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
});
