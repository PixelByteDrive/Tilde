import type { Message } from '@tilde/shared';
import { cn } from 'cn';
import { EllipsisIcon, FileIcon } from 'lucide-react';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { strings } from '@tilde/shared/strings';
import { Clamp } from './Clamp';
import { copy } from './lib/copy';
import { MailFrame } from './MailFrame';
import { PersonLink } from './PersonLink';
import { RightClick } from './RightClick';

interface Props {
  message: Message;
  /** Left out when the person may not send mail. */
  onRetry?: () => void;
  /** Left out where the message cannot leave the ticket. */
  onSplit?: () => void;
  /** Left out for what stays with the team. */
  onForward?: () => void;
  /** For a suggested reply. Left out when the person may not send mail. */
  onApprove?: () => void;
  onDiscard?: () => void;
}

const LOOK = {
  inbound: 'bg-background',
  outbound: 'ml-[8%] bg-card',
  note: 'bg-note',
};

export function MessageView(props: Props) {
  const { message, onRetry, onSplit, onForward, onApprove, onDiscard } = props;
  const failed = message.sentStatus === 'failed';
  const suggested = message.sentStatus === 'draft';
  const actions = [
    {
      label: strings.copy.text,
      run: () => void copy(message.bodyText),
      disabled: !message.bodyText,
    },
    onForward && { label: strings.forward.message, run: onForward },
    failed && onRetry && { label: strings.message.sendAgain, run: onRetry },
    onSplit && { label: strings.ticket.split, run: onSplit },
  ].filter((action) => !!action);
  const { author } = message;
  const label = suggested
    ? strings.message.suggested
    : (author?.name ?? author?.email ?? strings.ticket.unknownAuthor);
  const who =
    author && message.direction === 'inbound' && message.authorCustomerId !== null ? (
      <PersonLink kind="customer" id={message.authorCustomerId}>
        {label}
      </PersonLink>
    ) : author && message.authorAgentId !== null ? (
      <PersonLink kind="agent" id={message.authorAgentId}>
        {label}
      </PersonLink>
    ) : (
      label
    );
  return (
    <RightClick
      menu={
        <ContextMenuGroup>
          {actions.map(({ label, run, disabled }) => (
            <ContextMenuItem key={label} disabled={disabled} onSelect={run}>
              {label}
            </ContextMenuItem>
          ))}
        </ContextMenuGroup>
      }
    >
      <article
        data-direction={message.direction}
        className={cn(
          'grid gap-1 rounded-xl border px-3 py-2.5 text-sm leading-[1.45]',
          LOOK[message.direction],
          suggested && 'border-dashed',
        )}
      >
        <div className="flex justify-between gap-2 text-[12.5px] text-muted-foreground">
          <span className="wrap-anywhere">
            {who}
            {/* Several people can write on one ticket, and anyone can choose a name. */}
            {message.direction === 'inbound' && author?.name && (
              <span className="font-light"> ({author.email})</span>
            )}
            {message.direction === 'note' && ` · ${strings.message.internalNote}`}
          </span>
          <span className="flex shrink-0 items-start gap-1">
            <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time>
            {/* The same menu for the keyboard, and for a phone, where a long press selects text. */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  quiet
                  className="-my-1 -mr-1"
                  aria-label={strings.message.actions}
                >
                  <EllipsisIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-auto min-w-44">
                <DropdownMenuGroup>
                  {actions.map(({ label, run, disabled }) => (
                    <DropdownMenuItem key={label} disabled={disabled} onSelect={run}>
                      {label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
        </div>
        <Clamp>
          {message.bodyHtml ? (
            <MailFrame html={message.bodyHtml} />
          ) : (
            <div className="break-words whitespace-pre-wrap">{message.bodyText}</div>
          )}
        </Clamp>
        {message.attachments.length > 0 && (
          <AttachmentGroup aria-label={strings.files.attached} role="group">
            {message.attachments.map((file) => (
              <Attachment key={file.id} size="sm">
                <AttachmentMedia>
                  <FileIcon />
                </AttachmentMedia>
                <AttachmentContent>
                  <AttachmentTitle>{file.filename}</AttachmentTitle>
                  <AttachmentDescription>{strings.files.size(file.size)}</AttachmentDescription>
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
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className={cn('text-xs text-muted-foreground', failed && 'text-destructive')}>
              {strings.message.state[message.sentStatus]}
            </span>
            {suggested && onDiscard && (
              <Button variant="ghost" size="xs" onClick={onDiscard}>
                {strings.message.discard}
              </Button>
            )}
            {suggested && onApprove && (
              <Button size="xs" onClick={onApprove}>
                {strings.message.approve}
              </Button>
            )}
            {failed && onRetry && (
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
