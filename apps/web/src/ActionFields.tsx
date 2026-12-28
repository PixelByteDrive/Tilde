import { useState } from 'react';
import { FieldDescription } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { strings } from '@tilde/shared/strings';
import type { ActionDraft, Named, Names } from './automation';
import { Pick } from './Pick';
import { duration } from './sentence';

const words = strings.automation;
type Kind = Exclude<ActionDraft['type'], ''>;
/** Typed, so that an action the engine gains cannot be forgotten here. */
const KINDS: Record<Kind, string> = words.actions;

const optionsOf = (list: Named[]) => list.map(({ id, name }): [number, string] => [id, name]);

interface Props {
  value: ActionDraft;
  onChange: (next: ActionDraft) => void;
  /** “Action 2”, which starts the label of each box. */
  name: string;
  names: Names;
}

/** How long to snooze: a number and a unit, kept as minutes. */
function Snooze({ value: action, onChange, name }: Props) {
  const minutes = Number(action.minutes) || 0;
  const [unit, setUnit] = useState(minutes ? duration(minutes).unit : 'days');
  const size = { minutes: 1, hours: 60, days: 1440 }[unit]!;
  const set = (amount: number, size: number) =>
    onChange({ type: 'snooze', minutes: amount ? amount * size : undefined });
  return (
    <div className="flex gap-2">
      <Input
        className="w-24"
        type="number"
        min={1}
        max={525_600 / size}
        required
        aria-label={words.part(name, words.amount)}
        value={minutes ? minutes / size : ''}
        onChange={(event) => set(event.target.valueAsNumber, size)}
      />
      <Pick
        className="w-32"
        label={words.part(name, words.unit)}
        value={unit}
        options={Object.entries(words.units).map(([key, [title]]) => [key, title])}
        onChange={(next) => {
          if (!next) return;
          setUnit(next);
          set(minutes / size, { minutes: 1, hours: 60, days: 1440 }[next]!);
        }}
      />
    </div>
  );
}

function SetField({ value: action, onChange, name }: Props) {
  const field = String(action.field ?? '');
  const custom = field.startsWith('customer.');
  const change = (next: object) => onChange({ ...action, ...next });
  return (
    <div className="flex flex-wrap gap-2">
      <Pick
        className="w-full sm:w-44"
        label={words.part(name, words.field)}
        value={custom ? 'customer.' : field}
        options={[
          ['subject', words.fields.subject[0]!],
          ['language', words.fields.language[0]!],
          ['customer.', words.aCustomerField],
        ]}
        onChange={(next) => change({ field: next })}
      />
      {custom && (
        <Input
          className="w-full sm:w-44"
          aria-label={words.part(name, words.customerFieldName)}
          placeholder={strings.customer.fieldName}
          pattern="[a-z][a-z0-9_]*"
          title={words.customerFieldHint}
          maxLength={50}
          autoCapitalize="none"
          autoComplete="off"
          required
          value={field.slice('customer.'.length)}
          onChange={(event) => change({ field: `customer.${event.target.value}` })}
        />
      )}
      <Input
        className="w-full min-w-40 sm:w-auto sm:flex-1"
        aria-label={words.part(name, words.value)}
        placeholder={strings.customer.fieldValuePlaceholder}
        maxLength={1000}
        autoComplete="off"
        required
        value={String(action.value ?? '')}
        onChange={(event) => change({ value: event.target.value })}
      />
    </div>
  );
}

