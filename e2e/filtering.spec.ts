import { expect, test } from '@playwright/test';
import { addMessage, heldMessages, mailboxes } from '@tilde/db';
import { eq } from 'drizzle-orm';
import nodemailer from 'nodemailer';
import { desk, onPhone, open, shot } from './desk';

test('an admin blocks a sender, sees their mail held and releases it', async ({ page }) => {
  const { db, run, customer, ids } = await desk(page, 'filters', ['closed']);
  const earlier = `<${run}@example.com>`;
  await addMessage(db, ids[0]!, {
    direction: 'outbound',
    sentStatus: 'sent',
    rfcMessageId: earlier,
  });
  // The desk signed in someone who is not an admin, so sign in as one.
  await page.request.post('/api/auth/login', {
    data: { email: 'ann@example.com', password: 'correct horse battery' },
  });
  await page.goto('/#settings/filtering');
  await expect(page.getByRole('heading', { name: 'Filtering' })).toBeVisible();

  const sender = `eve-${run}@example.net`;
  await page.getByRole('button', { name: 'Add to the blocklist' }).click();
  await page.getByLabel('Address or domain').fill(sender);
  await page.getByRole('dialog').getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('region', { name: 'Blocklist' })).toContainText(sender);

  const smtp = nodemailer.createTransport({ host: '127.0.0.1', port: 3025, ignoreTLS: true });
  await smtp.sendMail({
    from: sender,
    to: process.env.E2E_MAILBOX,
    subject: `Held ${run}`,
    text: `Away until Monday ${run}`,
    // An automatic answer on a resolved ticket leaves it resolved, so that releasing it adds
    // no open ticket for other tests to count.
    inReplyTo: earlier,
    headers: { 'Auto-Submitted': 'auto-replied' },
  });
  smtp.close();
  await expect.poll(() => db.$count(heldMessages, eq(heldMessages.sender, sender))).toBe(1);
  await page.reload();
  const held = page.getByRole('listitem', { name: sender });
  await expect(held).toContainText(`Blocked by ${sender}`);
  await shot(page, 'settings-filtering');
  await onPhone(page, 'settings-filtering-phone');
  await page.setViewportSize({ width: 1280, height: 800 });

  // Switching to an empty allowlist is asked about first.
  const [mailbox] = await db.select().from(mailboxes).orderBy(mailboxes.id).limit(1);
  const toggle = page.getByRole('radiogroup', { name: `Filtering for ${mailbox!.address}` });
  await toggle.getByRole('radio', { name: 'Allowlist' }).click();
  await expect(page.getByRole('dialog')).toContainText('all new mail');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(toggle.getByRole('radio', { name: 'Blocklist' })).toBeChecked();

  await page.getByRole('button', { name: `Release the message from ${sender}` }).click();
  await expect(held).toBeHidden();
  await open(page, ids[0]!);
  await expect(page.getByText(`Away until Monday ${run}`)).toBeVisible();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Filter sender' }).click();
  await expect(page.getByLabel('Address or domain')).toHaveValue(customer);
});
