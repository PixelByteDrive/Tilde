import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { DraftRecipients } from '@tilde/shared';

const id = () => bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();
const ref = () => bigint({ mode: 'number' });
const time = () => timestamp({ withTimezone: true });
const createdAt = () => time().notNull().defaultNow();
const json = () => jsonb().$type<Record<string, unknown>>();
const jsonList = () => jsonb().$type<unknown[]>();
/** Addresses are stored lowercased so that equality and unique indexes work. */
const lowercase = (name: string, column: AnyPgColumn) =>
  check(name, sql`${column} = lower(${column})`);

/** The full-text expression, shared so that searches match their indexes. */
export const searchable = (column: AnyPgColumn) =>
  sql`to_tsvector('simple', left(${column}, 100000))`;

export const dkimStatus = pgEnum('dkim_status', ['unverified', 'passing', 'failing']);
export const conversationStatus = pgEnum('conversation_status', [
  'open',
  'snoozed',
  'closed',
  'spam',
  'trash',
]);
export const messageDirection = pgEnum('message_direction', ['inbound', 'outbound', 'note']);
export const sentStatus = pgEnum('sent_status', ['queued', 'sending', 'sent', 'failed']);
export const participantRole = pgEnum('participant_role', ['from', 'to', 'cc']);

export const draftKind = pgEnum('draft_kind', ['reply', 'note', 'new']);
export const builtInRole = pgEnum('agent_role', ['admin', 'agent']);
export const filterMode = pgEnum('filter_mode', ['block', 'allow']);

/** What someone may do. The two built-in ones are made by a migration and always exist. */
export const roles = pgTable(
  'roles',
  {
    id: id(),
    name: text().notNull(),
    builtIn: builtInRole().unique(),
    /** From the list in `@tilde/shared/permissions`. Not read for the admin role, which has all. */
    permissions: jsonb().$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  // Whatever the case, so that nothing can pass for "Admin".
  (t) => [uniqueIndex('roles_name').on(sql`lower(${t.name})`)],
);

export const agents = pgTable(
  'agents',
  {
    id: id(),
    email: text().notNull().unique(),
    name: text().notNull(),
    passwordHash: text(),
    roleId: ref()
      .notNull()
      .references(() => roles.id),
    /** Sanitized. Goes under the replies and new messages they send. */
    signatureHtml: text(),
    createdAt: createdAt(),
  },
  (t) => [lowercase('agents_email_lowercase', t.email), index().on(t.roleId)],
);

export const teams = pgTable('teams', {
  id: id(),
  name: text().notNull().unique(),
});

export const teamMembers = pgTable(
  'team_members',
  {
    teamId: ref()
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    agentId: ref()
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.agentId] })],
);

export const mailboxes = pgTable(
  'mailboxes',
  {
    id: id(),
    address: text().notNull().unique(),
    transportType: text().notNull(),
    /** Points at encrypted credentials. Never holds the secret itself. */
    credentialsRef: text(),
    syncCursor: text(),
    fromName: text(),
    /** Whether senders are kept out by the blocklist, or let in by the allowlist. */
    filterMode: filterMode().notNull().default('block'),
    dkimStatus: dkimStatus().notNull().default('unverified'),
    createdAt: createdAt(),
  },
  (t) => [lowercase('mailboxes_address_lowercase', t.address)],
);

export const customers = pgTable(
  'customers',
  {
    id: id(),
    primaryEmail: text().notNull().unique(),
    name: text(),
    customFields: json().notNull().default({}),
    mergedIntoId: ref().references((): AnyPgColumn => customers.id),
    createdAt: createdAt(),
  },
  (t) => [lowercase('customers_email_lowercase', t.primaryEmail)],
);

export const customerIdentities = pgTable(
  'customer_identities',
  {
    id: id(),
    customerId: ref()
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    email: text().notNull().unique(),
  },
  (t) => [lowercase('customer_identities_email_lowercase', t.email), index().on(t.customerId)],
);

