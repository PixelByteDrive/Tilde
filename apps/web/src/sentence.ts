import { strings } from '@tilde/shared/strings';
import type { ActionDraft, ConditionDraft, Named, Names, RuleDraft } from './automation';

const words = strings.automation;
const MINUTES = { days: 1440, hours: 60, minutes: 1 };

/** The largest unit that says it in a whole number. */
export function duration(minutes: number) {
  const [unit, size] = Object.entries(MINUTES).find(([, size]) => minutes % size === 0)!;
  return { unit, size, amount: minutes / size };
}

/** On one line, and short enough to read at a glance. */
function quoted(value: unknown) {
  const text = String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!text) return words.missing;
  return words.quoted(text.length > 60 ? `${text.slice(0, 59).trimEnd()}${words.missing}` : text);
}

const nameIn = (list: Named[], id: unknown) =>
  id ? (list.find((item) => item.id === Number(id))?.name ?? words.gone) : words.missing;

const statusName = (status: unknown) =>
  strings.status[status as keyof typeof strings.status] ?? words.missing;

export const comparisonsFor = (field: ConditionDraft['field']) =>
  field === 'tags'
    ? words.tagComparisons
    : field === 'assigneeId' || field === 'teamId'
      ? { ...words.comparisons, is_empty: words.nobody }
      : words.comparisons;

function condition({ field, op, value }: ConditionDraft, names: Names) {
  if (!field) return words.missing;
  const start = `${words.fields[field][1]} ${comparisonsFor(field)[op]}`;
  if (op === 'is_empty') return start;
  const list = { assigneeId: names.agents, teamId: names.teams, mailboxId: names.mailboxes };
  if (field === 'status') return `${start} ${statusName(value)}`;
  return `${start} ${field in list ? nameIn(list[field as keyof typeof list], value) : quoted(value)}`;
}

function assign({ assigneeId, teamId }: ActionDraft, names: Names) {
  const { phrases } = words;
  const parts = [];
  if (assigneeId === null) parts.push(phrases.assignNobody);
  else if (assigneeId !== undefined || teamId === undefined) {
    parts.push(phrases.assign(nameIn(names.agents, assigneeId)));
  }
  if (teamId === null) parts.push(phrases.assignNoTeam);
  else if (teamId !== undefined) parts.push(phrases.assignTeam(nameIn(names.teams, teamId)));
  return words.list(parts);
}

function fieldName(field: unknown) {
  if (field === 'subject' || field === 'language') return words.fields[field][1]!;
  const name = String(field ?? '').replace(/^customer\./, '');
  return words.customerField(name || words.missing);
}

function action(draft: ActionDraft, names: Names): string {
  const { phrases } = words;
  switch (draft.type) {
    case '':
      return words.missing;
    case 'reply':
    case 'add_note':
      return phrases[draft.type](quoted(draft.text));
    case 'set_status':
      return phrases.set_status(statusName(draft.status));
    case 'assign':
      return assign(draft, names);
    case 'add_assignee':
    case 'remove_assignee':
      return phrases[draft.type](nameIn(names.agents, draft.agentId));
    case 'add_tag':
    case 'remove_tag':
      return phrases[draft.type](quoted(draft.tag));
    case 'snooze': {
      if (!draft.minutes) return phrases.snooze(words.missing);
      const { unit, amount } = duration(Number(draft.minutes));
      return phrases.snooze(words.units[unit]![1](String(amount)));
    }
    case 'set_field':
      return phrases.set_field(
        draft.field ? fieldName(draft.field) : words.missing,
        quoted(draft.value),
      );
    case 'mark_checked':
      return phrases.mark_checked;
    case 'merge':
      return phrases.merge(String(draft.targetId || words.missing));
    case 'apply_macro': {
      const name = nameIn(names.macros, draft.macroId);
      const known = names.macros.some((macro) => macro.id === draft.macroId);
      return phrases.apply_macro(known ? words.quoted(name) : name);
    }
  }
}

/** “add the tag “billing” and set the status to Resolved” */
export const describeActions = (actions: ActionDraft[], names: Names) =>
  words.list(actions.length > 0 ? actions.map((entry) => action(entry, names)) : [words.missing]);

/** A whole rule as one sentence. What is not filled in yet shows as “…”. */
export const describeRule = (rule: RuleDraft, names: Names) =>
  words.sentence(
    words.triggers[rule.trigger],
    words.list(rule.conditions.map((entry) => condition(entry, names))),
    describeActions(rule.actions, names),
  );
