import { describe, expect, it } from 'vitest';
import { sanitizeHtml as sanitizeEmailHtml } from '@tilde/shared/html';
import { safeFilename } from '@tilde/shared/files';
import { extractContent } from './content';

describe('sanitizeEmailHtml', () => {
  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror="alert(1)">',
    '<img src="https://tracker.example/p.gif" srcset="https://tracker.example/2x.gif 2x">',
    '<a href="javascript:alert(1)">x</a>',
    '<a href="JaVaScRiPt&#58;alert(1)">x</a>',
    '<a href="data:text/html;base64,PHNjcmlwdD4=">x</a>',
    '<a href="//tracker.example/">x</a>',
    '<div style="background:url(https://tracker.example/bg)">x</div>',
    '<style>body { background: url(https://tracker.example/bg) }</style>',
    '<svg><script>alert(1)</script></svg>',
    '<math><mtext><img src=x onerror=alert(1)></mtext></math>',
    '<iframe src="https://tracker.example/"></iframe>',
    '<form action="https://tracker.example/"><input type="password"></form>',
    '<meta http-equiv="refresh" content="0;url=https://tracker.example/">',
    '<body background="https://tracker.example/bg" onload="alert(1)">',
    '<p onmouseover=alert(1) id="app" class="modal">x</p>',
  ])('defuses %s', (hostile) => {
    expect(sanitizeEmailHtml(hostile)).not.toMatch(
      /script|alert|tracker|javascript|data:|style|onerror|onload|onmouseover|class=|id=|<form|<input/i,
    );
  });

  it('keeps formatting and safe links', () => {
    expect(sanitizeEmailHtml('<p><b>Hi</b> <a href="https://example.com/">there</a></p>')).toBe(
      '<p><b>Hi</b> <a href="https://example.com/" rel="noopener noreferrer nofollow" target="_blank">there</a></p>',
    );
  });
});

it('makes filenames safe to show and download', () => {
  expect(safeFilename('../../etc/passwd')).toBe('passwd');
  expect(safeFilename('C:\\temp\\.htaccess')).toBe('htaccess');
  expect(safeFilename('invoice\u202Efdp.exe\r\n')).toBe('invoice fdp.exe');
  expect(safeFilename('a"b<c>.txt')).toBe('a_b_c_.txt');
  expect(safeFilename(`${'x'.repeat(500)}.pdf`)).toMatch(/^x{196}\.pdf$/);
  expect(safeFilename('..')).toBe('attachment');
  expect(safeFilename(undefined)).toBe('attachment');
});

it('reads text out of an HTML only message', async () => {
  const raw = Buffer.from('Content-Type: text/html\r\n\r\n<p>Hello</p><script>steal()</script>');
  const content = await extractContent(raw, false);
  expect(content.text).toBe('Hello');
  expect(content.html).toBe('<p>Hello</p>');
});
