import { useQuery } from '@tanstack/react-query';
import type { Card, Conversation, Page } from '@tilde/shared';
import { XIcon } from 'lucide-react';
import type { FormEvent, ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { ago, api, useChange } from './api';
import { PersonAvatar } from './PersonAvatar';
import { StageBadge } from './stage';

/** Reads a small form's fields and empties it. */
function fields(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
  event.currentTarget.reset();
  return values;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <Separator />
      <section className="grid gap-2">
        <h4 className="text-sm font-medium">{title}</h4>
        {children}
      </section>
    </>
  );
}

export function CustomerPanel({ ticket }: { ticket: Conversation }) {
  const { customer, id } = ticket;
  const history = useQuery({
    queryKey: ['history', customer.id],
    queryFn: () => api<Page<Card>>(`/conversations?customerId=${customer.id}&limit=20`),
  });
  const tag = useChange((action: { type: string; tag: string }) =>
    api(`/conversations/${id}/actions`, { actions: [action] }),
  );
  const field = useChange((customFields: Record<string, string>) =>
    api(`/customers/${customer.id}`, { customFields }, 'PATCH'),
  );
  const others = history.data?.items.filter((card) => card.id !== id) ?? [];
  const failure = tag.error ?? field.error;

  return (
    <aside className="hidden w-64 shrink-0 flex-col gap-4 overflow-y-auto border-l p-4 text-sm wrap-anywhere lg:flex">
      <div className="flex items-center gap-3">
        <PersonAvatar name={customer.name ?? customer.primaryEmail} />
        <div className="min-w-0">
          <h3 className="font-semibold">{customer.name ?? 'Customer'}</h3>
          <p className="text-xs text-muted-foreground">{customer.primaryEmail}</p>
        </div>
      </div>
      <Section title="Details">
        {Object.entries(customer.customFields).map(([name, value]) => (
          <dl key={name}>
            <dt className="text-xs text-muted-foreground">{name}</dt>
            <dd>{String(value)}</dd>
          </dl>
        ))}
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            const { name, value } = fields(event);
            field.mutate({ [name!]: value! });
          }}
        >
          <Input name="name" placeholder="Field" aria-label="Field name" required maxLength={50} />
          <Input name="value" placeholder="Value" aria-label="Field value" required />
          <Button type="submit" variant="outline" size="sm">
            Save
          </Button>
        </form>
      </Section>
      <Section title="Tags">
        <div className="flex flex-wrap gap-1">
          {ticket.tags.map((name) => (
            <Badge key={name} variant="secondary" asChild>
              <button
                aria-label={`Remove tag ${name}`}
                onClick={() => tag.mutate({ type: 'remove_tag', tag: name })}
              >
                {name}
                <XIcon />
              </button>
            </Badge>
          ))}
        </div>
        <form onSubmit={(event) => tag.mutate({ type: 'add_tag', tag: fields(event).tag! })}>
          <Input name="tag" placeholder="Add a tag" aria-label="Add a tag" required />
        </form>
        {failure && <p className="text-destructive">{failure.message}</p>}
      </Section>
      <Section title="Other tickets">
        {others.map((card) => (
          <a
            key={card.id}
            className="rounded-lg border bg-muted/40 p-2.5 hover:bg-accent"
            href={`#${card.id}`}
          >
            <span className="block">{card.subject}</span>
            <span className="text-xs text-muted-foreground">
              <StageBadge status={card.status} stage={card.stage} /> · {ago(card.activity)}
            </span>
          </a>
        ))}
        {history.isSuccess && others.length === 0 && <p className="text-muted-foreground">None.</p>}
      </Section>
    </aside>
  );
}
