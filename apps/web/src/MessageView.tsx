import type { Message } from '@tilde/shared';

/**
 * Mail is written by strangers. It is sanitized on the server, and shown here in a frame
 * where scripts cannot run and nothing can be loaded from anywhere.
 */
function MailFrame({ html }: { html: string }) {
  const document = `<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <style>body{font:14px system-ui;margin:0;color:#111;background:#fff;padding:8px}</style>${html}`;
  return (
    <iframe
      title="Email body"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={document}
      onLoad={(event) => {
        const frame = event.currentTarget;
        const height = frame.contentDocument?.documentElement.scrollHeight ?? 200;
        frame.style.height = `${Math.min(height, 600)}px`;
      }}
    />
  );
}

const STATE = { queued: 'Waiting to send', sending: 'Sending…', sent: 'Sent', failed: 'Not sent' };

interface Props {
  message: Message;
  author: string;
  onRetry: () => void;
}

export function MessageView({ message, author, onRetry }: Props) {
  return (
    <article className={message.direction}>
      <div className="line muted">
        <span>
          {author}
          {message.direction === 'note' && ' · internal note'}
        </span>
        <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time>
      </div>
      {message.bodyHtml ? (
        <MailFrame html={message.bodyHtml} />
      ) : (
        <div className="text">{message.bodyText}</div>
      )}
      {message.attachments.map((file) => (
        <a key={file.id} className="file" href={`/api/attachments/${file.id}`} download>
          {file.filename} ({Math.ceil(file.size / 1024)} KB)
        </a>
      ))}
      {message.sentStatus && (
        <div className={`state ${message.sentStatus}`}>
          {STATE[message.sentStatus]}
          {message.sentStatus === 'failed' && <button onClick={onRetry}>Send again</button>}
        </div>
      )}
    </article>
  );
}
