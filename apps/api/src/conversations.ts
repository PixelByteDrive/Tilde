import {
  type Action,
  DEFAULT_VIEWS,
  parseMacroActions as parseActions,
  parseViewFilters,
  Rejected,
  type ViewFilters,
} from '@tilde/core';
import {
  addNote,
  composeConversation,
  conversationDetail,
  getAttachment,
  listMessages,
  listViews,
  markRead,
  markUnread,
  queryView,
  queueReply,
  retryMessage,
  runActions,
  runMacro,
  searchConversations,
  splitConversation,
} from '@tilde/db';
import { MAX_FILES } from '@tilde/shared/files';
import { htmlToText, sanitizeHtml } from '@tilde/shared/html';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { strings } from '@tilde/shared/strings';
import { address, addresses, agentOf, type Deps, id, idParams, limit, uploaderOf } from './http';

const oneOrMany = <T extends z.ZodType>(item: T) =>
  z.preprocess((v) => (v === undefined || Array.isArray(v) ? v : [v]), z.array(item).optional());

const listQuery = z.object({
  view: z.string().max(100).optional(),
  viewId: id.optional(),
  status: oneOrMany(z.string()),
  assignee: z.string().optional(),
  teamId: id.optional(),
  mailboxId: id.optional(),
  customerId: id.optional(),
  channel: z.string().optional(),
  language: z.string().optional(),
  tag: oneOrMany(z.string()),
  cursor: z.string().max(100).optional(),
  limit,
});

const text = z.string().trim().min(1).max(100_000);
/** Plain `text`, or formatted `html`, from which the plain version is made. */
const body = {
  text: text.optional(),
  html: z.string().max(200_000).optional(),
  /** Files from `POST /uploads`, in the order they are listed. */
  uploadIds: z.array(id).max(MAX_FILES).optional(),
  /** The version of the draft this was written in, which is removed when this is sent. */
  draftVersion: z.uuid().optional(),
};
/** False leaves the writer's signature out. */
const signature = z.boolean().optional();
const reply = z.object({
  ...body,
  to: addresses.optional(),
  cc: addresses.optional(),
  bcc: addresses.optional(),
  signature,
  requestId: z.string().max(100).optional(),
});
const note = z.object(body);

/** What gets stored and sent. Whatever a client formats is cleaned here first. */
function written(request: FastifyRequest) {
  const { text, html, uploadIds, draftVersion } = request.body as z.infer<typeof note>;
  const clean = html === undefined ? undefined : sanitizeHtml(html);
  const plain = clean === undefined ? text : htmlToText(clean);
  if (!plain) throw new Rejected(strings.errors.emptyMessage, 400);
  const uploads = uploadIds && { owner: uploaderOf(request), ids: uploadIds };
  return { text: plain, html: clean, uploads, draftVersion };
}

const actions = z.object({ actions: z.array(z.record(z.string(), z.unknown())).min(1).max(50) });

