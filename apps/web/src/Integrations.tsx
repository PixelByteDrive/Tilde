import { useQuery } from '@tanstack/react-query';
import type { Mailbox } from '@tilde/shared';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';
import { Skeleton } from '@/components/ui/skeleton';
import { ago, api } from './api';
import { Problem } from './Problem';
import { iconOf, serviceOf, SERVICES } from './services';
import { PageTitle } from './Settings';

/** A mail service or connected mailbox: its logo, its name and a line about it. */
export function Service({
  type,
  name,
  detail,
  variant = 'outline',
  children,
}: {
  type: string;
  name: string;
  detail: string;
  variant?: 'outline' | 'plain';
  children?: ReactNode;
}) {
  const Icon = iconOf(type);
  return (
    <Item
      role={variant === 'outline' ? 'listitem' : undefined}
      variant={variant === 'outline' ? 'outline' : 'default'}
      className={variant === 'plain' ? 'p-0' : 'rounded-xl px-4 py-3.5'}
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
  return `${service} · ${lastActivity ? `last activity ${ago(lastActivity)} ago` : 'no tickets yet'}`;
}

export function Integrations() {
  const mailboxes = useQuery({
    queryKey: ['mailboxes'],
    queryFn: () => api<{ items: Mailbox[] }>('/mailboxes'),
  });
  const connected = mailboxes.data?.items;

  return (
    <div className="grid gap-7">
      <PageTitle title="Integrations">
        Connect the addresses your customers write to. Only admins can change these.
      </PageTitle>
      <section className="grid gap-2.5" aria-labelledby="connected">
        <h3 id="connected" className="text-sm font-medium">
          Connected
        </h3>
        {!connected && !mailboxes.error && <Skeleton className="h-16" />}
        {!connected && <Problem error={mailboxes.error} />}
        {connected?.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No mailbox yet. Add one below to start receiving tickets.
          </p>
        )}
        {!!connected?.length && (
          <ItemGroup className="gap-2.5">
            {connected.map((mailbox) => (
              <Service
                key={mailbox.id}
                type={mailbox.transportType}
                name={mailbox.address}
                detail={about(mailbox)}
              >
                {mailbox.importing && (
                  <span className="text-sm text-muted-foreground">Importing history</span>
                )}
                {mailbox.transportType === 'resend' && (
                  <Button variant="outline" size="sm" asChild>
                    <a
                      href={`#settings/integrations/${mailbox.id}`}
                      aria-label={`DNS record for ${mailbox.address}`}
                    >
                      DNS record
                    </a>
                  </Button>
                )}
              </Service>
            ))}
          </ItemGroup>
        )}
      </section>
      <section className="grid gap-2.5" aria-labelledby="add">
        <h3 id="add" className="text-sm font-medium">
          Add a mailbox
        </h3>
        <ItemGroup className="gap-2.5">
          {SERVICES.map(({ type, name, detail, later }) => (
            <Service key={type} type={type} name={name} detail={detail}>
              {later ? (
                <span className="text-sm text-muted-foreground">Coming later</span>
              ) : (
                <Button variant="outline" size="sm" asChild>
                  <a href={`#settings/integrations/${type}`} aria-label={`Connect ${name}`}>
                    Connect
                  </a>
                </Button>
              )}
            </Service>
          ))}
        </ItemGroup>
      </section>
    </div>
  );
}
