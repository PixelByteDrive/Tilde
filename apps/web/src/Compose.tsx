import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { api, useChange } from './api';
import { requestKey, useMessageEditor } from './editor';
import { RichText } from './RichText';

/** Writes to someone who has not written in, which starts a ticket. */
export function Compose({ onClose }: { onClose: () => void }) {
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [mailboxId, setMailboxId] = useState<number>();
  const request = useRef(requestKey());
  const mailboxes = useQuery({
    queryKey: ['mailboxes'],
    queryFn: () => api<{ items: { id: number; address: string }[] }>('/mailboxes'),
    refetchInterval: false,
  });
  const from = mailboxId ?? mailboxes.data?.items[0]?.id;
  const { editor, empty } = useMessageEditor({ label: 'Message', onSubmit: () => submit() });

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
      <DialogContent className="sm:max-w-xl" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>New message</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {(mailboxes.data?.items.length ?? 0) > 1 && (
            <div className="grid gap-1.5">
              <Label htmlFor="from">From</Label>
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
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="to">To</Label>
            <Input
              id="to"
              type="email"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              autoFocus
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="subject">Subject</Label>
            <Input
              id="subject"
              value={subject}
              maxLength={500}
              onChange={(event) => setSubject(event.target.value)}
            />
          </div>
          <RichText editor={editor} />
          <div className="flex items-center gap-3">
            <Button type="submit" size="sm" disabled={!ready}>
              Send
            </Button>
            {send.error && <span className="text-sm text-destructive">{send.error.message}</span>}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
