import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldTitle } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { strings } from '@tilde/shared/strings';
import { api, useChange } from './api';
import { Service } from './Integrations';
import { Problem } from './Problem';
import { serviceOf, type Service as Kind } from './services';

const STARTS = strings.connect.starts;

interface Entry {
  name: string;
  label: string;
  secret?: boolean;
  optional?: boolean;
  placeholder?: string;
  hint?: string;
}

const words = strings.connect;
const app: Entry[] = [
  { name: 'clientId', label: words.clientId },
  { name: 'clientSecret', label: words.clientSecret, secret: true, hint: words.secretHint },
];
/** What each service asks for, besides the address. IMAP and SMTP have a form of their own. */
const FIELDS: Record<Exclude<Kind['type'], 'smtp-imap'>, Entry[]> = {
  resend: [{ name: 'apiKey', label: words.apiKey, secret: true, hint: words.resendSecretHint }],
  postmark: [
    { name: 'serverToken', label: words.serverToken, secret: true, hint: words.secretHint },
  ],
  mailgun: [
    { name: 'domain', label: words.domain, placeholder: words.domainPlaceholder },
    { name: 'apiKey', label: words.apiKey, secret: true, hint: words.secretHint },
  ],
  ses: [
    { name: 'accessKeyId', label: words.accessKeyId },
    { name: 'secretAccessKey', label: words.secretAccessKey, secret: true, hint: words.secretHint },
    { name: 'region', label: words.awsRegion, placeholder: 'eu-west-1' },
    { name: 'bucket', label: words.bucket },
    { name: 'prefix', label: words.prefix, optional: true, hint: words.prefixHint },
  ],
  microsoft: [
    ...app,
    { name: 'tenant', label: words.tenant, optional: true, hint: words.tenantHint },
  ],
  gmail: app,
};

/** These are connected by signing in, on the service's own site. */
const signsIn = (type: Kind['type']) => type === 'microsoft' || type === 'gmail';