/** One person or nobody, and one team or none. With no teams, only the first. */
function Assign({ value: action, onChange, name, names }: Props) {
  const { assigneeId, teamId } = action;
  const teams = names.teams.length > 0 || teamId !== undefined;
  const shown = (value: unknown) =>
    value === undefined ? '' : value === null ? 'none' : Number(value);
  const read = (value: string) =>
    value === '' ? undefined : value === 'none' ? null : Number(value);
  return (
    <div className="flex flex-wrap gap-2">
      <Pick
        label={words.part(name, words.person)}
        value={shown(assigneeId)}
        empty={teams ? words.keepPeople : words.choose}
        optional={teamId !== undefined}
        options={[['none', words.nobodyOption], ...people(names, assigneeId)]}
        onChange={(next) => onChange({ ...action, assigneeId: read(next) })}
      />
      {teams && (
        <Pick
          label={words.part(name, words.team)}
          value={shown(teamId)}
          empty={words.keepTeam}
          optional
          options={[['none', words.noTeam], ...optionsOf(names.teams)]}
          onChange={(next) => onChange({ ...action, teamId: read(next) })}
        />
      )}
    </div>
  );
}

/** Someone without access cannot be chosen, but stays when a rule already names them. */
const people = (names: Names, current: unknown) =>
  optionsOf(names.agents.filter((a) => a.hasAccess || a.id === current));

function Details(props: Props) {
  const { value: action, onChange, name, names } = props;
  const change = (next: object) => onChange({ ...action, ...next });
  const number = (value: string) => (value ? Number(value) : undefined);
  switch (action.type) {
    case 'reply':
    case 'add_note':
      return (
        <Textarea
          className="min-h-20"
          aria-label={words.part(name, words.text)}
          placeholder={action.type === 'reply' ? words.replyPlaceholder : undefined}
          maxLength={100_000}
          required
          value={String(action.text ?? '')}
          onChange={(event) => change({ text: event.target.value })}
        />
      );
    case 'set_status':
      return (
        <Pick
          label={words.part(name, words.status)}
          value={String(action.status ?? '')}
          options={(['open', 'closed', 'spam', 'trash'] as const).map((status) => [
            status,
            strings.status[status],
          ])}
          onChange={(status) => change({ status })}
        />
      );
    case 'assign':
      return <Assign {...props} />;
    case 'add_assignee':
    case 'remove_assignee':
      return (
        <Pick
          label={words.part(name, words.person)}
          value={Number(action.agentId) || ''}
          options={people(names, action.agentId)}
          onChange={(next) => change({ agentId: number(next) })}
        />
      );
    case 'add_tag':
    case 'remove_tag':
      return (
        <Input
          className="sm:w-56"
          aria-label={words.part(name, words.tag)}
          placeholder={strings.customer.addTag}
          maxLength={100}
          autoComplete="off"
          required
          value={String(action.tag ?? '')}
          onChange={(event) => change({ tag: event.target.value })}
        />
      );
    case 'snooze':
      return <Snooze {...props} />;
    case 'set_field':
      return <SetField {...props} />;
    case 'merge':
      return (
        <>
          <Input
            className="sm:w-56"
            type="number"
            min={1}
            aria-label={words.part(name, words.ticketNumber)}
            placeholder={words.ticketNumberPlaceholder}
            required
            value={Number(action.targetId) || ''}
            onChange={(event) => change({ targetId: number(event.target.value) })}
          />
          <FieldDescription>{words.ticketNumberHint}</FieldDescription>
        </>
      );
    case 'apply_macro':
      return (
        <Pick
          label={words.part(name, words.macro)}
          value={Number(action.macroId) || ''}
          options={optionsOf(names.macros)}
          onChange={(next) => change({ macroId: number(next) })}
        />
      );
    default:
      return null;
  }
}

/** One action, for a rule or a macro. Only a rule can run a macro. */
export function ActionFields({ macros, ...props }: Props & { macros?: boolean }) {
  const { value: action, onChange, name, names } = props;
  const kinds = (Object.keys(KINDS) as Kind[]).filter(
    (kind) => kind !== 'apply_macro' || kind === action.type || (macros && names.macros.length > 0),
  );
  return (
    <>
      <Pick
        label={words.part(name, words.whatToDo)}
        value={action.type}
        options={kinds.map((kind) => [kind, KINDS[kind]])}
        onChange={(type) => onChange({ type: type as Kind | '' })}
      />
      <Details {...props} />
    </>
  );
}
