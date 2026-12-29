import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { Held, Mailbox, MailFilter } from '@tilde/shared';
import { strings } from '@tilde/shared/strings';
import { PlusIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ago, api, useChange } from './api';
import { Ask } from './Ask';
import { FilterSender, useMailboxes } from './FilterSender';
import { Problem } from './Problem';
import { PageTitle } from './Settings';

const words = strings.filtering;
const PAGE = 50;

const useFilters = () =>
  useQuery({
    queryKey: ['filters'],
    queryFn: () => api<{ items: MailFilter[] }>('/filters'),
  });

/** One mailbox and which of the two lists it goes by. */
function Mode({ mailbox, filters }: { mailbox: Mailbox; filters: MailFilter[] }) {
  const [confirming, setConfirming] = useState(false);
  const change = (filterMode: Mailbox['filterMode']) =>
    api(`/mailboxes/${mailbox.id}`, { filterMode }, 'PATCH');
  const set = useChange(change, (error) =>
    toast.error(words.modeFailed, { description: error.message }),
  );
  const mode = set.isPending ? set.variables : mailbox.filterMode;
  const nobodyAllowed = !filters.some(
    (f) => f.list === 'allow' && (f.mailboxId === null || f.mailboxId === mailbox.id),
  );
  return (
    <Item
      className="rounded-xl px-4 py-3.5"
      role="listitem"
      variant="outline"
      aria-label={mailbox.address}
    >
      {/* Wide enough that on a phone the switch goes on a line of its own. */}
      <ItemContent className="min-w-56 gap-0">
        <ItemTitle className="truncate">{mailbox.address}</ItemTitle>
        <ItemDescription>{words.modeHint[mode]}</ItemDescription>
      </ItemContent>
      <ItemActions>
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          spacing={0}
          value={mode}
          aria-label={words.modeFor(mailbox.address)}
          onValueChange={(next) => {
            if (!next) return;
            // Nothing new would get in, which is worth a question first.
            if (next === 'allow' && nobodyAllowed) setConfirming(true);
            else set.mutate(next as Mailbox['filterMode']);
          }}
        >
          <ToggleGroupItem value="block">{words.modes.block}</ToggleGroupItem>
          <ToggleGroupItem value="allow">{words.modes.allow}</ToggleGroupItem>
        </ToggleGroup>
      </ItemActions>
      {confirming && (
        <Ask
          title={words.emptyTitle}
          description={words.emptyDescription(mailbox.address)}
          submit={words.emptyConfirm}
          destructive
          work={() => change('allow')}
          onClose={() => setConfirming(false)}
        />
      )}
    </Item>
  );
}

function List({
  list,
  filters,
  mailboxes,
}: {
  list: MailFilter['list'];
  filters: MailFilter[];
  mailboxes: Mailbox[];
}) {
  const [adding, setAdding] = useState(false);
  const remove = useChange(
    (id: number) => api(`/filters/${id}`, undefined, 'DELETE'),
    (error) => toast.error(words.removeFailed, { description: error.message }),
  );
  const entries = filters.filter((f) => f.list === list);
  const heading = `${list}-heading`;
  return (
    <section className="grid gap-2.5" aria-labelledby={heading}>
      <div className="flex items-center justify-between gap-4">
        <h3 id={heading} className="text-sm font-medium">
          {words.modes[list]}
        </h3>
        <Button
          variant="outline"
          size="sm"
          aria-label={words.addTo(words.modes[list])}
          onClick={() => setAdding(true)}
        >
          <PlusIcon data-icon="inline-start" />
          {words.add}
        </Button>
      </div>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{words.none[list]}</p>
      ) : (
        <ItemGroup className="gap-1.5">
          {entries.map((entry) => (
            <Item key={entry.id} role="listitem" variant="outline" size="sm">
              <ItemContent className="min-w-0 gap-0">
                <ItemTitle className="truncate">{entry.value}</ItemTitle>
                <ItemDescription>
                  {mailboxes.find((m) => m.id === entry.mailboxId)?.address ?? words.everyMailbox}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  quiet
                  aria-label={words.remove(entry.value)}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(entry.id)}
                >
                  <XIcon />
                </Button>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      )}
      {adding && <FilterSender list={list} onClose={() => setAdding(false)} />}
    </section>
  );
}

