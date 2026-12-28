import { Input } from '@/components/ui/input';
import { strings } from '@tilde/shared/strings';
import type { ConditionDraft, Names } from './automation';
import { Pick } from './Pick';
import { comparisonsFor } from './sentence';

const words = strings.automation;
type Field = Exclude<ConditionDraft['field'], ''>;
type Comparison = ConditionDraft['op'];

const TEXT: Comparison[] = ['contains', 'not_contains', 'is', 'is_not'];
/** The comparisons that make sense for each. The engine takes any. */
const COMPARISONS: Record<Field, Comparison[]> = {
  subject: [...TEXT, 'is_empty'],
  body: [...TEXT, 'is_empty'],
  from: TEXT,
  status: ['is', 'is_not'],
  assigneeId: ['is', 'is_not', 'is_empty'],
  teamId: ['is', 'is_not', 'is_empty'],
  mailboxId: ['is', 'is_not'],
  channel: ['is', 'is_not'],
  language: ['is', 'is_not', 'is_empty'],
  tags: ['contains', 'not_contains', 'is_empty'],
};

/** What to look at, how to compare it, and with what. */
export function ConditionFields({
  value: condition,
  onChange,
  name,
  names,
}: {
  value: ConditionDraft;
  onChange: (next: ConditionDraft) => void;
  name: string;
  names: Names;
}) {
  const { field, op, value = '' } = condition;
  // Email is the only channel so far, and there may be no teams. Both can still come from the API.
  const hidden = (key: Field) =>
    key !== field && (key === 'channel' || (key === 'teamId' && names.teams.length === 0));
  const fields = (Object.keys(words.fields) as Field[]).filter((key) => !hidden(key));
  const known = field ? COMPARISONS[field] : [];
  const comparisons = known.includes(op) || !field ? known : [op, ...known];
  const set = (next: string | number) => onChange({ field, op, value: next });

  const choices: Partial<Record<Field, [string | number, string][]>> = {
    status: Object.entries(strings.status),
    assigneeId: names.agents
      .filter((a) => a.hasAccess || a.id === value)
      .map(({ id, name }) => [id, name]),
    teamId: names.teams.map(({ id, name }) => [id, name]),
    mailboxId: names.mailboxes.map(({ id, name }) => [id, name]),
  };
  const options = field && choices[field];

  return (
    <div className="flex flex-wrap gap-2">
      <Pick
        className="w-full sm:w-44"
        label={words.part(name, words.field)}
        value={field}
        options={fields.map((key) => [key, words.fields[key][0]!])}
        onChange={(next) => {
          const chosen = next as ConditionDraft['field'];
          onChange({ field: chosen, op: chosen ? COMPARISONS[chosen][0]! : 'is' });
        }}
      />
      {field && (
        <Pick
          className="w-full sm:w-44"
          label={words.part(name, words.comparison)}
          value={op}
          options={comparisons.map((key) => [key, comparisonsFor(field)[key]])}
          onChange={(next) =>
            onChange(
              next === 'is_empty'
                ? { field, op: next }
                : { field, op: (next || comparisons[0]) as Comparison, value },
            )
          }
        />
      )}
      {field &&
        op !== 'is_empty' &&
        (options ? (
          <Pick
            className="w-full sm:w-56"
            label={words.part(name, words.value)}
            value={value}
            options={options}
            onChange={(next) => set(field === 'status' || !next ? next : Number(next))}
          />
        ) : (
          <Input
            className="w-full min-w-40 sm:w-auto sm:flex-1"
            aria-label={words.part(name, words.value)}
            value={value}
            maxLength={1000}
            autoComplete="off"
            required
            onChange={(event) => set(event.target.value)}
          />
        ))}
    </div>
  );
}
