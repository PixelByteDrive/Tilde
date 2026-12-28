import { useQuery } from '@tanstack/react-query';
import type { Mailbox, Receiving } from '@tilde/shared';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { strings } from '@tilde/shared/strings';
import { api, useChange } from './api';
import { Service } from './Integrations';
import { Problem } from './Problem';

function explain({ state, domain }: Receiving) {
  if (state === 'ready') return strings.receiving.ready;
  if (state === 'missing') return strings.receiving.missing(domain);
  if (state === 'disabled') return strings.receiving.disabled(domain);
  return strings.receiving.waiting;
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(strings.receiving.copied);
  } catch {
    toast.error(strings.receiving.copyFailed, { description: strings.receiving.copyByHand });
  }
}

/** Where Resend can say that mail has arrived, so that nobody waits for the next check. */
function InstantDelivery({ mailboxId, saved }: { mailboxId: number; saved: boolean }) {
  const url = `${location.origin}/api/inbound/resend/${mailboxId}`;
  const save = useChange(async (form: HTMLFormElement) => {
    const secret = new FormData(form).get('secret');
    await api(`/mailboxes/${mailboxId}/webhook`, { secret }, 'PUT');
    form.reset();
    toast.success(strings.receiving.instant.saved);
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(event.currentTarget);
      }}
    >
      <FieldGroup className="gap-4">
        <div className="grid gap-1">
          <h3 className="text-sm font-medium">{strings.receiving.instant.title}</h3>
          <FieldDescription>
            {saved ? strings.receiving.instant.on : strings.receiving.instant.off}
          </FieldDescription>
        </div>
        <Field>
          <FieldLabel htmlFor="webhook-url">{strings.receiving.instant.url}</FieldLabel>
          <Input id="webhook-url" value={url} readOnly onFocus={(event) => event.target.select()} />
        </Field>
        <Field>
          <FieldLabel htmlFor="secret">
            {saved ? strings.receiving.instant.replace : strings.receiving.instant.secret}
          </FieldLabel>
          <Input id="secret" name="secret" type="password" autoComplete="off" required />
        </Field>
        <Problem error={save.error} />
        <Button
          type="submit"
          variant="outline"
          size="sm"
          className="w-fit"
          disabled={save.isPending}
        >
          {save.isPending && <Spinner data-icon="inline-start" />}
          {strings.receiving.instant.save}
        </Button>
      </FieldGroup>
    </form>
  );
}

/** The DNS record a Resend mailbox needs before mail can reach it. */
export function ReceivingSetup({ mailboxId }: { mailboxId: number }) {
  const mailboxes = useQuery({
    queryKey: ['mailboxes'],
    queryFn: () => api<{ items: Mailbox[] }>('/mailboxes'),
  });
  const check = useQuery({
    queryKey: ['receiving', mailboxId],
    queryFn: () => api<Receiving>(`/mailboxes/${mailboxId}/receiving`),
    refetchInterval: 30_000,
  });
  const address = mailboxes.data?.items.find((m) => m.id === mailboxId)?.address;
  const receiving = check.data;
  const record = receiving?.record;

  return (
    <div className="grid gap-5">
      <Service
        variant="plain"
        type="resend"
        name={
          receiving
            ? strings.receiving.states[receiving.state].name
            : strings.integrations.dnsRecord
        }
        detail={strings.receiving.summary(
          address ?? strings.receiving.thisMailbox,
          receiving ? strings.receiving.states[receiving.state].detail : '',
        )}
      />
      {check.isPending && <Spinner />}
      {receiving && <p className="text-sm">{explain(receiving)}</p>}
      {record && (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{strings.receiving.type}</TableHead>
                <TableHead>{strings.common.name}</TableHead>
                <TableHead>{strings.receiving.mailServer}</TableHead>
                <TableHead>{strings.receiving.priority}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>MX</TableCell>
                <TableCell>{record.name}</TableCell>
                <TableCell>{record.value}</TableCell>
                <TableCell>{record.priority}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      )}
      {receiving?.state === 'waiting' && (
        <p className="text-sm text-muted-foreground">{strings.receiving.pending}</p>
      )}
      <Problem error={check.error} />
      {receiving && <InstantDelivery mailboxId={mailboxId} saved={receiving.webhook} />}
      <div className="flex flex-wrap gap-2">
        {receiving?.state !== 'ready' && (
          <Button size="sm" disabled={check.isFetching} onClick={() => void check.refetch()}>
            {check.isFetching && <Spinner data-icon="inline-start" />}
            {strings.receiving.checkAgain}
          </Button>
        )}
        {record && (
          <Button variant="outline" size="sm" onClick={() => void copy(record.value)}>
            {strings.receiving.copy}
          </Button>
        )}
        <Button variant="ghost" size="sm" asChild>
          <a href="#settings/integrations">{strings.receiving.back}</a>
        </Button>
      </div>
    </div>
  );
}
