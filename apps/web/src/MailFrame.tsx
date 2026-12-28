import { useEffect, useRef } from 'react';
import { strings } from '@tilde/shared/strings';
import { hasSelection } from './RightClick';

/**
 * A right-click in a frame stays in it, so it is repeated on the frame itself, where the page
 * can answer with its own menu. As outside, links and selected text keep the browser's.
 */
function passOnRightClicks(frame: HTMLIFrameElement, body: HTMLElement) {
  let selected = false;
  body.ownerDocument.addEventListener('pointerdown', (event) => {
    selected = hasSelection(event.target as Node);
  });
  body.ownerDocument.addEventListener('contextmenu', (event) => {
    const target = event.target as Element;
    if (selected || target.closest('a')) return;
    const { left, top } = frame.getBoundingClientRect();
    const repeated = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: left + event.clientX,
      clientY: top + event.clientY,
    });
    // False when the page has opened a menu.
    if (frame.dispatchEvent(repeated)) return;
    event.preventDefault();
    if (hasSelection(target)) body.ownerDocument.getSelection()?.removeAllRanges();
  });
}

/**
 * Mail is written by strangers. It is sanitized on the server, and shown here in a frame
 * where scripts cannot run and nothing can be loaded from anywhere. Sanitizing leaves no
 * colours of its own, so the text can follow the theme. The frame does that by itself, so a
 * change of theme does not load it again.
 */
export function MailFrame({
  html,
  title = strings.message.emailBody,
}: {
  html: string;
  title?: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const observer = useRef<ResizeObserver>(null);
  useEffect(() => () => observer.current?.disconnect(), []);
  const document = `<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <style>
      :root{color-scheme:light dark}
      body{font:14px/1.45 system-ui;margin:0;color:#0a0a0a;overflow-wrap:anywhere}
      p{margin:0 0 .6em} p:last-child{margin:0} ul,ol{margin:.4em 0;padding-left:1.4em} li p{margin:0}
      blockquote{margin:.4em 0;padding-left:.8em;border-left:3px solid #8886}
      a{color:#1d4ed8}
      @media (prefers-color-scheme:dark){body{color:#fafafa} a{color:#93c5fd}}
    </style>${html}`;
  return (
    <iframe
      ref={frame}
      title={title}
      className="block h-6 w-full border-0"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={document}
      onLoad={() => {
        // The body's height, because the document is never shorter than the frame itself.
        // It changes when the column is resized and the text wraps differently.
        const body = frame.current?.contentDocument?.body;
        if (!frame.current || !body) return;
        passOnRightClicks(frame.current, body);
        observer.current?.disconnect();
        observer.current = new ResizeObserver(() => {
          if (frame.current) frame.current.style.height = `${body.scrollHeight}px`;
        });
        observer.current.observe(body);
      }}
    />
  );
}
