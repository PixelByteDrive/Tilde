import { expect, type Page, test } from '@playwright/test';
import {
  addMessage,
  agents,
  assignConversation,
  createApiKey,
  createConversation,
  createDb,
  customers,
  mailboxes,
} from '@tilde/db';
import { eq } from 'drizzle-orm';

/**
 * Runs beside the other files, on the same desk. So tickets made here start out resolved and
 * are never unclaimed, and everything else is deleted again.
 */
async function signIn(page: Page, name: 'ann' | 'bob') {
  // With a key, which has a rate limit of its own. The other files sign in as the same people.
  const db = createDb(process.env.DATABASE_URL!);
  const [agent] = await db
    .select()
    .from(agents)
    .where(eq(agents.email, `${name}@example.com`));
  const { key } = await createApiKey(db, { name: 'e2e', agentId: agent!.id, rateLimit: 10_000 });
  await db.$client.end();
  await page.setExtraHTTPHeaders({ authorization: `Bearer ${key}` });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
}

/** In both themes. */
async function shot(page: Page, name: string, fullPage = false) {
  const save = (path: string) =>
    page.screenshot({ path: `test-results/${path}.png`, animations: 'disabled', fullPage });
  await save(name);
  await page.emulateMedia({ colorScheme: 'light' });
  await save(`${name}-light`);
  await page.emulateMedia({ colorScheme: 'dark' });
}

