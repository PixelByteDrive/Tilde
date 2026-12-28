import type { Conversation, Message } from '@tilde/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { strings } from '@tilde/shared/strings';
import { api } from './api';
import { Ask } from './Ask';

const words = strings.split;

/** Moves some of a ticket's messages to a new ticket. `first` is chosen to begin with. */
export function SplitTicket({
  ticket,
  messages,
  first,
  onClose,
}: {
  ticket: Conversation;
  messages: Message[];
  first?: number;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState(first ? [first] : []);
  const onlyOneLeft = chosen.length >= messages.length - 1;
  return (
    <Ask
      title={words.title}
      description={words.description}
      submit={words.submit}
      className="sm:max-w-lg"
      ready={chosen.length > 0}
      work={async ({ subject }) => {
        const body = { messageIds: chosen, subject };
        const { id } = await api<{ id: number }>(`/conversations/${ticket.id}/split`, body);
        toast.success(words.done);
        location.hash = String(id);
      }}
      onClose={onClose}
    >
      <Field>
        <FieldLabel htmlFor="split-subject">{words.subject}</FieldLabel>
        <Input
          id="split-subject"
          name="subject"
          defaultValue={ticket.subject}
          maxLength={500}
          autoComplete="off"
          required
        />
      </Field>
      <FieldSet className="gap-2">
        <FieldLegend variant="label">{words.messages}</FieldLegend>
        <FieldDescription id="split-hint">{words.oneStays}</FieldDescription>
        <div className="-m-1 grid max-h-72 gap-2 overflow-y-auto p-1">
          {messages.map((message) => {
            const checked = chosen.includes(message.id);
            const id = `split-${message.id}`;
            return (
              <FieldLabel key={message.id} htmlFor={id}>
                <Field orientation="horizontal" data-disabled={!checked && onlyOneLeft}>
                  <Checkbox
                    id={id}
                    checked={checked}
                    disabled={!checked && onlyOneLeft}
                    aria-describedby="split-hint"
                    onCheckedChange={() =>
                      setChosen(
                        checked ? chosen.filter((c) => c !== message.id) : [...chosen, message.id],
                      )
                    }
                  />
                  <FieldContent className="min-w-0">
                    <FieldTitle className="wrap-anywhere">
                      {message.author?.name ??
                        message.author?.email ??
                        strings.ticket.unknownAuthor}
                      {message.direction === 'note' && ` · ${strings.message.internalNote}`}
                    </FieldTitle>
                    <FieldDescription className="line-clamp-2 text-xs wrap-anywhere">
                      {new Date(message.createdAt).toLocaleString()} · {message.bodyText}
                    </FieldDescription>
                  </FieldContent>
                </Field>
              </FieldLabel>
            );
          })}
        </div>
      </FieldSet>
    </Ask>
  );
}
