import { sql } from 'drizzle-orm';
import { messages } from './schema';

/**
 * Leaves out suggested replies, which nobody has said or heard. Everything that reads messages
 * as the conversation itself needs this.
 */
export const sentToCustomer = sql`${messages.sentStatus} is distinct from 'draft'`;