test('an admin writes, orders, pauses and deletes rules', async ({ page }) => {
  await signIn(page, 'ann');
  await page.goto('/#settings/rules');
  await expect(page.getByText('No rules yet')).toBeVisible();
  await shot(page, 'rules-empty');

  await page.getByRole('link', { name: 'New rule' }).click();
  const name = page.getByLabel('Name', { exact: true });
  const save = page.getByRole('button', { name: 'Save rule' });
  // Half a rule stays in the form.
  await save.click();
  await expect(name).toBeFocused();
  await name.fill('Answer refund requests');
  await save.click();
  await expect(page.getByLabel('Action 1: what to do')).toBeFocused();

  await page.getByRole('button', { name: 'Add condition' }).click();
  await expect(page.getByLabel('Condition 1: field')).toBeFocused();
  await page.getByLabel('Condition 1: field').selectOption('Subject');
  await page.getByLabel('Condition 1: value').fill('zebra refund');
  await page.getByRole('button', { name: 'Add condition' }).click();
  await page.getByLabel('Condition 2: field').selectOption('Assigned to');
  await page.getByLabel('Condition 2: comparison').selectOption('is nobody');
  await page.getByLabel('Action 1: what to do').selectOption('Add a tag');
  await page.getByLabel('Action 1: tag').fill('refund');
  await expect(page.getByText('writes to customers by itself')).toBeHidden();
  await page.getByRole('button', { name: 'Add action' }).click();
  await page.getByLabel('Action 2: what to do').selectOption('Send a reply');
  await expect(page.getByText('This rule writes to customers by itself')).toBeVisible();
  // Only spaces get past the browser. The API says what to fix, and nothing typed is lost.
  await page.getByLabel('Action 2: text').fill('  ');
  await save.click();
  await expect(page.getByText('Action 2: Write the text')).toBeVisible();
  await page.getByLabel('Action 2: text').fill('We got your request.');
  await expect(page.getByText('Action 2: Write the text')).toBeHidden();
  await page.getByRole('button', { name: 'Move Action 2 up' }).click();
  await expect(page.getByRole('button', { name: 'Move Action 1 up' })).toBeFocused();
  await expect(page.getByLabel('Action 1: text')).toHaveValue('We got your request.');
  const sentence =
    'When a customer writes in, if the subject contains “zebra refund” and the assignee is nobody, then send the reply “We got your request.” and add the tag “refund”.';
  await expect(page.getByText(sentence)).toBeVisible();
  await shot(page, 'rules-form', true);
  await page.setViewportSize({ width: 390, height: 800 });
  await shot(page, 'rules-form-phone', true);
  expect(await page.evaluate('document.documentElement.scrollWidth')).toBe(390);
  await page.setViewportSize({ width: 1280, height: 800 });
  await save.click();

  const refunds = page.getByRole('listitem', { name: 'Answer refund requests' });
  await expect(refunds).toContainText(sentence);
  await expect(refunds).toContainText('Emails customers');

  await page.getByRole('link', { name: 'New rule' }).click();
  await name.fill('Quiet zebras');
  await page.getByLabel('When', { exact: true }).selectOption('a snoozed ticket comes back');
  await page.getByLabel('Action 1: what to do').selectOption('Snooze');
  await page.getByLabel('Action 1: how long').fill('2');
  await page.getByRole('button', { name: 'Add condition' }).click();
  await page.getByLabel('Condition 1: field').selectOption('Tags');
  await page.getByLabel('Condition 1: value').fill('zebra');
  await save.click();
  const zebras = page.getByRole('listitem', { name: 'Quiet zebras' });
  await expect(zebras).toContainText('if the tags include “zebra”, then snooze it for 2 days');

  // Ordering and pausing with the keyboard, which stays on the button that was pressed.
  const rows = page.locator('[data-slot="item"]');
  await expect(rows).toHaveCount(2);
  const up = page.getByRole('button', { name: 'Move Quiet zebras up' });
  // The screen shows a change before the server has it, and reloading would cancel it.
  const saved = (method: string) =>
    page.waitForResponse((r) => r.request().method() === method && r.url().includes('/rules/'));
  const ordered = saved('PUT');
  await up.focus();
  await page.keyboard.press('Enter');
  await expect(rows.first()).toHaveAccessibleName('Quiet zebras');
  await expect(up).toBeFocused();
  await expect(page.getByText('Quiet zebras now runs 1 of 2')).toBeAttached();
  const off = refunds.getByRole('switch');
  await expect(off).toBeChecked();
  await ordered;
  const paused = saved('PATCH');
  await off.focus();
  await page.keyboard.press('Space');
  await expect(off).not.toBeChecked();
  await paused;
  await page.reload();
  await expect(rows.first()).toHaveAccessibleName('Quiet zebras');
  await expect(off).not.toBeChecked();
  await shot(page, 'rules-list');
  await page.setViewportSize({ width: 390, height: 800 });
  await shot(page, 'rules-list-phone');
  expect(await page.evaluate('document.documentElement.scrollWidth')).toBe(390);
  await page.setViewportSize({ width: 1280, height: 800 });

  // What was saved comes back in the form.
  await refunds.getByRole('link', { name: 'Answer refund requests' }).click();
  await expect(page.getByLabel('Condition 2: comparison')).toHaveValue('is_empty');
  await expect(page.getByLabel('Action 1: text')).toHaveValue('We got your request.');
  await page.getByRole('button', { name: 'Remove Condition 2' }).click();
  await save.click();
  await expect(refunds).not.toContainText('the assignee is nobody');
  await expect(off).not.toBeChecked();

  for (const rule of [refunds, zebras]) {
    await rule.getByRole('button', { name: /^More actions/ }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete rule' }).click();
    await expect(rule).toBeHidden();
  }
  await expect(page.getByText('No rules yet')).toBeVisible();
});

test('an admin writes macros, and one that a rule runs cannot be deleted', async ({ page }) => {
  await signIn(page, 'ann');
  await page.goto('/#settings/macros');
  await page.getByRole('link', { name: 'New macro' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Zebra goodbye');
  await page.getByLabel('Action 1: what to do').selectOption('Send a reply');
  await page.getByLabel('Action 1: text').fill('Goodbye!');
  await expect(page.getByText('sends its reply straight away')).toBeVisible();
  await page.getByRole('button', { name: 'Save macro' }).click();
  const macro = page.getByRole('listitem', { name: 'Zebra goodbye' });
  await expect(macro).toContainText('Send the reply “Goodbye!”.');

  await macro.getByRole('link').click();
  await page.getByRole('button', { name: 'Add action' }).click();
  await page.getByLabel('Action 2: what to do').selectOption('Set the status');
  await page.getByLabel('Action 2: status').selectOption('Resolved');
  await page.getByRole('button', { name: 'Save macro' }).click();
  await expect(macro).toContainText('and set the status to Resolved.');
  await shot(page, 'macros-list');

  await page.goto('/#settings/rules/new');
  await page.getByLabel('Name', { exact: true }).fill('Zebra leaves');
  await page.getByRole('button', { name: 'Add condition' }).click();
  await page.getByLabel('Condition 1: field').selectOption('Message');
  await page.getByLabel('Condition 1: value').fill('zebra leaves');
  await page.getByLabel('Action 1: what to do').selectOption('Run a macro');
  await page.getByLabel('Action 1: macro').selectOption('Zebra goodbye');
  // The mail is in the macro, and the warning finds it there.
  await expect(page.getByText('This rule writes to customers by itself')).toBeVisible();
  await page.getByRole('button', { name: 'Save rule' }).click();
  const rule = page.getByRole('listitem', { name: 'Zebra leaves' });
  await expect(rule).toContainText('Emails customers');

  await page.getByRole('link', { name: 'Macros' }).click();
  await macro.getByRole('link').click();
  await expect(page.getByText('The rule “Zebra leaves” runs this macro')).toBeVisible();
  await shot(page, 'macros-form', true);
  await page.getByRole('link', { name: 'Cancel' }).click();
  const remove = async (what: 'macro' | 'rule') => {
    await page.getByRole('button', { name: /^More actions for Zebra/ }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: `Delete ${what}` }).click();
  };
  await remove('macro');
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
    'The rule “Zebra leaves” still runs this macro',
  );
  await shot(page, 'macros-in-use');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('link', { name: 'Rules' }).click();
  await remove('rule');
  await expect(rule).toBeHidden();
  await page.getByRole('link', { name: 'Macros' }).click();
  await remove('macro');
  await expect(macro).toBeHidden();
});

test('people save filters as views, and only admins share them', async ({ page, browser }) => {
  await signIn(page, 'ann');
  // A second mailbox, which is when there is something to choose between.
  await page.route('**/api/mailboxes', async (route) => {
    const { items } = await (await route.fetch()).json();
    const other = { ...items[0], id: 2, address: 'sales@example.org' };
    await route.fulfill({ json: { items: [...items, other] } });
  });
  const filter = page.getByRole('button', { name: 'Filter' });
  await filter.click();
  await expect(page.getByRole('menuitem', { name: 'Save as a view…' })).toBeHidden();
  await page.getByRole('menuitemcheckbox', { name: 'Snoozed' }).click();
  await page.getByRole('menuitemradio', { name: 'Someone else' }).click();
  await page.getByRole('menuitemradio', { name: 'sales@example.org' }).click();
  await page.getByRole('menuitem', { name: 'Save as a view…' }).scrollIntoViewIfNeeded();
  await shot(page, 'views-menu');
  await page.getByRole('menuitem', { name: 'Save as a view…' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Snoozed, assigned to someone else, in sales@example.org.');
  await dialog.getByLabel('Name').fill('Zebra crossing');
  await dialog.getByLabel('Share with the team').check();
  await shot(page, 'views-save');
  await dialog.getByRole('button', { name: 'Save view' }).click();
  await expect(dialog).toBeHidden();
  const view = page.getByRole('region', { name: 'Zebra crossing' });
  await expect(view).toContainText('Nothing here.');

  const bobs = await (await browser.newContext()).newPage();
  await signIn(bobs, 'bob');
  await expect(bobs.getByRole('region', { name: 'Zebra crossing' })).toBeVisible();
  await expect(bobs.getByRole('button', { name: /Zebra crossing$/ })).toHaveCount(1);
  await bobs.getByRole('button', { name: 'Filter' }).click();
  await bobs.getByRole('menuitemcheckbox', { name: 'Spam' }).click();
  await bobs.getByRole('menuitem', { name: 'Save as a view…' }).click();
  await bobs.getByLabel('Name').fill('Zebra junk');
  await expect(bobs.getByLabel('Share with the team')).toBeHidden();
  await bobs.getByRole('button', { name: 'Save view' }).click();
  const junk = bobs.getByRole('region', { name: 'Zebra junk' });
  await expect(junk).toBeVisible();

  await page.getByRole('button', { name: 'Change the view Zebra crossing' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(dialog).toContainText('changes for everyone');
  await dialog.getByLabel('Name').fill('Zebra herd');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(bobs.getByRole('region', { name: 'Zebra herd' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Zebra junk' })).toBeHidden();
  await shot(page, 'views-drawer');

  for (const [who, name] of [
    [page, 'Zebra herd'],
    [bobs, 'Zebra junk'],
  ] as const) {
    await who.getByRole('button', { name: `Change the view ${name}` }).click();
    await who.getByRole('menuitem', { name: 'Delete' }).click();
    await who.getByRole('button', { name: 'Delete view' }).click();
    await expect(who.getByRole('region', { name })).toBeHidden();
  }
  await expect(bobs.getByRole('region', { name: 'Zebra herd' })).toBeHidden();
});

/** Resolved tickets of Bob's, which no other test looks at. */
async function seed() {
  const db = createDb(process.env.DATABASE_URL!);
  const [mailbox] = await db.select().from(mailboxes).orderBy(mailboxes.id).limit(1);
  const [bob] = await db.select().from(agents).where(eq(agents.email, 'bob@example.com'));
  const ticket = async (customerId: number, subject: string, texts: string[]) => {
    const { id } = await createConversation(db, {
      subject,
      mailboxId: mailbox!.id,
      customerId,
      status: 'closed',
    });
    await assignConversation(db, id, { assigneeId: bob!.id });
    for (const bodyText of texts) {
      await addMessage(db, id, { direction: 'inbound', bodyText, authorCustomerId: customerId });
    }
    return id;
  };
  const customer = async (primaryEmail: string, name: string) =>
    (await db.insert(customers).values({ primaryEmail, name }).returning())[0]!.id;
  const noor = await customer('noor@example.org', 'Noor Haddad');
  const eli = await customer('eli@example.net', 'Eli Ward');
  const ids = {
    twice: await ticket(noor, 'Charged twice for the zebra print', [
      'I was charged twice for order 1042.',
      'Also, could you change my delivery address?',
    ]),
    refund: await ticket(noor, 'Where is my refund?', ['It has been a week.']),
    crate: await ticket(eli, 'Crate arrived broken', ['The stripes came off.']),
  };
  await db.$client.end();
  return ids;
}

test('merges a ticket into another, and splits messages off', async ({ page }) => {
  const { twice, refund } = await seed();
  await signIn(page, 'bob');
  await page.goto(`/#${twice}`);
  const heading = page.getByRole('region', { name: 'Ticket' }).getByRole('heading', { level: 2 });
  await expect(heading).toHaveText('Charged twice for the zebra print');
  const more = async (item: string) => {
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: item }).click();
  };

  await more('Merge into another ticket…');
  const dialog = page.getByRole('dialog');
  const merge = dialog.getByRole('button', { name: 'Merge' });
  // The same customer's come first, and any other can be searched for.
  await expect(
    dialog.getByRole('region', { name: 'Other tickets from Noor Haddad' }),
  ).toBeVisible();
  await expect(dialog.getByRole('radio')).toHaveCount(1);
  await expect(merge).toBeDisabled();
  await dialog.getByRole('searchbox').fill('stripes');
  await expect(dialog.getByRole('radio', { name: /Crate arrived broken/ })).toBeVisible();
  await dialog.getByRole('radio', { name: /Crate arrived broken/ }).check();
  await expect(merge).toBeEnabled();
  await dialog.getByRole('searchbox').fill('');
  await expect(merge).toBeDisabled();
  await dialog.getByRole('radio', { name: /Where is my refund/ }).check();
  await expect(dialog).toContainText('“Where is my refund?” stays, and gets');
  await expect(dialog).toContainText('cannot be undone');
  await shot(page, 'merge');
  await page.setViewportSize({ width: 390, height: 800 });
  await shot(page, 'merge-phone');
  await page.setViewportSize({ width: 1280, height: 800 });
  await merge.click();
  await expect(heading).toHaveText('Where is my refund?');
  await expect(page).toHaveURL(new RegExp(`#${refund}$`));
  await expect(page.locator('article')).toHaveCount(3);

  // An old link leads to the ticket that replaced it.
  await page.goto('/#settings');
  await page.goto(`/#${twice}`);
  await expect(page).toHaveURL(new RegExp(`#${refund}$`));
  await expect(heading).toHaveText('Where is my refund?');
  await expect(page.getByText('That ticket was merged into this one')).toBeVisible();

  // From a message, which is then already chosen.
  await page.getByText('Also, could you change').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Split into a new ticket…' }).click();
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(1);
  await dialog.getByRole('checkbox', { name: /Noor/ }).nth(0).check();
  // The last one has to stay.
  await expect(dialog.getByRole('checkbox', { checked: false })).toBeDisabled();
  await expect(dialog).toContainText('At least one message has to stay');
  await shot(page, 'split-one-left');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await more('Split into a new ticket…');
  await expect(dialog.getByRole('button', { name: 'Split' })).toBeDisabled();
  const address = dialog.getByRole('checkbox', { name: /Noor/ }).nth(1);
  await address.focus();
  await page.keyboard.press('Space');
  await dialog.getByLabel('Subject of the new ticket').fill('New delivery address');
  await shot(page, 'split');
  await dialog.getByRole('button', { name: 'Split' }).click();
  await expect(heading).toHaveText('New delivery address');
  await expect(page.locator('article')).toHaveCount(1);
  await expect(page.locator('article')).toContainText('delivery address');
  // Not left open, for the tests that count open tickets.
  await page.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(page.getByTestId('ticket-state')).toContainText('Resolved');
});
