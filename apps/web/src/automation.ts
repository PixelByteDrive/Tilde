import { useQuery } from '@tanstack/react-query';
import type { Action, RuleAction } from '@tilde/core';
import type { Condition, Trigger } from '@tilde/rules';
import type { Agent, Mailbox } from '@tilde/shared';
import { api } from './api';

export interface Rule {
  id: number;
  name: string;
  trigger: Trigger;
  conditions: Condition[];
  actions: RuleAction[];
  enabled: boolean;
}

export interface Macro {
  id: number;
  name: string;
  actions: Action[];
  /** Whether whoever is signed in may run all of it, as far as can be told without a ticket. */
  allowed?: boolean;
}

/** While it is being written, any part can still be missing or half typed. */
export type ActionDraft = { type: RuleAction['type'] | '' } & Record<string, unknown>;
export interface ConditionDraft {
  field: Condition['field'] | '';
  op: Condition['op'];
  value?: string | number;
}
export interface RuleDraft {
  trigger: Trigger;
  conditions: ConditionDraft[];
  actions: ActionDraft[];
}

export type Named = { id: number; name: string };
/** What rules and macros refer to by number. */
export interface Names {
  agents: (Named & { hasAccess: boolean })[];
  teams: Named[];
  mailboxes: Named[];
  macros: Macro[];
}

const useItems = <T>(path: string, enabled = true) =>
  useQuery({ queryKey: [path], queryFn: () => api<{ items: T[] }>(`/${path}`), enabled });

export const useRules = (enabled = true) => useItems<Rule>('rules', enabled);
export const useMacros = () => useItems<Macro>('macros');

/** Nothing until all of it is there, so that nothing is shown as deleted by mistake. */
export function useNames(): { names?: Names; error: Error | null } {
  const agents = useItems<Agent>('agents');
  const teams = useItems<Named>('teams');
  const mailboxes = useItems<Mailbox>('mailboxes');
  const macros = useMacros();
  const names = agents.data &&
    teams.data &&
    mailboxes.data &&
    macros.data && {
      agents: agents.data.items,
      teams: teams.data.items,
      mailboxes: mailboxes.data.items.map(({ id, address }) => ({ id, name: address })),
      macros: macros.data.items,
    };
  return { names, error: agents.error ?? teams.error ?? mailboxes.error ?? macros.error };
}

/** Whether these actions send mail, themselves or through a macro. */
export const replies = (actions: ActionDraft[], macros: Macro[]): boolean =>
  actions.some(
    (action) =>
      action.type === 'reply' ||
      (action.type === 'apply_macro' &&
        !!macros.find((m) => m.id === action.macroId)?.actions.some((a) => a.type === 'reply')),
  );
