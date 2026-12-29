import { useQuery } from '@tanstack/react-query';
import type { Agent, Customer } from '@tilde/shared';
import { strings } from '@tilde/shared/strings';
import type { ReactNode } from 'react';
import { DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from './api';
import { PersonAvatar } from './PersonAvatar';
import { Problem } from './Problem';
import { TicketList } from './TicketList';

export interface Person {
  /** A customer is whoever mail goes to and comes from; an agent is someone on the team. */
  kind: 'customer' | 'agent';
  id: number;
}

interface Where {
  /**
   * Given when shown in a dialog, and called when a ticket is picked so that it gets out of the
   * way. Without it, the profile is a page.
   */
  onLeave?: () => void;
}

/** A profile, laid out for wherever it is shown. */
function Details({
  name,
  kind,
  details,
  ticketsTitle,
  onLeave,
  children,
}: {
  name: string;
  kind: string;
  details: [string, string][];
  ticketsTitle: string;
  children: ReactNode;
} & Where) {
  const who = (title: ReactNode) => (
    <>
      <PersonAvatar name={name} />
      <div className="min-w-0">
        {title}
        <p className="text-xs text-muted-foreground">{kind}</p>
      </div>
    </>
  );
  const rest = (
    <>
      <dl className="grid gap-2">
        {details.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <section className="grid gap-2">
        <h3 className="font-medium">{ticketsTitle}</h3>
        {children}
      </section>
    </>
  );
  if (onLeave) {
    return (
      <>
        {/* Clear of the two buttons in the corner. */}
        <DialogHeader className="flex-row items-center gap-3 pr-16">
          {who(<DialogTitle className="leading-[1.45]">{name}</DialogTitle>)}
        </DialogHeader>
        <Separator />
        {rest}
      </>
    );
  }
  return (
    <section className="min-w-0 flex-1 overflow-y-auto wrap-anywhere" aria-label={name}>
      <header className="flex items-center gap-3 px-4 py-3">
        {who(<h2 className="text-lg leading-[1.45] font-semibold">{name}</h2>)}
      </header>
      <Separator />
      <div className="grid max-w-xl gap-4 p-4 text-sm">{rest}</div>
    </section>
  );
}

/** While they are being fetched, or when they cannot be. */
function Missing({ error, onLeave }: { error: Error | null } & Where) {
  const title = error ? strings.profile.cannotOpen : strings.common.loading;
  const body = error ? <Problem error={error} /> : <Skeleton className="h-24" />;
  if (onLeave) {
    return (
      <>
        <DialogHeader className="pr-16">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {body}
      </>
    );
  }
  return (
    <div className="grid flex-1 content-start gap-4 p-4">
      <h2 className="font-semibold">{title}</h2>
      {body}
    </div>
  );
}

function CustomerProfile({ id, onLeave }: { id: number } & Where) {
  const customer = useQuery({
    queryKey: ['customer', id],
    queryFn: () => api<Customer>(`/customers/${id}`),
  });
  if (!customer.data) return <Missing error={customer.error} onLeave={onLeave} />;
  const { name, primaryEmail, customFields } = customer.data;
  return (
    <Details
      onLeave={onLeave}
      name={name ?? primaryEmail}
      kind={strings.customer.title}
      details={[
        [strings.common.email, primaryEmail],
        ...Object.entries(customFields).map(([field, value]): [string, string] => [
          field,
          String(value),
        ]),
      ]}
      ticketsTitle={strings.profile.tickets}
    >
      <TicketList filter={`customerId=${id}`} empty={strings.profile.noTickets} onOpen={onLeave} />
    </Details>
  );
}

function AgentProfile({ id, onLeave }: { id: number } & Where) {
  const agents = useQuery({
    queryKey: ['agents'],
    queryFn: () => api<{ items: Agent[] }>('/agents'),
  });
  const agent = agents.data?.items.find((a) => a.id === id);
  if (!agent) {
    const gone = agents.data ? new Error(strings.errors.agentNotFound(id)) : agents.error;
    return <Missing error={gone} onLeave={onLeave} />;
  }
  return (
    <Details
      onLeave={onLeave}
      name={agent.name}
      kind={strings.profile.teamMember}
      details={[
        [strings.common.email, agent.email],
        [
          strings.accounts.role,
          agent.role.builtIn ? strings.roles[agent.role.builtIn] : agent.role.name,
        ],
        [
          strings.profile.access,
          !agent.hasAccess
            ? strings.accounts.noAccess
            : agent.invited
              ? strings.accounts.invited
              : strings.profile.active,
        ],
      ]}
      ticketsTitle={strings.profile.assigned}
    >
      <TicketList filter={`assignee=${id}`} empty={strings.profile.noTickets} onOpen={onLeave} />
    </Details>
  );
}

/** A page, or the inside of a dialog. */
export function Profile({ kind, id, onLeave }: Person & Where) {
  const Kind = kind === 'agent' ? AgentProfile : CustomerProfile;
  return <Kind id={id} onLeave={onLeave} />;
}
