import { useQuery } from '@tanstack/react-query';
import type { Card, Conversation, Page } from '@tilde/shared';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Skeleton } from '@/components/ui/skeleton';
import { strings } from '@tilde/shared/strings';
import { ago, api } from './api';
import { Ask } from './Ask';
import { drafts } from './drafts';
import { Problem } from './Problem';
import { StageBadge } from './stage';

const words = strings.merge;

/** Takes the place of the old address, so that Back does not lead to it again. */
function replaceWith(from: number, into: number) {
  // What someone is still typing goes along. The saved drafts were moved by the server.
  drafts.follow(from, into);
  location.replace(`#${into}`);
}

/** Follows a merged ticket to the one that replaced it. Until then there is no ticket to show. */
export function useReplacement(ticket?: Conversation) {
  const into = ticket?.mergedIntoId;
  const from = ticket?.id;
  useEffect(() => {
    if (!into || !from) return;
    toast(words.replaced, { id: 'merged' });
    replaceWith(from, into);
  }, [from, into]);
  return into ? undefined : ticket;
}

/** Whether a ticket can take part. Spam and trash first have to be put back. */
export const canMerge = ({ status }: { status: string }) => status !== 'spam' && status !== 'trash';

function Choice({ card }: { card: Card }) {
  return (
    <FieldLabel htmlFor={`merge-${card.id}`}>
      <Field orientation="horizontal">
        <RadioGroupItem id={`merge-${card.id}`} value={String(card.id)} />
        <FieldContent className="min-w-0">
          <FieldTitle className="wrap-anywhere">{card.subject}</FieldTitle>
          <FieldDescription className="flex flex-wrap items-center gap-x-1.5 text-xs">
            <span className="truncate">{card.customerName ?? card.customerEmail}</span> ·{' '}
            <StageBadge status={card.status} stage={card.stage} /> · {ago(card.activity)}
          </FieldDescription>
        </FieldContent>
      </Field>
    </FieldLabel>
  );
}

/** Moves everything in a ticket into another one, which is the one that stays. */
export function MergeTicket({ id, onClose }: { id: number; onClose: () => void }) {
  const [search, setSearch] = useState('');
  const [into, setInto] = useState<Card>();
  const ticket = useQuery({
    queryKey: ['conversation', id],
    queryFn: () => api<Conversation>(`/conversations/${id}`),
  }).data;
  const query = search.trim();
  const path = query
    ? `/search?limit=20&q=${encodeURIComponent(query)}`
    : `/conversations?limit=20&customerId=${ticket?.customer.id}`;
  const found = useQuery({
    queryKey: ['merge', path],
    queryFn: () => api<Page<Card>>(path),
    enabled: !!ticket,
  });
  const cards = found.data?.items.filter((card) => card.id !== id && canMerge(card));
  const customer = ticket?.customer.name ?? ticket?.customer.primaryEmail ?? '';
  const heading = query ? words.results : words.sameCustomer(customer);

  return (
    <Ask
      title={words.title}
      description={words.description}
      submit={words.submit}
      destructive
      className="sm:max-w-lg"
      ready={!!into && !!ticket}
      work={async () => {
        const actions = [{ type: 'merge', targetId: into!.id }];
        await drafts.save();
        await api(`/conversations/${id}/actions`, { actions });
        toast.success(words.merged(into!.subject), { id: 'merged' });
        replaceWith(id, into!.id);
      }}
      onClose={onClose}
    >
      <Field>
        <FieldLabel htmlFor="merge-search">{words.search}</FieldLabel>
        <Input
          id="merge-search"
          type="search"
          autoComplete="off"
          placeholder={words.searchPlaceholder}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setInto(undefined);
          }}
          // Enter searches. It must not merge.
          onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
        />
      </Field>
      <section className="grid gap-2" aria-label={heading}>
        <h3 className="text-xs text-muted-foreground">{heading}</h3>
        {!cards && !found.error && <Skeleton className="h-14" />}
        <Problem error={cards ? null : found.error} />
        {cards?.length === 0 && (
          <p role="status" className="text-sm">
            {query ? words.noResults : words.noneFromCustomer}
          </p>
        )}
        {!!cards?.length && (
          <RadioGroup
            aria-label={heading}
            className="-m-1 max-h-60 overflow-y-auto p-1"
            value={into ? String(into.id) : ''}
            onValueChange={(chosen) => setInto(cards.find((card) => String(card.id) === chosen))}
          >
            {cards.map((card) => (
              <Choice key={card.id} card={card} />
            ))}
          </RadioGroup>
        )}
      </section>
      <div role="status" className="text-sm wrap-anywhere">
        {into && ticket && (
          <p>
            {words.outcome(ticket.subject, into.subject)}{' '}
            {into.status === 'closed' && words.staysResolved}{' '}
            <strong className="font-medium">{words.noUndo}</strong>
          </p>
        )}
      </div>
    </Ask>
  );
}
