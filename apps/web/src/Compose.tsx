import { useQuery } from '@tanstack/react-query';
import type { Mailbox } from '@tilde/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Spinner } from '@/components/ui/spinner';
import { strings } from '@tilde/shared/strings';
import { api, useChange } from './api';
import { useDraft } from './drafts';
import { DropZone } from './Files';
import { Problem } from './Problem';
import { RecipientFields } from './RecipientFields';
import { complete, recipients } from './recipients';
import { canSend, WritingActions, WritingBox } from './Writing';

/**
 * Writes to people who have not written in, which starts a ticket. `id` names the draft, which
 * stays when this is closed.
 */
export function Compose({ id, onClose: close }: { id: string; onClose: () => void }) {
  const { draft, state } = useDraft({ id });
  const { subject, mailboxId, forwardOf } = state.body;
  function onClose() {
    // Something to send on that nobody touched is not worth keeping.
    if (draft.untouched) draft.drop();
    close();
  }
  const mailboxes = useQuery({
    queryKey: ['mailboxes'],
    queryFn: () => api<{ items: Mailbox[] }>('/mailboxes'),
    refetchInterval: false,
  });
  const from = mailboxId ?? mailboxes.data?.items[0]?.id;
  const people = state.body.recipients ?? recipients();
  const addresses = complete(people);

  const send = useChange(async () => {
    const created = await draft.send(({ body, draftVersion, requestId }) =>
      api<{ id: number }>('/conversations', {
        ...addresses,
        subject: body.subject,
        html: body.html,
        uploadIds: body.files.map((file) => file.id),
        signature: !body.leaveOutSignature,
        mailboxId: from,
        forwardOf: body.forwardOf ?? undefined,
        draftVersion,
        requestId,
      }),
    );
    location.hash = String(created.id);
    onClose();
  });
  const ready = addresses && subject.trim() !== '' && canSend(state);
  function submit() {
    if (ready) send.mutate();
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="gap-3 p-4 sm:max-w-xl" aria-describedby={undefined}>
        <DropZone draft={draft}>
          <DialogHeader className="mb-3">
            <DialogTitle>{forwardOf ? strings.forward.title : strings.compose.title}</DialogTitle>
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
                    onChange={(event) => draft.change({ mailboxId: Number(event.target.value) })}
                  >
                    {mailboxes.data!.items.map((mailbox) => (
                      <NativeSelectOption key={mailbox.id} value={mailbox.id}>
                        {mailbox.address}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
              )}
              <RecipientFields
                key={state.epoch}
                value={people}
                onChange={(next) => draft.change({ recipients: next })}
                autoFocus
              />
              <Field>
                <FieldLabel htmlFor="subject">{strings.compose.subject}</FieldLabel>
                <Input
                  id="subject"
                  value={subject}
                  maxLength={500}
                  onChange={(event) => draft.change({ subject: event.target.value })}
                />
              </Field>
              <WritingBox
                draft={draft}
                state={state}
                label={strings.composer.message}
                signed
                onSubmit={submit}
              />
              <Problem error={send.error} />
              <WritingActions draft={draft} state={state} onDiscard={onClose}>
                <Button type="submit" size="sm" disabled={!ready}>
                  {send.isPending && <Spinner data-icon="inline-start" />}
                  {strings.common.send}
                </Button>
              </WritingActions>
            </FieldGroup>
          </form>
        </DropZone>
      </DialogContent>
    </Dialog>
  );
}
