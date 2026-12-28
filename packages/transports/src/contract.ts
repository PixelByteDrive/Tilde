import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { MailTransport, OutboundMessage } from './types';

export interface ContractHarness {
  /** A transport for a new, empty mailbox. */
  transport: MailTransport;
  /** Puts a message into that mailbox, from outside. */
  deliver(messageId: string): Promise<void>;
  /** The raw MIME of a sent message, once it arrives. */
  received(message: OutboundMessage): Promise<string>;
}

const newId = () => `<${randomUUID()}@example.org>`;

/** Behaviour every adapter must have. */
export function transportContract(name: string, setup: () => ContractHarness) {
  describe(`${name} contract`, () => {
    it('passes verification', async () => {
      await expect(setup().transport.verify()).resolves.toBeUndefined();
    });

    it('returns nothing for an empty mailbox', async () => {
      await expect(setup().transport.fetchSince(null)).resolves.toMatchObject({ messages: [] });
    });

    it('fetches delivered mail as raw MIME, repeatably', async () => {
      const { transport, deliver } = setup();
      const id = newId();
      await deliver(id);

      const first = await transport.fetchSince(null);
      expect(first.messages).toHaveLength(1);
      expect(first.messages[0]!.raw.toString()).toContain(id);
      expect(first.messages[0]!.oversized).toBe(false);

      const again = await transport.fetchSince(null);
      expect(again.messages.map((m) => m.raw)).toEqual(first.messages.map((m) => m.raw));
      expect(again.nextCursor).toBe(first.nextCursor);
    });

    it('returns only newer mail after the cursor', async () => {
      const { transport, deliver } = setup();
      await deliver(newId());
      const { nextCursor } = await transport.fetchSince(null);
      await expect(transport.fetchSince(nextCursor)).resolves.toEqual({
        messages: [],
        nextCursor,
      });

      const later = newId();
      await deliver(later);
      const next = await transport.fetchSince(nextCursor);
      expect(next.messages).toHaveLength(1);
      expect(next.messages[0]!.raw.toString()).toContain(later);
    });

    it('can skip everything already there, and stop at that point', async () => {
      const { transport, deliver } = setup();
      await deliver(newId());
      const latest = await transport.latestCursor();
      await expect(transport.fetchSince(latest)).resolves.toMatchObject({ messages: [] });

      const later = newId();
      await deliver(later);
      const after = await transport.fetchSince(latest);
      expect(after.messages).toHaveLength(1);
      expect(after.messages[0]!.raw.toString()).toContain(later);

      const before = await transport.fetchSince(null, { upTo: latest });
      expect(before.messages).toHaveLength(1);
      expect(before.messages[0]!.raw.toString()).not.toContain(later);
    });

    it('sends with threading headers', async () => {
      const { transport, received } = setup();
      const message: OutboundMessage = {
        from: { address: 'support@example.com', name: 'Support' },
        to: ['ada@example.org'],
        replyTo: 'support+t-1-abc@example.com',
        subject: `Reply ${randomUUID()}`,
        text: 'Have you tried turning it off and on?',
        messageId: newId(),
        inReplyTo: '<question@example.org>',
        references: ['<first@example.org>', '<question@example.org>'],
        autoSubmitted: true,
      };

      await expect(transport.send(message)).resolves.toMatchObject({ rejected: [] });

      const raw = (await received(message)).replace(/\r?\n[ \t]+/g, ' ');
      expect(raw).toContain(`Message-ID: ${message.messageId}`);
      expect(raw).toContain('In-Reply-To: <question@example.org>');
      expect(raw).toContain('References: <first@example.org> <question@example.org>');
      expect(raw).toContain('Reply-To: support+t-1-abc@example.com');
      expect(raw).toContain('Auto-Submitted: auto-replied');
    });

    it('sends files with their names, types and bytes', async () => {
      const { transport, received } = setup();
      const content = Buffer.from([0, 255, 13, 10, 46, 10, 1]);
      const message: OutboundMessage = {
        from: { address: 'support@example.com' },
        to: ['ada@example.org'],
        subject: `Files ${randomUUID()}`,
        text: 'Attached',
        html: '<p>Attached</p>',
        attachments: [{ filename: 'été.bin', contentType: 'application/x-test', content }],
        messageId: newId(),
      };
      await expect(transport.send(message)).resolves.toMatchObject({ rejected: [] });
      const raw = (await received(message)).replace(/\r?\n[ \t]+/g, ' ');
      expect(raw).toContain('Content-Type: application/x-test');
      expect(raw).toMatch(
        /Content-Disposition: attachment; filename\*0\*=utf-8''%C3%A9t%C3%A9\.bin/,
      );
      expect(raw).toContain(content.toString('base64'));
    });

    it('delivers to Bcc recipients', async () => {
      const { transport, received } = setup();
      const message: OutboundMessage = {
        from: { address: 'support@example.com' },
        to: ['ada@example.org'],
        cc: ['bob@example.org'],
        bcc: ['eve@example.org'],
        subject: `Quiet copy ${randomUUID()}`,
        text: 'Hello',
        messageId: newId(),
      };
      await expect(transport.send(message)).resolves.toMatchObject({ rejected: [] });
      // Mailpit adds this line itself, for recipients the message does not name.
      expect(await received(message)).toMatch(/^Bcc: <?eve@example\.org>?\r?$/m);
    });
  });
}
