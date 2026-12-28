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
  await page.screenshot({ path: 'test-results/inbox-dark.png' });

  await page.emulateMedia({ colorScheme: 'light' });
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
  await dialog.getByLabel('To').fill('grace@example.org');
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

  // Without room beside the ticket, the customer opens over it.
  await expect(page.getByRole('button', { name: 'Customer' })).toBeHidden();
  await page.setViewportSize({ width: 900, height: 800 });
  await page.getByRole('button', { name: 'Customer' }).click();
  await expect(page.getByRole('dialog', { name: 'Customer' })).toContainText('mallory@example.net');
});
