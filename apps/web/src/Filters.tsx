import { useQuery } from '@tanstack/react-query';
import type { Agent, Mailbox } from '@tilde/shared';
import { ListFilterIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { strings } from '@tilde/shared/strings';
import { api } from './api';

export interface Filtering {
  status: string[];
  /** Empty for anyone. */
  assignee: string;
  /** Empty for any. */
  mailboxId: string;
  teamId: string;
  tags: string[];
}

export const NO_FILTERS: Filtering = {
  status: [],
  assignee: '',
  mailboxId: '',
  teamId: '',
  tags: [],
};

export const filtering = (f: Filtering) =>
  f.status.length + f.tags.length > 0 || !!(f.assignee || f.mailboxId || f.teamId);

/** As the query string the API takes. */
export function filterQuery({ status, assignee, mailboxId, teamId, tags }: Filtering) {
  const query = new URLSearchParams();
  for (const value of status) query.append('status', value);
  if (assignee) query.set('assignee', assignee);
  if (mailboxId) query.set('mailboxId', mailboxId);
  if (teamId) query.set('teamId', teamId);
  for (const tag of tags) query.append('tag', tag);
  return query.toString();
}

/** As a saved view keeps them. */
export const filtersOf = ({ status, assignee, mailboxId, teamId, tags }: Filtering) => ({
  status: status.length > 0 ? status : undefined,
  assignee: /^\d+$/.test(assignee) ? Number(assignee) : assignee || undefined,
  mailboxId: Number(mailboxId) || undefined,
  teamId: Number(teamId) || undefined,
  tags: tags.length > 0 ? tags : undefined,
});

/** What there is to filter by, fetched only while it is on screen. */
export function useFilterChoices(shown = true) {
  const agents = useQuery({
    queryKey: ['agents'],
    queryFn: () => api<{ items: Agent[] }>('/agents'),
  });
  const mailboxes = useQuery({
    queryKey: ['mailboxes'],
    queryFn: () => api<{ items: Mailbox[] }>('/mailboxes'),
    enabled: shown,
  });
  const teams = useQuery({
    queryKey: ['teams'],
    queryFn: () => api<{ items: { id: number; name: string }[] }>('/teams'),
    enabled: shown,
  });
  return {
    agents: agents.data?.items ?? [],
    mailboxes: mailboxes.data?.items.map(({ id, address }) => ({ id, name: address })) ?? [],
    teams: teams.data?.items ?? [],
  };
}

const STATUSES = (['open', 'snoozed', 'closed', 'spam', 'trash'] as const).map(
  (status) => [status, strings.status[status]] as const,
);

const toggle = (list: string[], value: string) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

/** Choosing keeps the menu open, so that several can be picked. */
const stay = (event: Event) => event.preventDefault();

/** Any of them, or just one. */
function OneOf({
  title,
  any,
  value,
  options,
  onChange,
}: {
  title: string;
  any: string;
  value: string;
  options: { id: number; name: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
        <DropdownMenuLabel>{title}</DropdownMenuLabel>
        <DropdownMenuRadioItem value="" onSelect={stay}>
          {any}
        </DropdownMenuRadioItem>
        {options.map(({ id, name }) => (
          <DropdownMenuRadioItem key={id} value={String(id)} onSelect={stay}>
            <span className="truncate">{name}</span>
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </>
  );
}

export function FilterMenu({
  value,
  onChange,
  onSave,
}: {
  value: Filtering;
  onChange: (next: Filtering) => void;
  onSave: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { agents, mailboxes, teams } = useFilterChoices(open);
  const tags = useQuery({
    queryKey: ['tags'],
    queryFn: () => api<{ items: { id: number; name: string }[] }>('/tags?limit=200'),
    enabled: open,
  });
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant={filtering(value) ? 'secondary' : 'ghost'}
          size="icon-sm"
          quiet
          aria-label={strings.filters.filter}
          title={strings.filters.filter}
        >
          <ListFilterIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-96 w-auto max-w-72 min-w-[200px] rounded-[10px] p-1.5"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>{strings.filters.status}</DropdownMenuLabel>
          {STATUSES.map(([status, label]) => (
            <DropdownMenuCheckboxItem
              key={status}
              checked={value.status.includes(status)}
              onCheckedChange={() => onChange({ ...value, status: toggle(value.status, status) })}
              onSelect={stay}
            >
              {label}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={value.assignee}
          onValueChange={(assignee) => onChange({ ...value, assignee })}
        >
          <DropdownMenuLabel>{strings.filters.assignedTo}</DropdownMenuLabel>
          {[
            ['', strings.filters.anyone],
            ['me', strings.filters.me],
            ['others', strings.filters.someoneElse],
            ['none', strings.filters.nobody],
            ...agents.map((a) => [String(a.id), a.name]),
          ].map(([id, name]) => (
            <DropdownMenuRadioItem key={id} value={id!} onSelect={stay}>
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {/* With one mailbox, or no teams, there is nothing to choose between. */}
        {mailboxes.length > 1 && (
          <OneOf
            title={strings.filters.mailbox}
            any={strings.filters.anyMailbox}
            value={value.mailboxId}
            options={mailboxes}
            onChange={(mailboxId) => onChange({ ...value, mailboxId })}
          />
        )}
        {teams.length > 0 && (
          <OneOf
            title={strings.filters.team}
            any={strings.filters.anyTeam}
            value={value.teamId}
            options={teams}
            onChange={(teamId) => onChange({ ...value, teamId })}
          />
        )}
        {!!tags.data?.items.length && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>{strings.filters.tags}</DropdownMenuLabel>
              {tags.data.items.map((tag) => (
                <DropdownMenuCheckboxItem
                  key={tag.id}
                  checked={value.tags.includes(tag.name)}
                  onCheckedChange={() => onChange({ ...value, tags: toggle(value.tags, tag.name) })}
                  onSelect={stay}
                >
                  {tag.name}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
        {filtering(value) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={onSave}>{strings.filters.save}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onChange(NO_FILTERS)}>
                {strings.filters.clear}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
