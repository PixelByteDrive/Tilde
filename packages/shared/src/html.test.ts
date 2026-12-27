import { describe, expect, it } from 'vitest';
import { htmlToText, sanitizeHtml } from './html';

describe('htmlToText', () => {
  it('keeps what formatting means for someone reading plain text', () => {
    const html = sanitizeHtml(
      '<p>Hi <strong>Ada</strong>,</p><ul><li><p>one</p></li><li><p>two</p></li></ul>' +
        '<blockquote><p>you wrote</p></blockquote>' +
        '<p>See <a href="https://example.com/help">the guide</a></p>',
    );
    const text = htmlToText(html);
    expect(text).toContain('Hi Ada,');
    expect(text).toMatch(/- one\n+- two/);
    expect(text).toContain('> you wrote');
    expect(text).toContain('the guide (https://example.com/help)');
  });

  it('is empty for an empty editor', () => {
    expect(htmlToText(sanitizeHtml('<p></p><p> </p>'))).toBe('');
  });

  it('keeps scripts and unsafe links out', () => {
    const html = sanitizeHtml(
      '<p onclick="x()">a<a href="javascript:x()">b</a></p><script>c</script>',
    );
    expect(html).not.toMatch(/onclick|javascript|script/);
  });
});
