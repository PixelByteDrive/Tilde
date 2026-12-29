import type { View } from '@tilde/shared';
import { EllipsisIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { strings } from '@tilde/shared/strings';
import { useCan } from './access';
import { api } from './api';
import { Ask } from './Ask';
import { type Filtering, filtersOf, useFilterChoices } from './Filters';

const words = strings.savedViews;

/** The filters in words, so that it is clear what a view will list. */
function useDescription({ status, assignee, mailboxId, teamId, tags }: Filtering) {
  const { agents, mailboxes, teams } = useFilterChoices();
  const { filter } = words;
  const nameOf = (list: { id: number; name: string }[], id: string) =>
    list.find((item) => String(item.id) === id)?.name ?? id;
  const people: Record<string, string> = {
    none: filter.unclaimed,
    me: filter.assignee(strings.filters.me.toLowerCase()),
    others: filter.assignee(strings.filters.someoneElse.toLowerCase()),
  };
  return [
    status.map((s) => strings.status[s as keyof typeof strings.status]).join(' / '),
    assignee && (people[assignee] ?? filter.assignee(nameOf(agents, assignee))),
    mailboxId && filter.mailbox(nameOf(mailboxes, mailboxId)),
    teamId && filter.team(nameOf(teams, teamId)),
    ...tags.map(filter.tag),
  ]
    .filter(Boolean)
    .join(', ');
}

function NameField({ value }: { value?: string }) {
  return (
    <Field>
      <FieldLabel htmlFor="view-name">{strings.common.name}</FieldLabel>
      <Input
        id="view-name"
        name="name"
        defaultValue={value}
        placeholder={words.namePlaceholder}
        maxLength={100}
        autoComplete="off"
        required
      />
    </Field>
  );
}

/** Keeps the current filters under a name. Sharing needs `views.share`. */
export function SaveView({
  filters,
  onSaved,
  onClose,
}: {
  filters: Filtering;
  onSaved: (id: number) => void;
  onClose: () => void;
}) {
  const can = useCan();
  return (
    <Ask
      title={words.saveTitle}
      description={words.saveDescription(useDescription(filters))}
      submit={words.save}
      work={async ({ name, shared }) => {
        const body = { name, filters: filtersOf(filters), shared: shared === 'on' };
        const view = await api<{ id: number; name: string }>('/views', body);
        toast.success(words.saved(view.name));
        onSaved(view.id);
      }}
      onClose={onClose}
    >
      <NameField />
      {can('views.share') && (
        <Field orientation="horizontal">
          <Checkbox id="view-shared" name="shared" aria-describedby="view-shared-hint" />
          <FieldContent>
            <FieldLabel htmlFor="view-shared">{words.share}</FieldLabel>
            <FieldDescription id="view-shared-hint">{words.shareHint}</FieldDescription>
          </FieldContent>
        </Field>
      )}
    </Ask>
  );
}

/** Renames or deletes a saved view. Nothing for one that is not yours to change. */
export function ViewMenu({ view }: { view: View }) {
  const can = useCan();
  const [asking, setAsking] = useState<'rename' | 'delete'>();
  const close = () => setAsking(undefined);
  if (view.id === null || (view.shared && !can('views.share'))) return null;
  const path = `/views/${view.id}`;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            quiet
            className="absolute top-1 right-7"
            aria-label={words.change(view.name)}
          >
            <EllipsisIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-36">
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => setAsking('rename')}>{words.rename}</DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => setAsking('delete')}>
              {words.delete}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {asking === 'rename' && (
        <Ask
          title={words.renameTitle}
          description={view.shared ? words.renameShared : words.renameDescription}
          submit={strings.common.save}
          work={({ name }) => api(path, { name }, 'PATCH')}
          onClose={close}
        >
          <NameField value={view.name} />
        </Ask>
      )}
      {asking === 'delete' && (
        <Ask
          title={words.deleteTitle(view.name)}
          description={view.shared ? words.deleteShared : words.deleteDescription}
          submit={words.deleteView}
          destructive
          work={() => api(path, undefined, 'DELETE')}
          onClose={close}
        />
      )}
    </>
  );
}
