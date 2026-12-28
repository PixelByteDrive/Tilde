import { useQuery } from '@tanstack/react-query';
import type { Agent, Card, Conversation, Page } from '@tilde/shared';
import { UserIcon, XIcon } from 'lucide-react';
import { useId, type FormEvent, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ContextMenuGroup, ContextMenuItem } from '@/components/ui/context-menu';
import { Empty, EmptyDescription, EmptyHeader } from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Item, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { strings } from '@tilde/shared/strings';
import { ago, api, useChange } from './api';
import { copy } from './lib/copy';
import { PersonAvatar } from './PersonAvatar';
import { Problem } from './Problem';
import { RightClick } from './RightClick';
import { StageBadge } from './stage';
import { TicketMenu } from './TicketMenu';

interface Props {
  ticket: Conversation;
  me: Agent;
}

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

/** Beside the ticket where there is room for it. */
export function CustomerPanel({ ticket, me }: Props) {
  return (
    <aside className="hidden w-64 shrink-0 overflow-y-auto border-l p-4 lg:block">
      <Customer ticket={ticket} me={me} />
    </aside>
  );
}

/** Opens the same panel where there is no room beside the ticket. */
export function CustomerSheet({ ticket, me }: Props) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          variant="outline"
          size="icon-sm"
          className="lg:hidden"
          aria-label={strings.customer.title}
        >
          <UserIcon />
        </Button>
      </SheetTrigger>
      <SheetContent
        aria-describedby={undefined}
        // Not the first text box, which would bring up the keyboard on a phone.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <SheetHeader>
          <SheetTitle>{strings.customer.title}</SheetTitle>
        </SheetHeader>
        <div className="overflow-y-auto px-4 pb-4">
          <Customer ticket={ticket} me={me} />
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Customer({ ticket, me }: Props) {
  // The panel can be on the page twice, so its fields cannot share fixed ids.
  const ids = useId();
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

  return (
    <div className="flex flex-col gap-3.5 text-sm wrap-anywhere">
      <RightClick
        menu={
          <ContextMenuGroup>
            <ContextMenuItem onSelect={() => void copy(customer.primaryEmail)}>
              {strings.copy.email}
            </ContextMenuItem>
            {customer.name && (
              <ContextMenuItem onSelect={() => void copy(customer.name!)}>
                {strings.copy.name}
              </ContextMenuItem>
            )}
          </ContextMenuGroup>
        }
      >
        <div className="flex items-center gap-3">
          <PersonAvatar name={customer.name ?? customer.primaryEmail} />
          <div className="min-w-0">
            <h3 className="font-semibold">{customer.name ?? strings.customer.title}</h3>
            <p className="text-xs text-muted-foreground">{customer.primaryEmail}</p>
          </div>
        </div>
      </RightClick>
      <Section title={strings.customer.details}>
        {Object.entries(customer.customFields).map(([name, value]) => (
          <dl key={name}>
            <dt className="text-xs text-muted-foreground">{name}</dt>
            <dd>{String(value)}</dd>
          </dl>
        ))}
        <form
          onSubmit={(event) => {
            const { name, value } = fields(event);
            field.mutate({ [name!]: value! });
          }}
        >
          <FieldGroup className="gap-2">
            <Field>
              <FieldLabel htmlFor={`${ids}-name`} className="sr-only">
                {strings.customer.fieldName}
              </FieldLabel>
              <Input
                id={`${ids}-name`}
                name="name"
                placeholder={strings.customer.fieldNamePlaceholder}
                required
                maxLength={50}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${ids}-value`} className="sr-only">
                {strings.customer.fieldValue}
              </FieldLabel>
              <Input
                id={`${ids}-value`}
                name="value"
                placeholder={strings.customer.fieldValuePlaceholder}
                required
              />
            </Field>
            <Button type="submit" variant="outline" size="sm" disabled={field.isPending}>
              {field.isPending && <Spinner data-icon="inline-start" />}
              {strings.common.save}
            </Button>
            <Problem error={field.error} />
          </FieldGroup>
        </form>
      </Section>
      <Section title={strings.customer.tags}>
        <div className="flex flex-wrap gap-1">
          {ticket.tags.map((name) => (
            <Badge key={name} variant="secondary" asChild>
              <button
                type="button"
                aria-label={strings.customer.removeTag(name)}
                onClick={() => tag.mutate({ type: 'remove_tag', tag: name })}
              >
                {name}
                <XIcon />
              </button>
            </Badge>
          ))}
        </div>
        <form onSubmit={(event) => tag.mutate({ type: 'add_tag', tag: fields(event).tag! })}>
          <Field>
            <FieldLabel htmlFor={`${ids}-tag`} className="sr-only">
              {strings.customer.addTag}
            </FieldLabel>
            <Input id={`${ids}-tag`} name="tag" placeholder={strings.customer.addTag} required />
          </Field>
        </form>
        <Problem error={tag.error} />
      </Section>
      <Section title={strings.customer.otherTickets}>
        {others.map((card) => (
          <TicketMenu key={card.id} card={card} me={me}>
            <Item variant="muted" size="xs" className="rounded-[10px] bg-card px-2.5 py-2" asChild>
              <a href={`#${card.id}`}>
                <ItemContent>
                  {/* Lighter than the heading above, so that the two are told apart. */}
                  <ItemTitle className="font-normal">{card.subject}</ItemTitle>
                  <ItemDescription className="flex items-center gap-1">
                    <StageBadge status={card.status} stage={card.stage} /> · {ago(card.activity)}
                  </ItemDescription>
                </ItemContent>
              </a>
            </Item>
          </TicketMenu>
        ))}
        {history.isPending && <Skeleton className="h-12" />}
        <Problem error={history.data ? null : history.error} />
        {history.isSuccess && others.length === 0 && (
          <Empty className="p-2">
            <EmptyHeader>
              <EmptyDescription>{strings.customer.noOtherTickets}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </Section>
    </div>
  );
}
