import { useQuery } from '@tanstack/react-query';
import type { Card, Page } from '@tilde/shared';
import { Empty, EmptyDescription, EmptyHeader } from '@/components/ui/empty';
import { Item, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item';
import { Skeleton } from '@/components/ui/skeleton';
import type { ReactElement } from 'react';
import { ago, api } from './api';
import { Problem } from './Problem';
import { StageBadge } from './stage';

/** Someone's latest tickets, each one a link to it. */
export function TicketList({
  filter,
  except,
  empty,
  onOpen,
  wrap,
}: {
  /** As the query string the API takes. */
  filter: string;
  /** A ticket to leave out, being the one already open. */
  except?: number;
  empty: string;
  onOpen?: () => void;
  /** Puts something around a ticket's link, such as its menu. It has to give it a key. */
  wrap?: (card: Card, link: ReactElement) => ReactElement;
}) {
  const tickets = useQuery({
    queryKey: ['history', filter],
    queryFn: () => api<Page<Card>>(`/conversations?${filter}&limit=20`),
  });
  const cards = tickets.data?.items.filter((card) => card.id !== except) ?? [];
  return (
    <>
      {cards.map((card) => {
        const link = (
          <Item
            key={card.id}
            variant="muted"
            size="xs"
            className="rounded-[10px] bg-card px-2.5 py-2"
            asChild
          >
            <a href={`#${card.id}`} onClick={onOpen}>
              <ItemContent>
                {/* Lighter than the heading above, so that the two are told apart. */}
                <ItemTitle className="font-normal">{card.subject}</ItemTitle>
                <ItemDescription className="flex items-center gap-1">
                  <StageBadge status={card.status} stage={card.stage} /> · {ago(card.activity)}
                </ItemDescription>
              </ItemContent>
            </a>
          </Item>
        );
        return wrap ? wrap(card, link) : link;
      })}
      {tickets.isPending && <Skeleton className="h-12" />}
      <Problem error={tickets.data ? null : tickets.error} />
      {tickets.isSuccess && cards.length === 0 && (
        <Empty className="p-2">
          <EmptyHeader>
            <EmptyDescription>{empty}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </>
  );
}