function Server({ name, label, port }: { name: string; label: string; port: number }) {
  return (
    <div className="grid sm:grid-cols-[minmax(0,1fr)_5rem_7.5rem] gap-3">
      <Field>
        <FieldLabel htmlFor={name}>{strings.connect.server(label)}</FieldLabel>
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
        <FieldLabel htmlFor={`${name}-port`} aria-label={strings.connect.portOf(label)}>
          {strings.connect.port}
        </FieldLabel>
        <Input
          id={`${name}-port`}
          name={`${name}Port`}
          inputMode="numeric"
          pattern="[0-9]{1,5}"
          title={strings.connect.portHint}
          defaultValue={port}
          required
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${name}-security`} aria-label={strings.connect.securityOf(label)}>
          {strings.connect.security}
        </FieldLabel>
        <NativeSelect id={`${name}-security`} name={`${name}Security`}>
          <NativeSelectOption value="tls">TLS</NativeSelectOption>
          <NativeSelectOption value="starttls">STARTTLS</NativeSelectOption>
        </NativeSelect>
      </Field>
    </div>
  );
}

function bodyOf(type: Kind['type'], start: string, form: FormData) {
  const text = (name: string) => String(form.get(name) ?? '');
  const common = { type, start, address: text('address') };
  if (type !== 'smtp-imap') {
    const names = [...FIELDS[type].map((f) => f.name), ...(type === 'mailgun' ? ['region'] : [])];
    const given = names.filter((name) => text(name)).map((name) => [name, text(name)]);
    return { ...common, ...Object.fromEntries(given) };
  }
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

export function ConnectMailbox({ type }: { type: Kind['type'] }) {
  const [start, setStart] = useState<keyof typeof STARTS>('fresh');
  const imap = type === 'smtp-imap';
  const signIn = signsIn(type);
  const connect = useChange(async (form: FormData) => {
    const body = bodyOf(type, start, form);
    if (signIn) {
      const { url } = await api<{ url: string }>('/mailboxes/sign-in', body);
      location.assign(url);
      return;
    }
    const mailbox = await api<{ id: number; address: string }>('/mailboxes', body);
    toast.success(strings.connect.connected(mailbox.address), {
      description: type === 'postmark' ? undefined : strings.connect.mailSoon,
    });
    // Resend still needs its DNS record, and Postmark its webhook.
    const next = type === 'resend' || type === 'postmark' ? `/${mailbox.id}` : '';
    location.hash = `settings/integrations${next}`;
  });
  const imports = strings.connect.imports as Partial<Record<Kind['type'], string>>;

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
        name={strings.connect.title(serviceOf(type)!.name)}
        detail={strings.connect.about[type]}
      />
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="address">{strings.connect.address}</FieldLabel>
          <Input
            id="address"
            name="address"
            type="email"
            placeholder={
              type === 'resend'
                ? strings.connect.resendPlaceholder
                : strings.connect.addressPlaceholder
            }
            autoComplete="off"
            required
            autoFocus
          />
        </Field>
        {imap ? (
          <>
            <Field>
              <FieldLabel htmlFor="user">{strings.connect.username}</FieldLabel>
              <Input id="user" name="user" autoComplete="off" autoCapitalize="none" />
              <FieldDescription>{strings.connect.usernameHint}</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="secret">{strings.common.password}</FieldLabel>
              {/* "new-password" keeps the browser from filling in your Tilde password. */}
              <Input
                id="secret"
                name="secret"
                type="password"
                autoComplete="new-password"
                required
              />
              <FieldDescription>{strings.connect.secretHint}</FieldDescription>
            </Field>
            <Server name="imap" label="IMAP" port={993} />
            <Server name="smtp" label="SMTP" port={465} />
          </>
        ) : (
          <>
            {type === 'mailgun' && (
              <Field>
                <FieldLabel htmlFor="region">{strings.connect.region}</FieldLabel>
                <NativeSelect id="region" name="region">
                  <NativeSelectOption value="us">{strings.connect.regions.us}</NativeSelectOption>
                  <NativeSelectOption value="eu">{strings.connect.regions.eu}</NativeSelectOption>
                </NativeSelect>
              </Field>
            )}
            {FIELDS[type].map(({ name, label, secret, optional, placeholder, hint }) => (
              <Field key={name}>
                <FieldLabel htmlFor={name}>{label}</FieldLabel>
                <Input
                  id={name}
                  name={name}
                  type={secret ? 'password' : 'text'}
                  autoComplete={secret ? 'new-password' : 'off'}
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={placeholder}
                  required={!optional}
                />
                {hint && <FieldDescription>{hint}</FieldDescription>}
              </Field>
            ))}
          </>
        )}
        {signIn && (
          <Field>
            <FieldLabel htmlFor="redirect">{strings.connect.redirectUri}</FieldLabel>
            <Input
              id="redirect"
              value={`${location.origin}/api/oauth/${type}/callback`}
              readOnly
              onFocus={(event) => event.target.select()}
            />
          </Field>
        )}
        {/* Postmark hands over only the mail that arrives. */}
        {type !== 'postmark' && (
          <Field>
            <FieldTitle id="start">{strings.connect.existingMail}</FieldTitle>
            <ToggleGroup
              type="single"
              size="sm"
              aria-labelledby="start"
              value={start}
              // Choosing the chosen one again would clear it.
              onValueChange={(value) => value && setStart(value as keyof typeof STARTS)}
            >
              <ToggleGroupItem value="fresh">{strings.connect.startFresh}</ToggleGroupItem>
              <ToggleGroupItem value="import">{strings.connect.importHistory}</ToggleGroupItem>
            </ToggleGroup>
            <FieldDescription>
              {start === 'import' ? (imports[type] ?? STARTS.import) : STARTS.fresh}
            </FieldDescription>
          </Field>
        )}
        <Problem error={connect.error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={connect.isPending}>
            {connect.isPending && <Spinner data-icon="inline-start" />}
            {signIn ? strings.connect.signIn : strings.connect.submit}
          </Button>
          <Button variant="ghost" asChild>
            <a href="#settings/integrations">{strings.common.cancel}</a>
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
