import { useQuery } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import { ListFilterIcon } from 'lucide-react';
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
import { api } from './api';

export interface Filtering {
  status: string[];
  /** Empty for anyone. */
  assignee: string;
  tags: string[];
}

export const NO_FILTERS: Filtering = { status: [], assignee: '', tags: [] };

export const filtering = (f: Filtering) => f.status.length + f.tags.length > 0 || !!f.assignee;

/** As the query string the API takes. */
export function filterQuery({ status, assignee, tags }: Filtering) {
  const query = new URLSearchParams();
  for (const value of status) query.append('status', value);
  if (assignee) query.set('assignee', assignee);
  for (const tag of tags) query.append('tag', tag);
  return query.toString();
}

const STATUSES = [
  ['open', 'Open'],
  ['snoozed', 'Snoozed'],
  ['closed', 'Resolved'],
  ['spam', 'Spam'],
] as const;

const toggle = (list: string[], value: string) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

/** Choosing keeps the menu open, so that several can be picked. */
const stay = (event: Event) => event.preventDefault();

export function FilterMenu({
  value,
  onChange,
}: {
  value: Filtering;
  onChange: (next: Filtering) => void;
}) {
  const agents = useQuery({
    queryKey: ['agents'],
    queryFn: () => api<{ items: Agent[] }>('/agents'),
  });
  const tags = useQuery({
    queryKey: ['tags'],
    queryFn: () => api<{ items: { id: number; name: string }[] }>('/tags?limit=200'),
  });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={filtering(value) ? 'secondary' : 'ghost'}
          size="icon-sm"
          quiet
          aria-label="Filter"
          title="Filter"
        >
          <ListFilterIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-96 min-w-[200px] rounded-[10px] p-1.5">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Status</DropdownMenuLabel>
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
          <DropdownMenuLabel>Assigned to</DropdownMenuLabel>
          {[
            ['', 'Anyone'],
            ['me', 'Me'],
            ['none', 'Nobody'],
            ...(agents.data?.items.map((a) => [String(a.id), a.name]) ?? []),
          ].map(([id, name]) => (
            <DropdownMenuRadioItem key={id} value={id!} onSelect={stay}>
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {!!tags.data?.items.length && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Tags</DropdownMenuLabel>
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
              <DropdownMenuItem onSelect={() => onChange(NO_FILTERS)}>
                Clear filters
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
