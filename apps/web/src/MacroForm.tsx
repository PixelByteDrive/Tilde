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
import { Spinner } from '@/components/ui/spinner';
import { strings } from '@tilde/shared/strings';
import { ActionFields } from './ActionFields';
import { api, useChange } from './api';
import { type ActionDraft, type Macro, type Names, replies } from './automation';
import { EditorList, rowOf } from './EditorList';
import { Problem } from './Problem';

const words = strings.macros;
const LIST = 'settings/macros';

/** Writes a new macro, or changes one. `usedBy` names the rules that run it. */
export function MacroForm({
  macro,
  names,
  usedBy,
}: {
  macro?: Macro;
  names: Names;
  usedBy: string[];
}) {
  const [name, setName] = useState(macro?.name ?? '');
  const [actions, setActions] = useState(() =>
    (macro?.actions ?? [{ type: '' as const }]).map((value) => rowOf<ActionDraft>(value)),
  );
  const list = actions.map((row) => row.value);
  const sends = replies(list, []);
  const save = useChange(async () => {
    const body = { name, actions: list };
    if (macro) await api(`/macros/${macro.id}`, body, 'PATCH');
    else await api('/macros', body);
    toast.success(strings.rules.saved(name.trim()));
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
        <h2 className="text-[17px] font-semibold">{macro ? words.edit : words.add}</h2>
        {usedBy.length > 0 && (
          <Alert>
            <TriangleAlertIcon className="text-warning!" />
            <AlertTitle>{words.usedBy(usedBy)}</AlertTitle>
            <AlertDescription>
              {words.usedByDetail} {sends && words.usedByReplies}
            </AlertDescription>
          </Alert>
        )}
        <Field>
          <FieldLabel htmlFor="name">{strings.common.name}</FieldLabel>
          <Input
            id="name"
            value={name}
            maxLength={100}
            autoComplete="off"
            placeholder={words.namePlaceholder}
            required
            autoFocus={!macro}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <FieldSet className="gap-2">
          <FieldLegend variant="label">{strings.automation.actionsTitle}</FieldLegend>
          <FieldDescription>
            {strings.automation.actionsHint} {sends && words.replyHint}
          </FieldDescription>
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
              <ActionFields value={value} onChange={onChange} name={name} names={names} />
            )}
          </EditorList>
        </FieldSet>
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