export const conversations = pgTable(
  'conversations',
  {
    id: id(),
    subject: text().notNull(),
    status: conversationStatus().notNull().default('open'),
    snoozedUntil: time(),
    teamId: ref().references(() => teams.id, { onDelete: 'set null' }),
    mailboxId: ref()
      .notNull()
      .references(() => mailboxes.id),
    customerId: ref()
      .notNull()
      .references(() => customers.id),
    channel: text().notNull().default('email'),
    language: text(),
    /** Set when threading matched several conversations. */
    needsReview: boolean().notNull().default(false),
    mergedIntoId: ref().references((): AnyPgColumn => conversations.id),
    lastMessageAt: time(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [
    check('conversations_snooze', sql`(${t.status} = 'snoozed') = (${t.snoozedUntil} is not null)`),
    index().on(t.mailboxId, t.status),
    index().on(t.customerId),
    // For lists, which show the latest activity first and leave merged conversations out.
    index('conversations_recent')
      .on(sql`coalesce(${t.lastMessageAt}, ${t.createdAt})`, t.id)
      .where(sql`${t.mergedIntoId} is null`),
    index('conversations_status_recent')
      .on(t.status, sql`coalesce(${t.lastMessageAt}, ${t.createdAt})`, t.id)
      .where(sql`${t.mergedIntoId} is null`),
    index('conversations_subject_search').using('gin', searchable(t.subject)),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: id(),
    conversationId: ref()
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    direction: messageDirection().notNull(),
    authorCustomerId: ref().references(() => customers.id),
    authorAgentId: ref().references(() => agents.id),
    bodyText: text().notNull().default(''),
    bodyHtmlSanitized: text(),
    rawMimeRef: text(),
    sentStatus: sentStatus(),
    providerMessageId: text(),
    createdAt: createdAt(),
  },
  (t) => [
    // Inbound mail is written by a customer. Replies and notes by an agent, or by
    // nobody when a rule writes them.
    check(
      'messages_author',
      sql`case when ${t.direction} = 'inbound'
        then ${t.authorCustomerId} is not null and ${t.authorAgentId} is null
        else ${t.authorCustomerId} is null end`,
    ),
    check(
      'messages_sent_status',
      sql`(${t.direction} = 'outbound') = (${t.sentStatus} is not null)`,
    ),
    // Target of the message_ids foreign key.
    unique().on(t.id, t.conversationId),
    index().on(t.conversationId, t.createdAt),
    index('messages_body_search').using('gin', searchable(t.bodyText)),
  ],
);

export const messageIds = pgTable(
  'message_ids',
  {
    rfcMessageId: text().primaryKey(),
    messageId: ref().notNull(),
    conversationId: ref().notNull(),
  },
  (t) => [
    // Moving a message to another conversation moves its Message-ID with it.
    foreignKey({
      columns: [t.messageId, t.conversationId],
      foreignColumns: [messages.id, messages.conversationId],
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index().on(t.messageId),
    index().on(t.conversationId),
  ],
);

/** How far each agent has read. No row means they have not opened the conversation. */
export const conversationReads = pgTable(
  'conversation_reads',
  {
    agentId: ref()
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    conversationId: ref()
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    lastReadMessageId: ref().notNull(),
  },
  (t) => [primaryKey({ columns: [t.agentId, t.conversationId] }), index().on(t.conversationId)],
);

export const participants = pgTable(
  'participants',
  {
    conversationId: ref()
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    address: text().notNull(),
    role: participantRole().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.address, t.role] }),
    lowercase('participants_address_lowercase', t.address),
  ],
);

export const attachments = pgTable(
  'attachments',
  {
    id: id(),
    messageId: ref()
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    filename: text().notNull(),
    contentType: text().notNull(),
    size: bigint({ mode: 'number' }).notNull(),
    storageKey: text().notNull(),
  },
  (t) => [index().on(t.messageId)],
);

/**
 * What someone is writing and has not sent. Only its writer ever sees it, and nothing in the
 * background may send one.
 */
export const drafts = pgTable(
  'drafts',
  {
    /** Chosen by the web app for a new message, so that saving it twice makes one draft. */
    id: uuid().primaryKey().defaultRandom(),
    agentId: ref()
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    kind: draftKind().notNull(),
    /** Null for a new message, which has no ticket yet. */
    conversationId: ref().references(() => conversations.id, { onDelete: 'cascade' }),
    bodyHtml: text().notNull().default(''),
    /**
     * Null for a reply that goes to whoever the ticket suggests. `forwardOf` is the ticket that
     * a new message sends something on from.
     */
    recipients: jsonb().$type<DraftRecipients & { forwardOf?: number }>(),
    subject: text().notNull().default(''),
    mailboxId: ref().references(() => mailboxes.id, { onDelete: 'set null' }),
    leaveOutSignature: boolean().notNull().default(false),
    /** New on every save. A save has to name the one it started from. */
    version: uuid().notNull().defaultRandom(),
    updatedAt: createdAt(),
  },
  (t) => [
    check('drafts_conversation', sql`(${t.kind} = 'new') = (${t.conversationId} is null)`),
    uniqueIndex('drafts_one_per_ticket').on(t.agentId, t.conversationId, t.kind),
    index().on(t.conversationId),
  ],
);

/** Files waiting to be sent. Sending one turns it into an attachment. */
export const uploads = pgTable(
  'uploads',
  {
    id: id(),
    /** Whoever uploaded it: a person, or a key that belongs to nobody. Only they can use it. */
    agentId: ref().references(() => agents.id, { onDelete: 'cascade' }),
    apiKeyId: ref().references(() => apiKeys.id, { onDelete: 'cascade' }),
    /** A draft keeps its files. Without one they are removed after a day. */
    draftId: uuid().references(() => drafts.id, { onDelete: 'set null' }),
    filename: text().notNull(),
    contentType: text().notNull(),
    size: bigint({ mode: 'number' }).notNull(),
    storageKey: text().notNull(),
    /** When it was uploaded, or last taken out of a draft. */
    lastUsedAt: createdAt(),
  },
  (t) => [
    check('uploads_owner', sql`(${t.agentId} is null) <> (${t.apiKeyId} is null)`),
    index().on(t.draftId),
    index('uploads_unused')
      .on(t.lastUsedAt)
      .where(sql`${t.draftId} is null`),
  ],
);

export const tags = pgTable('tags', {
  id: id(),
  name: text().notNull().unique(),
});

export const conversationTags = pgTable(
  'conversation_tags',
  {
    conversationId: ref()
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    tagId: ref()
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.tagId] }), index().on(t.tagId)],
);

