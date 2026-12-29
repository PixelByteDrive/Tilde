import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { strings } from '@tilde/shared/strings';
import { api } from './api';
import { Service } from './Integrations';
import { copy } from './lib/copy';
import { Problem } from './Problem';

/** Where Postmark has to send mail for a mailbox to receive any. */
export function PostmarkSetup({ mailboxId }: { mailboxId: number }) {
  const webhook = useQuery({
    queryKey: ['webhook', mailboxId],
    queryFn: () => api<{ url: string }>(`/mailboxes/${mailboxId}/webhook`),
  });
  const url = webhook.data?.url;
  return (
    <div className="grid gap-5">
      <Service
        variant="plain"
        type="postmark"
        name={strings.postmarkSetup.title}
        detail={strings.postmarkSetup.secret}
      />
      <p className="text-sm">{strings.postmarkSetup.intro}</p>
      {webhook.isPending && <Spinner />}
      <Problem error={webhook.error} />
      {url && (
        <Field>
          <FieldLabel htmlFor="webhook-url">{strings.postmarkSetup.url}</FieldLabel>
          <Input id="webhook-url" value={url} readOnly onFocus={(event) => event.target.select()} />
          <FieldDescription>{strings.postmarkSetup.secret}</FieldDescription>
        </Field>
      )}
      <div className="flex gap-2">
        {url && (
          <Button size="sm" onClick={() => void copy(url)}>
            {strings.postmarkSetup.copy}
          </Button>
        )}
        <Button variant="ghost" size="sm" asChild>
          <a href="#settings/integrations">{strings.receiving.back}</a>
        </Button>
      </div>
    </div>
  );
}
