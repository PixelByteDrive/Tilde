import { ZapIcon } from 'lucide-react';
import { useState } from 'react';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { ItemGroup } from '@/components/ui/item';
import { Skeleton } from '@/components/ui/skeleton';
import { strings } from '@tilde/shared/strings';
import { api } from './api';
import { Ask } from './Ask';
import { AddLink, AutomationRow } from './AutomationRow';
import { type Macro, useNames, useRules } from './automation';
import { MacroForm } from './MacroForm';
import { Problem } from './Problem';
import { describeActions } from './sentence';
import { PageTitle } from './Settings';

const words = strings.macros;

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** `item` is what follows `#settings/macros/` in the address: nothing, “new” or a number. */
export function Macros({ item, admin }: { item?: string; admin: boolean }) {
  const rules = useRules(admin);
  const { names, error } = useNames();
  const [deleting, setDeleting] = useState<Macro>();

  if ((admin && !rules.data) || !names) {
    return ((admin ? rules.error : null) ?? error) ? (
      <Problem error={(admin ? rules.error : null) ?? error} />
    ) : (
      <Skeleton className="h-16" />
    );
  }
  if (item) {
    const macro = names.macros.find((m) => m.id === Number(item));
    const usedBy = (rules.data?.items ?? [])
      .filter((rule) =>
        rule.actions.some((a) => a.type === 'apply_macro' && a.macroId === macro?.id),
      )
      .map((rule) => rule.name);
    if (macro || item === 'new') {
      return <MacroForm key={item} macro={macro} names={names} usedBy={usedBy} />;
    }
    return <Problem error={new Error(strings.errors.macroNotFound(Number(item)))} />;
  }

  return (
    <div className="grid gap-7">
      <PageTitle
        title={strings.settings.macros}
        action={<AddLink href="#settings/macros/new">{words.add}</AddLink>}
      >
        {words.intro}
      </PageTitle>
      {names.macros.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ZapIcon />
            </EmptyMedia>
            <EmptyTitle>{words.none}</EmptyTitle>
            <EmptyDescription>{words.noneHint}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ItemGroup className="gap-2.5">
          {names.macros.map((macro) => (
            <AutomationRow
              key={macro.id}
              name={macro.name}
              href={`#settings/macros/${macro.id}`}
              sentence={`${capitalized(describeActions(macro.actions, names))}.`}
              onDelete={() => setDeleting(macro)}
            />
          ))}
        </ItemGroup>
      )}
      {deleting && (
        <Ask
          title={words.deleteTitle(deleting.name)}
          description={words.deleteDescription}
          submit={words.deleteMacro}
          destructive
          // Refused, with the names of the rules, while a rule still runs it.
          work={() => api(`/macros/${deleting.id}`, undefined, 'DELETE')}
          onClose={() => setDeleting(undefined)}
        />
      )}
    </div>
  );
}