/** Who is working on a conversation. One with nobody here is unclaimed. */
export const conversationAssignees = pgTable(
  'conversation_assignees',
  {
    conversationId: ref()
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    agentId: ref()
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.agentId] }),
    index().on(t.agentId, t.conversationId),
  ],
);

export const events = pgTable(
  'events',
  {
    id: id(),
    type: text().notNull(),
    payload: json().notNull(),
    createdAt: createdAt(),
    /** Set once the event has been handed to every webhook that wants it. */
    deliveredAt: time(),
    /** Rules track their progress apart from webhook delivery. */
    rulesProcessedAt: time(),
    attempts: integer().notNull().default(0),
    nextAttemptAt: createdAt(),
    /** Set when delivery is given up on (dead letter). */
    failedAt: time(),
  },
  (t) => [
    index('events_pending')
      .on(t.nextAttemptAt)
      .where(sql`${t.deliveredAt} is null and ${t.failedAt} is null`),
    index('events_rules_pending')
      .on(t.id)
      .where(sql`${t.rulesProcessedAt} is null`),
  ],
);

export const macros = pgTable('macros', {
  id: id(),
  name: text().notNull().unique(),
  actions: jsonList().notNull(),
});

export const rules = pgTable('rules', {
  id: id(),
  name: text().notNull(),
  trigger: text().notNull(),
  conditions: jsonList().notNull(),
  actions: jsonList().notNull(),
  position: integer().notNull(),
  enabled: boolean().notNull().default(true),
});

export const views = pgTable('views', {
  id: id(),
  name: text().notNull(),
  filters: json().notNull(),
  /** Null means shared with the whole team. */
  ownerId: ref().references(() => agents.id, { onDelete: 'cascade' }),
});

