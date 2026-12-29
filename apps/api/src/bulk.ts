import { mustAllow, parseMacroActions, permissionFor, Rejected } from '@tilde/core';
import { type BulkUndo, changeMany, undoMany } from '@tilde/db';
import { MAX_BULK } from '@tilde/shared';
import { strings } from '@tilde/shared/strings';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { agentOf, type Deps, id } from './http';

/** What makes sense for many tickets at once. Not what writes to customers, or merges. */
const ALLOWED = [
  ...['set_status', 'snooze', 'mark_checked', 'add_tag', 'remove_tag'],
  ...['assign', 'add_assignee', 'remove_assignee'],
];

const change = z
  .object({
    ids: z.array(id).min(1).max(MAX_BULK),
    actions: z.array(z.record(z.string(), z.unknown())).min(1).max(10).optional(),
    /** Marks them as read or unread, for whoever asks alone. */
    read: z.boolean().optional(),
  })
  .refine((body) => (body.actions === undefined) !== (body.read === undefined));

const state = z.strictObject({
  status: z
    .strictObject({
      is: z.enum(['open', 'snoozed', 'closed', 'spam', 'trash']),
      snoozedUntil: z.iso.datetime().nullable(),
    })
    .refine((status) => (status.is === 'snoozed') === (status.snoozedUntil !== null))
    .optional(),
  assigneeIds: z.array(id).max(1000).optional(),
  tags: z.array(z.string().min(1).max(100)).max(1000).optional(),
  read: z.number().int().nonnegative().nullable().optional(),
});
const undoing = z.object({
  changes: z
    .array(z.strictObject({ id, now: state, before: state }))
    .min(1)
    .max(MAX_BULK),
});

export function bulkRoutes(app: FastifyInstance, { db, storage, secretKey }: Deps) {
  const context = (request: FastifyRequest) => ({
    storage,
    secretKey,
    agentId: request.principal.agentId,
    permissions: request.principal.permissions,
  });
  /** By what is asked for: every action, and every part of an undo, is checked on its own. */
  const config = { access: 'anyone' } as const;
  const report = (request: FastifyRequest) => (error: Error) =>
    request.log.error({ name: error.name }, 'Could not change one of several tickets');

  /** Each ticket is changed by itself. The answer says of each how it went. */
  app.post('/conversations/bulk', { config, schema: { body: change } }, async (request) => {
    const { ids, actions, read } = request.body as z.infer<typeof change>;
    if (read !== undefined) agentOf(request);
    const what = read === undefined ? { actions: parseMacroActions(actions) } : { read };
    if (what.actions?.some((action) => !ALLOWED.includes(action.type))) {
      throw new Rejected(strings.errors.notInBulk, 400);
    }
    // One answer for what is refused on every ticket. Taking one out of spam is seen to later.
    for (const action of what.actions ?? []) {
      mustAllow(request.principal.permissions, permissionFor(action));
    }
    return {
      results: await changeMany(
        db,
        context(request),
        ids,
        what.actions ? { actions: what.actions } : { read: !!read },
        report(request),
      ),
    };
  });

  /** Takes the `undo` of the results of a change. */
  app.post('/conversations/bulk/undo', { config, schema: { body: undoing } }, async (request) => {
    const { changes } = request.body as { changes: BulkUndo[] };
    return { results: await undoMany(db, context(request), changes, report(request)) };
  });
}
