import type { Message } from '@tilde/shared';
import { Button } from '@/components/ui/button';
import { Clamp } from './Clamp';
import { MailFrame } from './MailFrame';

const STATE = { queued: 'Waiting to send', sending: 'Sending…', sent: 'Sent', failed: 'Not sent' };

interface Props {
  message: Message;
  author: string;
  onRetry: () => void;
}

const LOOK = {
  inbound: 'bg-card',
  outbound: 'ml-[8%] bg-muted/50',
  note: 'border-amber-500/30 bg-amber-500/10',
};

export function MessageView({ message, author, onRetry }: Props) {
  const failed = message.sentStatus === 'failed';
  return (
    <article
      data-direction={message.direction}
      className={`grid gap-2 rounded-xl border p-3 text-sm ${LOOK[message.direction]}`}
    >
      <div className="flex justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {author}
          {message.direction === 'note' && ' · internal note'}
        </span>
        <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time>
      </div>
      <Clamp>
        {message.bodyHtml ? (
          <MailFrame html={message.bodyHtml} />
        ) : (
          <div className="break-words whitespace-pre-wrap">{message.bodyText}</div>
        )}
      </Clamp>
      {message.attachments.map((file) => (
        <a
          key={file.id}
          className="underline underline-offset-4"
          href={`/api/attachments/${file.id}`}
          download
        >
          {file.filename} ({Math.ceil(file.size / 1024)} KB)
        </a>
      ))}
      {message.sentStatus && (
        <div
          className={`flex items-center justify-end gap-2 text-xs ${
            failed ? 'text-destructive' : 'text-muted-foreground'
          }`}
        >
          <span>{STATE[message.sentStatus]}</span>
          {failed && (
            <Button variant="outline" size="xs" onClick={onRetry}>
              Send again
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
