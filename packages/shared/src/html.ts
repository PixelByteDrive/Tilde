import { convert } from 'html-to-text';
import sanitize from 'sanitize-html';

/** The HTML of a message, whether a stranger or an agent wrote it. */

/**
 * Keeps formatting and links. No scripts, styles, forms or frames, and images lose their
 * source so that opening a ticket never calls out to the sender's server.
 */
export function sanitizeHtml(html: string) {
  return sanitize(html, {
    allowedTags: [
      ...['p', 'br', 'div', 'span', 'a', 'b', 'strong', 'i', 'em', 'u', 's', 'sub', 'sup', 'small'],
      ...['ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'hr', 'img'],
      ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
      ...['table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th'],
    ],
    allowedAttributes: {
      a: ['href', 'title', 'rel', 'target'],
      img: ['alt', 'width', 'height'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
    transformTags: {
      a: sanitize.simpleTransform('a', {
        rel: 'noopener noreferrer nofollow',
        target: '_blank',
      }),
    },
    // Dropped along with their contents, not just their tags.
    nonTextTags: ['script', 'style', 'textarea', 'option', 'title', 'noscript', 'svg', 'math'],
    nestingLimit: 100,
  });
}

/** The plain-text version of sanitized HTML, keeping lists, quotes and where links go. */
export function htmlToText(html: string) {
  return convert(html, {
    wordwrap: false,
    selectors: [
      { selector: 'a', options: { linkBrackets: ['(', ')'], hideLinkHrefIfSameAsText: true } },
      { selector: 'ul', options: { itemPrefix: '- ' } },
      // Keep the case the writer typed.
      ...[1, 2, 3, 4, 5, 6].map((n) => ({ selector: `h${n}`, options: { uppercase: false } })),
    ],
  }).trim();
}
