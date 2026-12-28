import { useQuery } from '@tanstack/react-query';
import type { Mailbox, Receiving } from '@tilde/shared';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api } from './api';
import { Service } from './Integrations';
import { Problem } from './Problem';

const STATES: Record<Receiving['state'], { name: string; detail: string }> = {
  ready: { name: 'Ready to receive', detail: 'can receive mail' },
  waiting: { name: 'One step left', detail: 'is saved, but cannot receive yet' },
  disabled: { name: 'Turn on receiving', detail: 'is saved, but cannot receive yet' },
  missing: { name: 'Add the domain to Resend', detail: 'is saved, but cannot send or receive yet' },
};

function explain({ state, domain }: Receiving) {
  if (state === 'ready') return 'The DNS record is in place. There is nothing left to do.';
  if (state === 'missing')
    return `${domain} is not in this Resend account. Add and verify it in Resend, turn on receiving, then check again here.`;
  if (state === 'disabled')
    return `Receiving is off for ${domain}. Turn it on for the domain in Resend, then check again here for the DNS record to add.`;
  return "Add this record where your domain's DNS is managed. If the domain already receives mail somewhere else, use a subdomain so that mail keeps arriving there.";
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success('Copied');
  } catch {
    toast.error('Could not copy', { description: 'Select the mail server and copy it instead.' });
  }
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
        name={receiving ? STATES[receiving.state].name : 'DNS record'}
        detail={`${address ?? 'This mailbox'} ${receiving ? STATES[receiving.state].detail : ''}`}
      />
      {check.isPending && <Spinner />}
      {receiving && <p className="text-sm">{explain(receiving)}</p>}
      {record && (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Type</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Mail server</TableHead>
                <TableHead>Priority</TableHead>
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
        <p className="text-sm text-muted-foreground">
          Waiting for the record. DNS changes can take a few minutes. You can leave this page.
        </p>
      )}
      <Problem error={check.error} />
      <div className="flex flex-wrap gap-2">
        {receiving?.state !== 'ready' && (
          <Button size="sm" disabled={check.isFetching} onClick={() => void check.refetch()}>
            {check.isFetching && <Spinner data-icon="inline-start" />}
            Check again
          </Button>
        )}
        {record && (
          <Button variant="outline" size="sm" onClick={() => void copy(record.value)}>
            Copy mail server
          </Button>
        )}
        <Button variant="ghost" size="sm" asChild>
          <a href="#settings/integrations">Back to integrations</a>
        </Button>
      </div>
    </div>
  );
}
