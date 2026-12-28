import { z } from 'zod';

const id = z.number().int().positive();

const filters = z.strictObject({
  status: z
    .array(z.enum(['open', 'snoozed', 'closed', 'spam', 'trash']))
    .min(1)
    .optional(),
  /** `me` and `others` depend on who is looking. `none` is unclaimed. */
  assignee: z.union([z.enum(['none', 'me', 'others']), id]).optional(),
  teamId: id.optional(),
  mailboxId: id.optional(),
  customerId: id.optional(),
  channel: z.string().min(1).max(50).optional(),
  language: z.string().min(1).max(50).optional(),
  /** A conversation must have all of these. */
  tags: z.array(z.string().min(1).max(100)).min(1).max(20).optional(),
});

export type ViewFilters = z.infer<typeof filters>;
export const parseViewFilters = (value: unknown): ViewFilters => filters.parse(value);

/** The categories every agent has, in drawer order. */
export const DEFAULT_VIEWS = [
  { name: 'Unclaimed', filters: { status: ['open'], assignee: 'none' } },
  { name: 'Mine', filters: { status: ['open'], assignee: 'me' } },
  { name: 'Teammates', filters: { status: ['open'], assignee: 'others' } },
  { name: 'Snoozed', filters: { status: ['snoozed'] } },
  { name: 'Closed', filters: { status: ['closed'] } },
  { name: 'Spam', filters: { status: ['spam'] } },
  { name: 'Trash', filters: { status: ['trash'] } },
] satisfies { name: string; filters: ViewFilters }[];
