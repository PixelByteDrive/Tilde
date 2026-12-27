import { useRef, useSyncExternalStore } from 'react';

const scheme = matchMedia('(prefers-color-scheme: dark)');
const watch = (changed: () => void) => {
  scheme.addEventListener('change', changed);
  return () => scheme.removeEventListener('change', changed);
};

/**
 * Mail is written by strangers. It is sanitized on the server, and shown here in a frame
 * where scripts cannot run and nothing can be loaded from anywhere. Sanitizing leaves no
 * colours of its own, so the text can follow the theme.
 */
export function MailFrame({ html }: { html: string }) {
  const dark = useSyncExternalStore(watch, () => scheme.matches);
  const frame = useRef<HTMLIFrameElement>(null);
  const document = `<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <style>
      :root{color-scheme:${dark ? 'dark' : 'light'}}
      body{font:14px/1.45 system-ui;margin:0;color:${dark ? '#fafafa' : '#0a0a0a'};overflow-wrap:anywhere}
      p{margin:0 0 .6em} p:last-child{margin:0} ul,ol{margin:.4em 0;padding-left:1.4em} li p{margin:0}
      blockquote{margin:.4em 0;padding-left:.8em;border-left:3px solid #8886}
      a{color:${dark ? '#93c5fd' : '#1d4ed8'}}
    </style>${html}`;
  return (
    <iframe
      ref={frame}
      title="Email body"
      className="h-6 w-full border-0"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={document}
      onLoad={() => {
        // The body's height, because the document is never shorter than the frame itself.
        const height = frame.current?.contentDocument?.body.scrollHeight ?? 200;
        frame.current!.style.height = `${Math.min(height, 600)}px`;
      }}
    />
  );
}