function HeldMail({ mailboxes }: { mailboxes: Mailbox[] }) {
  const held = useInfiniteQuery({
    queryKey: ['held'],
    queryFn: ({ pageParam }) =>
      api<{ items: Held[] }>(`/held?limit=${PAGE}${pageParam ? `&before=${pageParam}` : ''}`),
    initialPageParam: 0,
    getNextPageParam: ({ items }) => (items.length === PAGE ? items.at(-1)!.id : undefined),
  });
  const release = useChange(
    async (id: number) => {
      await api(`/held/${id}/release`, {});
      toast.success(words.released);
    },
    (error) => toast.error(words.releaseFailed, { description: error.message }),
  );
  const items = held.data?.pages.flatMap((page) => page.items);
  return (
    <section className="grid gap-2.5" aria-labelledby="held">
      <div className="grid gap-1">
        <h3 id="held" className="text-sm font-medium">
          {words.held}
        </h3>
        <p className="text-sm text-muted-foreground">{words.heldIntro}</p>
      </div>
      {!items && !held.error && <Skeleton className="h-16" />}
      <Problem error={held.error} />
      {items?.length === 0 && <p className="text-sm text-muted-foreground">{words.noneHeld}</p>}
      {!!items?.length && (
        <ItemGroup className="gap-1.5">
          {items.map((mail) => (
            <Item
              key={mail.id}
              role="listitem"
              variant="outline"
              size="sm"
              aria-label={mail.sender}
            >
              <ItemContent className="min-w-0 gap-0">
                <ItemTitle className="truncate">{mail.subject || words.noSubject}</ItemTitle>
                <ItemDescription className="truncate">{mail.sender}</ItemDescription>
                <ItemDescription className="line-clamp-none wrap-anywhere">
                  {words.why(
                    mail.matched,
                    mailboxes.find((m) => m.id === mail.mailboxId)?.address ?? '',
                    ago(mail.receivedAt),
                  )}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={words.releaseFrom(mail.sender)}
                  disabled={release.isPending}
                  onClick={() => release.mutate(mail.id)}
                >
                  {words.release}
                </Button>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      )}
      {held.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          disabled={held.isFetchingNextPage}
          onClick={() => void held.fetchNextPage()}
        >
          {words.more}
        </Button>
      )}
    </section>
  );
}

export function Filtering() {
  const mailboxes = useMailboxes();
  const filters = useFilters();
  const items = mailboxes.data?.items;
  const entries = filters.data?.items;
  return (
    <div className="grid gap-7">
      <PageTitle title={strings.settings.filtering}>{words.intro}</PageTitle>
      <Problem error={mailboxes.error ?? filters.error} />
      {!items || !entries ? (
        !mailboxes.error && !filters.error && <Skeleton className="h-16" />
      ) : (
        <>
          <section className="grid gap-2.5" aria-labelledby="modes">
            <h3 id="modes" className="text-sm font-medium">
              {words.mailboxes}
            </h3>
            {items.length === 0 && (
              <p className="text-sm text-muted-foreground">{strings.integrations.none}</p>
            )}
            <ItemGroup className="gap-2.5">
              {items.map((mailbox) => (
                <Mode key={mailbox.id} mailbox={mailbox} filters={entries} />
              ))}
            </ItemGroup>
          </section>
          <List list="block" filters={entries} mailboxes={items} />
          <List list="allow" filters={entries} mailboxes={items} />
          <HeldMail mailboxes={items} />
        </>
      )}
    </div>
  );
}
