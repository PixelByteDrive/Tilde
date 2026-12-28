import type { Agent } from '@tilde/shared';

/** Everyone who can be put on a ticket or taken off it, and the action that does so. */
export const assignChoices = (agents: Agent[], assigneeIds: number[]) =>
  agents
    // Someone without access can be taken off a ticket, but not put on one.
    .filter((agent) => agent.hasAccess || assigneeIds.includes(agent.id))
    .map((agent) => {
      const checked = assigneeIds.includes(agent.id);
      const type = checked ? 'remove_assignee' : 'add_assignee';
      return { agent, checked, action: { type, agentId: agent.id } };
    });
