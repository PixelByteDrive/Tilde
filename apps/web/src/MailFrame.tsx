import { useEffect, useRef } from 'react';
import { strings } from '@tilde/shared/strings';

/**
 * Mail is written by strangers. It is sanitized on the server, and shown here in a frame
 * where scripts cannot run and nothing can be loaded from anywhere. Sanitizing leaves no
 * colours of its own, so the text can follow the theme.
 */
export function MailFrame({ html }: { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const observer = useRef<ResizeObserver>(null);
  useEffect(() => () => observer.current?.disconnect(), []);
  const document = `<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <style>
      :root{color-scheme:dark}
      body{font:14px/1.45 system-ui;margin:0;color:#fafafa;overflow-wrap:anywhere}
      p{margin:0 0 .6em} p:last-child{margin:0} ul,ol{margin:.4em 0;padding-left:1.4em} li p{margin:0}
      blockquote{margin:.4em 0;padding-left:.8em;border-left:3px solid #8886}
      a{color:#93c5fd}
    </style>${html}`;
  return (
    <iframe
      ref={frame}
      title={strings.message.emailBody}
      className="block h-6 w-full border-0"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={document}
      onLoad={() => {
        // The body's height, because the document is never shorter than the frame itself.
        // It changes when the column is resized and the text wraps differently.
        const body = frame.current?.contentDocument?.body;
        if (!body) return;
        observer.current?.disconnect();
        observer.current = new ResizeObserver(() => {
          if (frame.current) frame.current.style.height = `${body.scrollHeight}px`;
        });
        observer.current.observe(body);
      }}
    />
  );
}