export const apiKeys = pgTable(
  'api_keys',
  {
    id: id(),
    /** Acts as this agent. Null is an integration, which acts as nobody in particular. */
    agentId: ref().references(() => agents.id, { onDelete: 'cascade' }),
    /** What an integration may do. An agent's key goes by whatever role the agent has now. */
    roleId: ref().references(() => roles.id),
    name: text().notNull(),
    /** SHA-256 of the key. The key itself is shown once and never stored. */
    keyHash: text().notNull().unique(),
    rateLimit: integer().notNull().default(120),
    createdAt: createdAt(),
    revokedAt: time(),
  },
  (t) => [
    // A revoked key keeps no hold on its role, so that the role can still be deleted.
    check(
      'api_keys_role',
      sql`case when ${t.agentId} is null
        then ${t.roleId} is not null or ${t.revokedAt} is not null
        else ${t.roleId} is null end`,
    ),
  ],
);

export const sessions = pgTable('sessions', {
  tokenHash: text().primaryKey(),
  agentId: ref()
    .notNull()
    .references(() => agents.id, { onDelete: 'cascade' }),
  expiresAt: time().notNull(),
});

/** A link emailed to someone so they can choose a password. It works once. */
export const passwordResets = pgTable(
  'password_resets',
  {
    /** SHA-256 of the token. The token is only ever in the email. */
    tokenHash: text().primaryKey(),
    agentId: ref()
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    expiresAt: time().notNull(),
  },
  (t) => [index().on(t.agentId)],
);

export const webhooks = pgTable('webhooks', {
  id: id(),
  url: text().notNull(),
  /** The signing secret, encrypted. */
  secretSealed: text().notNull(),
  /** Empty means every event. */
  eventTypes: jsonb().$type<string[]>().notNull().default([]),
  enabled: boolean().notNull().default(true),
  createdAt: createdAt(),
});

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: id(),
    webhookId: ref()
      .notNull()
      .references(() => webhooks.id, { onDelete: 'cascade' }),
    eventId: ref()
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    attempts: integer().notNull().default(0),
    nextAttemptAt: createdAt(),
    deliveredAt: time(),
    /** Set when delivery is given up on (dead letter). */
    failedAt: time(),
    lastError: text(),
  },
  (t) => [
    unique().on(t.webhookId, t.eventId),
    index('webhook_deliveries_pending')
      .on(t.nextAttemptAt)
      .where(sql`${t.deliveredAt} is null and ${t.failedAt} is null`),
  ],
);

export const mailFilters = pgTable(
  'mail_filters',
  {
    id: id(),
    list: filterMode().notNull(),
    /** An address or a domain. */
    value: text().notNull(),
    /** Null applies to every mailbox. */
    mailboxId: ref().references(() => mailboxes.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    lowercase('mail_filters_value_lowercase', t.value),
    uniqueIndex('mail_filters_once').on(t.list, t.value, sql`coalesce(${t.mailboxId}, 0)`),
  ],
);

/** Mail a filter kept out. It is not a ticket, and nothing reacts to it, unless it is released. */
export const heldMessages = pgTable(
  'held_messages',
  {
    id: id(),
    mailboxId: ref()
      .notNull()
      .references(() => mailboxes.id, { onDelete: 'cascade' }),
    rfcMessageId: text().notNull(),
    rawMimeRef: text().notNull(),
    providerMessageId: text().notNull(),
    oversized: boolean().notNull().default(false),
    sender: text().notNull(),
    subject: text().notNull(),
    /** The blocklist entry that caught it. Null is a sender who is not on the allowlist. */
    matched: text(),
    receivedAt: time().notNull(),
    /** Set when an admin lets it in. The worker then files it and removes this row. */
    releasedAt: time(),
  },
  (t) => [
    // Per mailbox, because another one may let the same message in.
    uniqueIndex('held_messages_once').on(t.mailboxId, t.rfcMessageId),
    index()
      .on(t.id)
      .where(sql`${t.releasedAt} is null`),
  ],
);
