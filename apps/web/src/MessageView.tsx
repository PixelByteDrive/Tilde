import type { Message } from '@tilde/shared';
import { cn } from 'cn';
import { FileIcon } from 'lucide-react';
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from '@/components/ui/attachment';
import { Button } from '@/components/ui/button';
import { ContextMenuGroup, ContextMenuItem } from '@/components/ui/context-menu';
import { strings } from '@tilde/shared/strings';
import { Clamp } from './Clamp';
import { copy } from './lib/copy';
import { MailFrame } from './MailFrame';
import { RightClick } from './RightClick';

interface Props {
  message: Message;
  onRetry: () => void;
  /** Left out where the message cannot leave the ticket. */
  onSplit?: () => void;
}

const LOOK = {
  inbound: 'bg-background',
  outbound: 'ml-[8%] bg-card',
  note: 'bg-note',
};

export function MessageView({ message, onRetry, onSplit }: Props) {
  const failed = message.sentStatus === 'failed';
  const { author } = message;
  return (
    <RightClick
      menu={
        <ContextMenuGroup>
          <ContextMenuItem
            disabled={!message.bodyText}
            onSelect={() => void copy(message.bodyText)}
          >
            {strings.copy.text}
          </ContextMenuItem>
          {failed && (
            <ContextMenuItem onSelect={onRetry}>{strings.message.sendAgain}</ContextMenuItem>
          )}
          {onSplit && <ContextMenuItem onSelect={onSplit}>{strings.ticket.split}</ContextMenuItem>}
        </ContextMenuGroup>
      }
    >
      <article
        data-direction={message.direction}
        className={cn(
          'grid gap-1 rounded-xl border px-3 py-2.5 text-sm leading-[1.45]',
          LOOK[message.direction],
        )}
      >
        <div className="flex justify-between gap-2 text-[12.5px] text-muted-foreground">
          <span className="wrap-anywhere">
            {author?.name ?? author?.email ?? strings.ticket.unknownAuthor}
            {/* Several people can write on one ticket, and anyone can choose a name. */}
            {message.direction === 'inbound' && author?.name && (
              <span className="font-light"> ({author.email})</span>
            )}
            {message.direction === 'note' && ` · ${strings.message.internalNote}`}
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
        {message.attachments.length > 0 && (
          <AttachmentGroup>
            {message.attachments.map((file) => (
              <Attachment key={file.id} size="sm">
                <AttachmentMedia>
                  <FileIcon />
                </AttachmentMedia>
                <AttachmentContent>
                  <AttachmentTitle>{file.filename}</AttachmentTitle>
                  <AttachmentDescription>
                    {strings.message.size(Math.ceil(file.size / 1024))}
                  </AttachmentDescription>
                </AttachmentContent>
                <AttachmentTrigger asChild>
                  <a
                    href={`/api/attachments/${file.id}`}
                    download
                    aria-label={strings.message.download(file.filename)}
                  />
                </AttachmentTrigger>
              </Attachment>
            ))}
          </AttachmentGroup>
        )}
        {message.sentStatus && (
          <div className="flex items-center justify-end gap-2">
            <span className={cn('text-xs text-muted-foreground', failed && 'text-destructive')}>
              {strings.message.state[message.sentStatus]}
            </span>
            {failed && (
              <Button variant="outline" size="xs" onClick={onRetry}>
                {strings.message.sendAgain}
              </Button>
            )}
          </div>
        )}
      </article>
    </RightClick>
  );
}