export function conversationRoutes(
  app: FastifyInstance,
  { db, storage, secretKey, publicUrl }: Deps,
) {
  /** Integrations have no unread markers or "mine", which agent 0 gives them. */
  const viewer = (request: FastifyRequest) => request.principal.agentId ?? 0;
  const context = (request: FastifyRequest) => ({
    storage,
    secretKey,
    agentId: request.principal.agentId,
    permissions: request.principal.permissions,
  });
  const writes = { access: 'tickets.reply' } as const;
  /** Each action is checked as it runs, because a request can hold several kinds. */
  const byAction = { access: 'anyone' } as const;
  /** Unread markers are everyone's own. */
  const own = { access: 'anyone' } as const;
  const idOf = (request: FastifyRequest) => (request.params as { id: number }).id;

  async function filtersFor(request: FastifyRequest): Promise<ViewFilters> {
    const q = request.query as z.infer<typeof listQuery>;
    if (q.view) {
      const found = DEFAULT_VIEWS.find((v) => v.name === q.view);
      if (!found) throw new Rejected(strings.errors.viewNotFound(q.view), 404);
      return found.filters;
    }
    if (q.viewId) {
      const found = (await listViews(db, viewer(request))).find((v) => v.id === q.viewId);
      if (!found) throw new Rejected(strings.errors.viewNotFound(q.viewId), 404);
      return parseViewFilters(found.filters);
    }
    const { status, teamId, mailboxId, customerId, channel, language, tag, assignee } = q;
    return parseViewFilters(
      JSON.parse(
        JSON.stringify({
          status,
          teamId,
          mailboxId,
          customerId,
          channel,
          language,
          tags: tag,
          assignee: assignee && /^\d+$/.test(assignee) ? Number(assignee) : assignee,
        }),
      ),
    );
  }

  app.get('/conversations', { schema: { querystring: listQuery } }, async (request) => {
    const { cursor, limit } = request.query as z.infer<typeof listQuery>;
    const options = { agentId: viewer(request), cursor, limit };
    return queryView(db, await filtersFor(request), options);
  });

  const search = listQuery.extend({ q: z.string().min(1).max(500) });
  app.get('/search', { schema: { querystring: search } }, async (request) => {
    const { q, cursor, limit } = request.query as z.infer<typeof search>;
    const options = { agentId: viewer(request), cursor, limit };
    return searchConversations(db, q, options, await filtersFor(request));
  });

  const compose = z.object({
    ...body,
    to: z.union([address, addresses.min(1)]),
    cc: addresses.optional(),
    bcc: addresses.optional(),
    signature,
    subject: z.string().trim().min(1).max(500),
    mailboxId: id.optional(),
    requestId: z.string().max(100).optional(),
    /** The ticket this sends something on from, which gets a note that says so. */
    forwardOf: id.optional(),
  });
  app.post(
    '/conversations',
    { config: writes, schema: { body: compose } },
    async (request, response) => {
      if (!secretKey) return response.code(503).send({ error: strings.errors.mailNotConfigured });
      const { agentId } = request.principal;
      const { forwardOf, ...mail } = request.body as z.infer<typeof compose>;
      const linkTo = (ticket: number) => `${publicUrl}/#${ticket}`;
      const created = await composeConversation(
        db,
        { storage, secretKey },
        {
          ...mail,
          ...written(request),
          to: [mail.to].flat(),
          forward: forwardOf ? { of: forwardOf, linkTo } : undefined,
          agentId,
          automatic: agentId === null,
        },
      );
      return response.code(201).send({ id: created });
    },
  );

  app.get('/conversations/:id', { schema: { params: idParams } }, (request) =>
    conversationDetail(db, idOf(request)),
  );

  const messagePage = z.object({ cursor: id.optional(), limit });
  app.get(
    '/conversations/:id/messages',
    { schema: { params: idParams, querystring: messagePage } },
    async (request) => {
      const { cursor, limit } = request.query as z.infer<typeof messagePage>;
      await conversationDetail(db, idOf(request));
      return listMessages(db, idOf(request), { after: cursor, limit });
    },
  );

  app.post(
    '/conversations/:id/replies',
    { config: writes, schema: { params: idParams, body: reply } },
    async (request, response) => {
      if (!secretKey) return response.code(503).send({ error: strings.errors.mailNotConfigured });
      const message = await queueReply(
        db,
        { storage, secretKey },
        {
          ...(request.body as z.infer<typeof reply>),
          ...written(request),
          conversationId: idOf(request),
          agentId: request.principal.agentId,
          automatic: request.principal.agentId === null,
        },
      );
      return response.code(202).send({ id: message.id, sentStatus: message.sentStatus });
    },
  );

  app.post(
    '/conversations/:id/notes',
    { config: { access: 'tickets.note' }, schema: { params: idParams, body: note } },
    async (request, response) => {
      const message = await addNote(db, {
        conversationId: idOf(request),
        agentId: request.principal.agentId,
        ...written(request),
      });
      return response.code(201).send({ id: message.id });
    },
  );

  app.post(
    '/conversations/:id/actions',
    { config: byAction, schema: { params: idParams, body: actions } },
    async (request, response) => {
      const list: Action[] = parseActions((request.body as z.infer<typeof actions>).actions);
      await runActions(db, context(request), idOf(request), list);
      return response.code(204).send();
    },
  );

  app.post(
    '/conversations/:id/macros/:macroId',
    { config: byAction, schema: { params: z.object({ id, macroId: id }) } },
    async (request, response) => {
      const { id: conversationId, macroId } = request.params as { id: number; macroId: number };
      await runMacro(db, context(request), macroId, conversationId);
      return response.code(204).send();
    },
  );

  const split = z.object({
    messageIds: z.array(id).min(1).max(500),
    subject: z.string().trim().min(1).max(500).optional(),
  });
  app.post(
    '/conversations/:id/split',
    { config: { access: 'tickets.merge' }, schema: { params: idParams, body: split } },
    async (request, response) => {
      const { messageIds, subject } = request.body as z.infer<typeof split>;
      const created = await splitConversation(db, idOf(request), messageIds, { subject });
      return response.code(201).send({ id: created.id });
    },
  );

  const read = z.object({ messageId: id });
  app.post(
    '/conversations/:id/read',
    { config: own, schema: { params: idParams, body: read } },
    async (request, response) => {
      const { messageId } = request.body as z.infer<typeof read>;
      await markRead(db, agentOf(request), idOf(request), messageId);
      return response.code(204).send();
    },
  );

  /** For whoever asks alone. */
  app.post(
    '/conversations/:id/unread',
    { config: own, schema: { params: idParams } },
    async (request, reply) => {
      await markUnread(db, agentOf(request), idOf(request));
      return reply.code(204).send();
    },
  );

  app.post(
    '/messages/:id/retry',
    { config: writes, schema: { params: idParams } },
    async (request, response) => {
      if (!(await retryMessage(db, idOf(request)))) {
        throw new Rejected(strings.errors.onlyFailedRetried);
      }
      return response.code(202).send();
    },
  );

  app.get('/attachments/:id', { schema: { params: idParams } }, async (request, response) => {
    const file = await getAttachment(db, idOf(request));
    // Always a download: a stranger's file must never render on this origin.
    return response
      .header('Content-Type', 'application/octet-stream')
      .header('X-Content-Type-Options', 'nosniff')
      .header(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      )
      .send(await storage.get(file.storageKey));
  });
}
