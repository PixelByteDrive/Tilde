import { useQuery } from '@tanstack/react-query';
import type { Mailbox } from '@tilde/shared';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Spinner } from '@/components/ui/spinner';
import { strings } from '@tilde/shared/strings';
import { api, useChange } from './api';
import { requestKey, useMessageEditor } from './editor';
import { Problem } from './Problem';
import { RichText } from './RichText';

/** Writes to someone who has not written in, which starts a ticket. */
export function Compose({ onClose }: { onClose: () => void }) {
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [mailboxId, setMailboxId] = useState<number>();
  const request = useRef(requestKey());
  const mailboxes = useQuery({
    queryKey: ['mailboxes'],
    queryFn: () => api<{ items: Mailbox[] }>('/mailboxes'),
    refetchInterval: false,
  });
  const from = mailboxId ?? mailboxes.data?.items[0]?.id;
  const { editor, empty } = useMessageEditor({
    label: strings.composer.message,
    onSubmit: () => submit(),
  });

  const send = useChange(async () => {
    const { id } = await api<{ id: number }>('/conversations', {
      to,
      subject,
      html: editor.getHTML(),
      mailboxId: from,
      requestId: request.current,
    });
    location.hash = String(id);
    onClose();
  });
  const ready = !empty && to.includes('@') && subject.trim() !== '' && !send.isPending;
  function submit() {
    if (ready) send.mutate();
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="gap-3 p-4 sm:max-w-xl" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{strings.compose.title}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <FieldGroup className="gap-4">
            {(mailboxes.data?.items.length ?? 0) > 1 && (
              <Field>
                <FieldLabel htmlFor="from">{strings.compose.from}</FieldLabel>
                <NativeSelect
                  id="from"
                  value={from}
                  onChange={(event) => setMailboxId(Number(event.target.value))}
                >
                  {mailboxes.data!.items.map((mailbox) => (
                    <NativeSelectOption key={mailbox.id} value={mailbox.id}>
                      {mailbox.address}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="to">{strings.compose.to}</FieldLabel>
              <Input
                id="to"
                type="email"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                autoFocus
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="subject">{strings.compose.subject}</FieldLabel>
              <Input
                id="subject"
                value={subject}
                maxLength={500}
                onChange={(event) => setSubject(event.target.value)}
              />
            </Field>
            <Field>
              <RichText editor={editor} />
            </Field>
            <Problem error={send.error} />
            <Button type="submit" size="sm" className="self-start" disabled={!ready}>
              {send.isPending && <Spinner data-icon="inline-start" />}
              {strings.common.send}
            </Button>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}
