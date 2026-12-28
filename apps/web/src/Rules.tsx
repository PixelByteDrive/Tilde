import { useQueryClient } from '@tanstack/react-query';
import { ListChecksIcon, MailIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { ItemGroup } from '@/components/ui/item';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { strings } from '@tilde/shared/strings';
import { api, useChange } from './api';
import { Ask } from './Ask';
import { AddLink, AutomationRow } from './AutomationRow';
import { replies, type Rule, useNames, useRules } from './automation';
import { MoveButtons, moved } from './EditorList';
import { Problem } from './Problem';
import { RuleForm } from './RuleForm';
import { describeRule } from './sentence';
import { PageTitle } from './Settings';

const words = strings.rules;

function OnOff({ rule }: { rule: Rule }) {
  const set = useChange(
    (enabled: boolean) => api(`/rules/${rule.id}`, { enabled }, 'PATCH'),
    (error) => toast.error(words.changeFailed, { description: error.message }),
  );
  return (
    <Switch
      aria-label={words.turnedOn(rule.name)}
      // Off has to be as easy to see as on, also in the light theme.
      className="data-unchecked:bg-muted-foreground/70 dark:data-unchecked:bg-muted-foreground/50"
      // Shows the choice at once, until the list has caught up.
      checked={set.isPending ? set.variables : rule.enabled}
      onCheckedChange={(enabled) => set.mutate(enabled)}
    />
  );
}

/** `item` is what follows `#settings/rules/` in the address: nothing, “new” or a rule's number. */
export function Rules({ item }: { item?: string }) {
  const queries = useQueryClient();
  const rules = useRules();
  const { names, error } = useNames();
  const [deleting, setDeleting] = useState<Rule>();
  const [announced, setAnnounced] = useState('');
  const move = useChange(
    (ids: number[]) => api('/rules/order', { ids }, 'PUT'),
    (error) => toast.error(words.moveFailed, { description: error.message }),
  );
  const items = rules.data?.items;

  if (!items || !names) {
    return (rules.error ?? error) ? (
      <Problem error={rules.error ?? error} />
    ) : (
      <Skeleton className="h-16" />
    );
  }
  if (item) {
    const rule = items.find((r) => r.id === Number(item));
    if (rule || item === 'new') return <RuleForm key={item} rule={rule} names={names} />;
    return <Problem error={new Error(strings.errors.ruleNotFound(Number(item)))} />;
  }

  function shift(at: number, by: number) {
    // One move at a time, so that an older order cannot arrive last.
    if (move.isPending) return;
    const next = moved(items!, at, by);
    queries.setQueryData(['rules'], { items: next });
    setAnnounced(words.moved(items![at]!.name, at + by + 1, next.length));
    move.mutate(next.map((rule) => rule.id));
  }

  return (
    <div className="grid gap-7">
      <PageTitle
        title={strings.settings.rules}
        action={<AddLink href="#settings/rules/new">{words.add}</AddLink>}
      >
        {words.intro}
      </PageTitle>
      {items.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ListChecksIcon />
            </EmptyMedia>
            <EmptyTitle>{words.none}</EmptyTitle>
            <EmptyDescription>{words.noneHint}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ItemGroup className="gap-2.5">
          {items.map((rule, at) => (
            <AutomationRow
              key={rule.id}
              name={rule.name}
              href={`#settings/rules/${rule.id}`}
              sentence={describeRule(rule, names)}
              badge={
                replies(rule.actions, names.macros) && (
                  <Badge variant="warning">
                    <MailIcon />
                    {words.emails}
                  </Badge>
                )
              }
              before={
                items.length > 1 && (
                  <MoveButtons
                    name={rule.name}
                    at={at}
                    count={items.length}
                    onMove={(by) => shift(at, by)}
                  />
                )
              }
              after={<OnOff rule={rule} />}
              onDelete={() => setDeleting(rule)}
            />
          ))}
        </ItemGroup>
      )}
      <p role="status" className="sr-only">
        {announced}
      </p>
      {deleting && (
        <Ask
          title={words.deleteTitle(deleting.name)}
          description={words.deleteDescription}
          submit={words.deleteRule}
          destructive
          work={() => api(`/rules/${deleting.id}`, undefined, 'DELETE')}
          onClose={() => setDeleting(undefined)}
        />
      )}
    </div>
  );
}
