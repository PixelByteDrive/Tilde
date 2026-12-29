import { useQuery } from '@tanstack/react-query';
import type { Mailbox } from '@tilde/shared';
import { cn } from 'cn';
import { useState, type ComponentProps } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ContextMenuGroup, ContextMenuItem } from '@/components/ui/context-menu';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { strings } from '@tilde/shared/strings';
import { ago, api } from './api';
import { Ask } from './Ask';
import { copy } from './lib/copy';
import { Problem } from './Problem';
import { RightClick } from './RightClick';
import { iconOf, serviceOf, SERVICES } from './services';
import { PageTitle } from './Settings';

/** A mail service or connected mailbox: its logo, its name and a line about it. */
export function Service({
  type,
  name,
  detail,
  variant = 'outline',
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof Item>, 'variant'> & {
  type: string;
  name: string;
  detail: string;
  variant?: 'outline' | 'plain';
}) {
  const Icon = iconOf(type);
  return (
    <Item
      role={variant === 'outline' ? 'listitem' : undefined}
      variant={variant === 'outline' ? 'outline' : 'default'}
      className={cn(variant === 'plain' ? 'p-0' : 'rounded-xl px-4 py-3.5', className)}
      {...props}
    >
      <ItemMedia variant="icon" className="size-9 rounded-md bg-muted">
        <Icon className="size-4.5" />
      </ItemMedia>
      <ItemContent className="min-w-0 gap-0">
        <ItemTitle>{name}</ItemTitle>
        <ItemDescription>{detail}</ItemDescription>
      </ItemContent>
      {children && <ItemActions>{children}</ItemActions>}
    </Item>
  );
}

function about({ transportType, lastActivity }: Mailbox) {
  const service = serviceOf(transportType)?.name ?? transportType;
  return lastActivity
    ? strings.integrations.lastActivity(service, ago(lastActivity))
    : strings.integrations.noTickets(service);
}

/** The name people see on mail from a mailbox. */
function SenderName({ mailbox, onClose }: { mailbox: Mailbox; onClose: () => void }) {
  const [name, setName] = useState(mailbox.fromName ?? '');
  return (
    <Ask
      title={strings.integrations.senderTitle}
      description={strings.integrations.senderDescription(mailbox.address)}
      submit={strings.common.save}
      work={async () => {
        await api(`/mailboxes/${mailbox.id}`, { fromName: name }, 'PATCH');
        toast.success(strings.integrations.senderSaved);
      }}
      onClose={onClose}
    >
      <Field>
        <FieldLabel htmlFor="from-name">{strings.integrations.senderLabel}</FieldLabel>
        <Input
          id="from-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={strings.integrations.senderPlaceholder}
          maxLength={100}
          autoComplete="off"
        />
        <p className="truncate rounded-md bg-muted px-3 py-2 text-sm">
          {strings.integrations.senderPreview(name.trim(), mailbox.address)}
        </p>
        <FieldDescription>{strings.integrations.senderHint}</FieldDescription>
      </Field>
    </Ask>
  );
}

/** How a sign-in on another site ended, from the address it came back to. */
function Outcome({ outcome }: { outcome: string }) {
  const problems = strings.connect.problems as Record<string, string>;
  const problem = problems[outcome.replace(/^problem-/, '')];
  if (problem) return <Problem error={new Error(problem)} />;
  if (outcome !== 'connected') return null;
  return (
    <p role="status" className="text-sm">
      {strings.connect.signedIn}
    </p>
  );
}

export function Integrations({ outcome }: { outcome?: string }) {
  const [naming, setNaming] = useState<Mailbox>();
  const mailboxes = useQuery({
    queryKey: ['mailboxes'],
    queryFn: () => api<{ items: Mailbox[] }>('/mailboxes'),
  });
  const connected = mailboxes.data?.items;

  return (
    <div className="grid gap-7">
      <PageTitle title={strings.settings.integrations}>{strings.integrations.intro}</PageTitle>
      {outcome && <Outcome outcome={outcome} />}
      <section className="grid gap-2.5" aria-labelledby="connected">
        <h3 id="connected" className="text-sm font-medium">
          {strings.integrations.connected}
        </h3>
        {!connected && !mailboxes.error && <Skeleton className="h-16" />}
        {!connected && <Problem error={mailboxes.error} />}
        {connected?.length === 0 && (
          <p className="text-sm text-muted-foreground">{strings.integrations.none}</p>
        )}
        {!!connected?.length && (
          <ItemGroup className="gap-2.5">
            {connected.map((mailbox) => (
              <RightClick
                key={mailbox.id}
                menu={
                  <ContextMenuGroup>
                    <ContextMenuItem onSelect={() => setNaming(mailbox)}>
                      {strings.integrations.sender}
                    </ContextMenuItem>
                    {mailbox.transportType === 'postmark' && (
                      <ContextMenuItem asChild>
                        <a href={`#settings/integrations/${mailbox.id}`}>
                          {strings.integrations.webhook}
                        </a>
                      </ContextMenuItem>
                    )}
                    {mailbox.transportType === 'resend' && (
                      <ContextMenuItem asChild>
                        <a href={`#settings/integrations/${mailbox.id}`}>
                          {strings.integrations.dnsRecord}
                        </a>
                      </ContextMenuItem>
                    )}
                    <ContextMenuItem onSelect={() => void copy(mailbox.address)}>
                      {strings.copy.email}
                    </ContextMenuItem>
                  </ContextMenuGroup>
                }
              >
                <Service
                  type={mailbox.transportType}
                  name={mailbox.address}
                  detail={about(mailbox)}
                >
                  {mailbox.importing && (
                    <span className="text-sm text-muted-foreground">
                      {strings.integrations.importing}
                    </span>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={strings.integrations.senderFor(mailbox.address)}
                    onClick={() => setNaming(mailbox)}
                  >
                    {strings.integrations.sender}
                  </Button>
                  {mailbox.transportType === 'postmark' && (
                    <Button variant="outline" size="sm" asChild>
                      <a
                        href={`#settings/integrations/${mailbox.id}`}
                        aria-label={strings.integrations.webhookFor(mailbox.address)}
                      >
                        {strings.integrations.webhook}
                      </a>
                    </Button>
                  )}
                  {mailbox.transportType === 'resend' && (
                    <Button variant="outline" size="sm" asChild>
                      <a
                        href={`#settings/integrations/${mailbox.id}`}
                        aria-label={strings.integrations.dnsRecordFor(mailbox.address)}
                      >
                        {strings.integrations.dnsRecord}
                      </a>
                    </Button>
                  )}
                </Service>
              </RightClick>
            ))}
          </ItemGroup>
        )}
      </section>
      <section className="grid gap-2.5" aria-labelledby="add">
        <h3 id="add" className="text-sm font-medium">
          {strings.integrations.addMailbox}
        </h3>
        <ItemGroup className="gap-2.5">
          {SERVICES.map(({ type, name, detail }) => (
            <Service key={type} type={type} name={name} detail={detail}>
              <Button variant="outline" size="sm" asChild>
                <a
                  href={`#settings/integrations/${type}`}
                  aria-label={strings.integrations.connectService(name)}
                >
                  {strings.integrations.connect}
                </a>
              </Button>
            </Service>
          ))}
        </ItemGroup>
      </section>
      {naming && <SenderName mailbox={naming} onClose={() => setNaming(undefined)} />}
    </div>
  );
}
