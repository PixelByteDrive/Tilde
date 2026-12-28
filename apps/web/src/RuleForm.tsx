import type { Trigger } from '@tilde/rules';
import { TriangleAlertIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Spinner } from '@/components/ui/spinner';
import { strings } from '@tilde/shared/strings';
import { ActionFields } from './ActionFields';
import { api, useChange } from './api';
import {
  type ActionDraft,
  type ConditionDraft,
  type Names,
  replies,
  type Rule,
} from './automation';
import { ConditionFields } from './ConditionFields';
import { EditorList, rowOf } from './EditorList';
import { Problem } from './Problem';
import { describeRule } from './sentence';

const words = strings.rules;
const LIST = 'settings/rules';

/** Writes a new rule, or changes one. */
export function RuleForm({ rule, names }: { rule?: Rule; names: Names }) {
  const [name, setName] = useState(rule?.name ?? '');
  const [trigger, setTrigger] = useState<Trigger>(rule?.trigger ?? 'message.inbound');
  const [conditions, setConditions] = useState(() =>
    (rule?.conditions ?? []).map((value) => rowOf<ConditionDraft>(value)),
  );
  const [actions, setActions] = useState(() =>
    (rule?.actions ?? [{ type: '' as const }]).map((value) => rowOf<ActionDraft>(value)),
  );
  const draft = {
    trigger,
    conditions: conditions.map((row) => row.value),
    actions: actions.map((row) => row.value),
  };
  const save = useChange(async () => {
    const body = { name, ...draft };
    if (rule) await api(`/rules/${rule.id}`, body, 'PATCH');
    else await api('/rules', body);
    toast.success(words.saved(name.trim()), {
      description: (rule?.enabled ?? true) ? words.isOn : words.isOff,
    });
    location.hash = LIST;
  });

  /** What was wrong may be fixed by a change, and moving an action makes its number wrong. */
  const changed = () => {
    if (save.isError) save.reset();
  };

  return (
    <form
      onChange={changed}
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <FieldGroup className="gap-7">
        <h2 className="text-[17px] font-semibold">{rule ? words.edit : words.add}</h2>
        <Field>
          <FieldLabel htmlFor="name">{strings.common.name}</FieldLabel>
          <Input
            id="name"
            value={name}
            maxLength={100}
            autoComplete="off"
            placeholder={words.namePlaceholder}
            required
            autoFocus={!rule}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="trigger">{words.trigger}</FieldLabel>
          <NativeSelect
            id="trigger"
            className="w-full"
            value={trigger}
            onChange={(event) => setTrigger(event.target.value as Trigger)}
          >
            {Object.entries(strings.automation.triggers).map(([key, text]) => (
              <NativeSelectOption key={key} value={key}>
                {text}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <FieldSet className="gap-2">
          <FieldLegend variant="label">{words.conditions}</FieldLegend>
          <FieldDescription>{words.conditionsHint}</FieldDescription>
          <EditorList
            rows={conditions}
            onChange={(rows) => {
              setConditions(rows);
              changed();
            }}
            blank={(): ConditionDraft => ({ field: '', op: 'is' })}
            add={strings.automation.addCondition}
            nameOf={strings.automation.nthCondition}
          >
            {(value, onChange, name) => (
              <ConditionFields value={value} onChange={onChange} name={name} names={names} />
            )}
          </EditorList>
        </FieldSet>
        <FieldSet className="gap-2">
          <FieldLegend variant="label">{words.actions}</FieldLegend>
          <FieldDescription>{strings.automation.actionsHint}</FieldDescription>
          <EditorList
            rows={actions}
            onChange={(rows) => {
              setActions(rows);
              changed();
            }}
            blank={(): ActionDraft => ({ type: '' })}
            add={strings.automation.addAction}
            nameOf={strings.automation.nthAction}
            ordered
          >
            {(value, onChange, name) => (
              <ActionFields value={value} onChange={onChange} name={name} names={names} macros />
            )}
          </EditorList>
        </FieldSet>
        {replies(draft.actions, names.macros) && (
          <Alert>
            <TriangleAlertIcon className="text-warning!" />
            <AlertTitle>{words.emailWarning}</AlertTitle>
            <AlertDescription>{words.emailWarningDetail}</AlertDescription>
          </Alert>
        )}
        <section className="grid gap-1 text-sm" aria-labelledby="in-words">
          <h3 id="in-words" className="font-medium">
            {strings.automation.inWords}
          </h3>
          <p className="text-muted-foreground wrap-anywhere">{describeRule(draft, names)}</p>
        </section>
        <Problem error={save.error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner data-icon="inline-start" />}
            {words.save}
          </Button>
          <Button variant="ghost" asChild>
            <a href={`#${LIST}`}>{strings.common.cancel}</a>
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
