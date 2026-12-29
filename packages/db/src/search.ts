import { type SQL, sql } from 'drizzle-orm';
import { conversations, customers, messages, participants, searchable } from './schema';
import { sentToCustomer } from './sent';

/** A word, found by how it begins, or a quoted phrase, found whole. */
export interface Term {
  text: string;
  whole: boolean;
  excluded: boolean;
}

/** Each "or" and each exclusion is a search of its own, so any past these are ignored. */
const MAX_PARTS = 10;

/** The parts between "or"s. To match one, a ticket needs all of its terms. */
export function parseSearch(query: string): Term[][] {
  const groups: Term[][] = [[]];
  let parts = 1;
  // NUL is the one character Postgres refuses in text.
  for (const [, dashes, phrase, word] of query
    .replaceAll('\0', ' ')
    .matchAll(/(-*)(?:"([^"]*)"?|([^\s"]+))/g)) {
    const excluded = dashes !== '';
    const text = (phrase ?? word!).trim().toLowerCase();
    const or = !excluded && word !== undefined && text === 'or';
    if ((or || excluded) && ++parts > MAX_PARTS) break;
    if (or) groups.push([]);
    // Punctuation alone is not in the index.
    else if (/[\p{L}\p{N}]/u.test(text)) {
      // Nearly every ticket has a word beginning with any one letter.
      const letter = text.replace(/[^\p{L}\p{N}]/gu, '').length === 1;
      groups.at(-1)!.push({ text, whole: phrase !== undefined || letter, excluded });
    }
  }
  return groups.filter((group) => group.length > 0);
}

const all = (conditions: SQL[]) => sql.join(conditions, sql` and `);

/** Text in which a word begins with the term, or, if it has to be whole, is the term. */
function wordsLike(column: SQL, { text, whole }: Term) {
  const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
  const pattern = [
    /^[\p{L}\p{N}_]/u.test(text) ? '\\m' : '',
    text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'),
    whole && /[\p{L}\p{N}_]$/u.test(text) ? '\\M' : '',
  ].join('');
  // The plain comparison comes first because it is far cheaper and rules out nearly every row.
  return sql`(${column} like ${like} and ${column} ~ ${pattern})`;
}

/**
 * Tickets with all the terms in one subject or message, or in one person on the ticket. Four
 * separate lists, because Postgres can then go through the newest tickets and stop at a full
 * page, however many match.
 */
function having(terms: Term[]) {
  const words = sql.join(
    terms.map(({ text, whole }) =>
      whole
        ? sql`phraseto_tsquery('simple', ${text})`
        : sql`to_tsquery('simple', ${`'${text.replace(/['\\]/g, ' ')}':*`})`,
    ),
    sql` && `,
  );
  const person = sql`lower(coalesce(${customers.name}, '')) || ' ' || ${customers.primaryEmail}`;
  const people = all(terms.map((term) => wordsLike(sql`(${person})`, term)));
  return sql`(${conversations.id} in (
    select ${conversations.id} from ${conversations}
      where ${searchable(conversations.subject)} @@ (${words}))
    or ${conversations.id} in (
    select ${messages.conversationId} from ${messages}
      where ${searchable(messages.bodyText)} @@ (${words}) and ${sentToCustomer})
    or ${conversations.customerId} in (
      select ${customers.id} from ${customers} where ${people})
    or ${conversations.id} in (
    select ${participants.conversationId} from ${participants}
      where ${all(terms.map((term) => wordsLike(sql`${participants.address}`, term)))}
      or ${participants.address} in (
        select ${customers.primaryEmail} from ${customers} where ${people})))`;
}

export function matching(query: string): SQL {
  const groups = parseSearch(query).map((terms) => {
    const wanted = terms.filter((term) => !term.excluded);
    return sql`(${all([
      ...(wanted.length > 0 ? [having(wanted)] : []),
      ...terms.filter((term) => term.excluded).map((term) => sql`not (${having([term])})`),
    ])})`;
  });
  return groups.length > 0 ? sql`(${sql.join(groups, sql` or `)})` : sql`false`;
}
