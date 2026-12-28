import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldTitle } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { api, useChange } from './api';
import { Service } from './Integrations';
import { Problem } from './Problem';

const STARTS = {
  fresh: 'Files only mail that arrives from now on.',
  import: 'Also brings in the inbox and Sent folder, as resolved tickets.',
};
const RESEND_IMPORT = 'Also brings in mail Resend has already received, as resolved tickets.';

function Server({ name, label, port }: { name: string; label: string; port: number }) {
  return (
    <div className="grid sm:grid-cols-[minmax(0,1fr)_5rem_7.5rem] gap-3">
      <Field>
        <FieldLabel htmlFor={name}>{label} server</FieldLabel>
        <Input
          id={name}
          name={name}
          placeholder={`${name}.example.org`}
          autoCapitalize="none"
          spellCheck={false}
          required
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${name}-port`} aria-label={`${label} port`}>
          Port
        </FieldLabel>
        <Input
          id={`${name}-port`}
          name={`${name}Port`}
          inputMode="numeric"
          pattern="[0-9]{1,5}"
          title="A port number"
          defaultValue={port}
          required
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${name}-security`} aria-label={`${label} security`}>
          Security
        </FieldLabel>
        <NativeSelect id={`${name}-security`} name={`${name}Security`}>
          <NativeSelectOption value="tls">TLS</NativeSelectOption>
          <NativeSelectOption value="starttls">STARTTLS</NativeSelectOption>
        </NativeSelect>
      </Field>
    </div>
  );
}

function bodyOf(type: 'resend' | 'smtp-imap', start: string, form: FormData) {
  const text = (name: string) => String(form.get(name) ?? '');
  const common = { type, start, address: text('address') };
  if (type === 'resend') return { ...common, apiKey: text('secret') };
  const server = (name: string) => ({
    host: text(name),
    port: Number(text(`${name}Port`)),
    security: text(`${name}Security`),
  });
  return {
    ...common,
    user: text('user') || undefined,
    password: text('secret'),
    imap: server('imap'),
    smtp: server('smtp'),
  };
}

export function ConnectMailbox({ type }: { type: 'resend' | 'smtp-imap' }) {
  const [start, setStart] = useState<keyof typeof STARTS>('fresh');
  const resend = type === 'resend';
  const connect = useChange(async (form: FormData) => {
    const mailbox = await api<{ id: number; address: string }>(
      '/mailboxes',
      bodyOf(type, start, form),
    );
    toast.success(`${mailbox.address} is connected`, {
      description: 'New mail shows up within a minute.',
    });
    // Resend still needs its DNS record.
    location.hash = resend ? `settings/integrations/${mailbox.id}` : 'settings/integrations';
  });

  return (
    <form
      className="mx-auto grid w-full max-w-[480px] gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate(new FormData(event.currentTarget));
      }}
    >
      <Service
        variant="plain"
        type={type}
        name={resend ? 'Connect Resend' : 'Connect IMAP and SMTP'}
        detail={
          resend
            ? 'Mail is checked every 30 seconds'
            : 'Use an app password if your provider has them'
        }
      />
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="address">Support address</FieldLabel>
          <Input
            id="address"
            name="address"
            type="email"
            placeholder={resend ? 'support@help.example.org' : 'support@example.org'}
            autoComplete="off"
            required
            autoFocus
          />
        </Field>
        {!resend && (
          <Field>
            <FieldLabel htmlFor="user">Username</FieldLabel>
            <Input id="user" name="user" autoComplete="off" autoCapitalize="none" />
            <FieldDescription>Leave empty if it is the address.</FieldDescription>
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="secret">{resend ? 'API key' : 'Password'}</FieldLabel>
          {/* "new-password" keeps the browser from filling in your Tilde password. */}
          <Input id="secret" name="secret" type="password" autoComplete="new-password" required />
          <FieldDescription>
            {resend && 'Needs full access. '}It is stored encrypted and never shown again.
          </FieldDescription>
        </Field>
        {!resend && (
          <>
            <Server name="imap" label="IMAP" port={993} />
            <Server name="smtp" label="SMTP" port={465} />
          </>
        )}
        <Field>
          <FieldTitle id="start">Mail already there</FieldTitle>
          <ToggleGroup
            type="single"
            size="sm"
            aria-labelledby="start"
            value={start}
            // Choosing the chosen one again would clear it.
            onValueChange={(value) => value && setStart(value as keyof typeof STARTS)}
          >
            <ToggleGroupItem value="fresh">Start fresh</ToggleGroupItem>
            <ToggleGroupItem value="import">Import history</ToggleGroupItem>
          </ToggleGroup>
          <FieldDescription>
            {resend && start === 'import' ? RESEND_IMPORT : STARTS[start]}
          </FieldDescription>
        </Field>
        <Problem error={connect.error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={connect.isPending}>
            {connect.isPending && <Spinner data-icon="inline-start" />}
            Check and connect
          </Button>
          <Button variant="ghost" asChild>
            <a href="#settings/integrations">Cancel</a>
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
