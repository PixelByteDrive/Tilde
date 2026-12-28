import { strings } from '@tilde/shared/strings';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { api, useChange } from './api';
import { useMessageEditor } from './editor';
import { useMe } from './me';
import { Problem } from './Problem';
import { RichText } from './RichText';
import { PageTitle } from './Settings';

const words = strings.signature;

function SignatureForm({ saved }: { saved: string }) {
  const [changed, setChanged] = useState(false);
  const editor = useMessageEditor({
    label: words.title,
    // Only to begin with: what is typed is not replaced when this is fetched again.
    content: saved,
    onChange: () => setChanged(true),
    onSubmit: () => save.mutate(),
  });
  const save = useChange(async () => {
    // As lines of one paragraph, because mail apps leave a gap between paragraphs.
    const html = editor.getHTML().replaceAll('</p><p>', '<br>');
    const { signature } = await api<{ signature: string | null }>(
      '/me',
      { signature: html },
      'PATCH',
    );
    setChanged(false);
    toast.success(signature ? words.saved : words.removed);
  });
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <RichText editor={editor} />
      <p className="text-sm text-muted-foreground">{words.hint}</p>
      <Problem error={save.error} />
      <Button
        type="submit"
        size="sm"
        className="justify-self-start"
        disabled={save.isPending || !changed}
      >
        {save.isPending && <Spinner data-icon="inline-start" />}
        {strings.common.save}
      </Button>
    </form>
  );
}

/** Everyone's own page in settings. */
export function SignaturePage() {
  const me = useMe();
  return (
    <div className="grid gap-5">
      <PageTitle title={words.title}>{words.intro}</PageTitle>
      {me.data ? (
        <SignatureForm saved={me.data.agent.signature ?? ''} />
      ) : (
        <Skeleton className="h-40" />
      )}
    </div>
  );
}
