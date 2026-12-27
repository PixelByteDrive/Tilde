import nodemailer from 'nodemailer';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { transportContract } from './contract';
import { smtpImapTransport, type SmtpImapConfig } from './smtp-imap';

// Mail arrives over IMAP from GreenMail and leaves over SMTP to Mailpit.
function harness(overrides: Partial<SmtpImapConfig> = {}) {
  const address = `${randomUUID()}@example.com`;
  const local = { host: '127.0.0.1', security: 'none' as const };
  const transport = smtpImapTransport({
    imap: { ...local, port: 3143, auth: { user: address, password: 'x' } },
    smtp: { ...local, port: 1026 },
    ...overrides,
  });

  const deliver = async (messageId: string, text = 'Help!') => {
    const sender = nodemailer.createTransport({ host: '127.0.0.1', port: 3025, ignoreTLS: true });
    await sender.sendMail({
      from: 'ada@example.org',
      to: address,
      subject: 'Question',
      text,
      messageId,
    });
    sender.close();
  };

  return { transport, deliver };
}

async function mailpit(path: string) {
  const response = await fetch(`http://127.0.0.1:8026/api/v1/${path}`);
  if (!response.ok) throw new Error(`Mailpit: HTTP ${response.status}`);
  return response;
}

transportContract('smtp-imap', () => ({
  ...harness(),
  received: (message) =>
    vi.waitFor(async () => {
      const query = encodeURIComponent(`subject:"${message.subject}"`);
      const found = (await (await mailpit(`search?query=${query}`)).json()) as {
        messages: { ID: string }[];
      };
      expect(found.messages).toHaveLength(1);
      return (await mailpit(`message/${found.messages[0]!.ID}/raw`)).text();
    }),
}));

describe('smtp-imap', () => {
  it('works through a backlog in batches', async () => {
    const { transport, deliver } = harness({ batchSize: 2 });
    for (const n of [1, 2, 3]) await deliver(`<batch-${n}@example.org>`);

    const first = await transport.fetchSince(null);
    const second = await transport.fetchSince(first.nextCursor);
    expect(first.messages).toHaveLength(2);
    expect(second.messages).toHaveLength(1);
  });

  it('returns only the headers of an oversized message', async () => {
    const { transport, deliver } = harness({ maxMessageBytes: 2000 });
    await deliver('<big@example.org>', 'x'.repeat(5000));

    const [message] = (await transport.fetchSince(null)).messages;
    expect(message!.oversized).toBe(true);
    expect(message!.raw.toString()).toContain('<big@example.org>');
    expect(message!.raw.length).toBeLessThan(2000);
  });

  it('starts over when the folder has been renumbered', async () => {
    const { transport, deliver } = harness();
    await deliver('<renumbered@example.org>');
    await expect(transport.fetchSince('1:999999')).resolves.toMatchObject({
      messages: [{ oversized: false }],
    });
  });

  it('notices new mail without waiting for the poll', async () => {
    const { transport, deliver } = harness({ pollIntervalMs: 600_000 });
    const onChange = vi.fn();
    const stop = transport.watch(onChange);
    try {
      await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
      await deliver('<pushed@example.org>');
      await vi.waitFor(() => expect(onChange.mock.calls.length).toBeGreaterThan(1), 5000);
    } finally {
      await stop();
    }
  });

  it('falls back to polling when it cannot connect', async () => {
    const auth = { user: 'nobody', password: 'x' };
    const { transport } = harness({
      imap: { host: '127.0.0.1', port: 1, security: 'none', auth },
      pollIntervalMs: 20,
    });
    const onChange = vi.fn();
    const stop = transport.watch(onChange);
    try {
      await vi.waitFor(() => expect(onChange.mock.calls.length).toBeGreaterThan(1));
    } finally {
      await stop();
    }
  });
});
