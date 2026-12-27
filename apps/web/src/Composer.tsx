import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useShortcuts } from '@/lib/keys';
import { api, useChange } from './api';
import { ShortcutMenu } from './ShortcutMenu';

type Mode = 'reply' | 'note';

/** Unsent text, per ticket, so that moving around loses nothing and crosses nothing over. */
const drafts = new Map<string, string>();

/** Unlike randomUUID, this also works on a plain http address. */
const requestKey = () => crypto.getRandomValues(new Uint32Array(4)).join('-');

export function Composer({ id, to }: { id: number; to: string }) {
  const [mode, setMode] = useState<Mode>('reply');
  const [text, setText] = useState(drafts.get(`${id}:reply`) ?? '');
  const box = useRef<HTMLTextAreaElement>(null);
  // The same key is sent again if a send is retried, so it cannot go out twice.
  const request = useRef(requestKey());
  const macros = useQuery({
    queryKey: ['macros'],
    queryFn: () => api<{ items: { id: number; name: string }[] }>('/macros'),
    refetchInterval: false,
  });

  const send = useChange(async () => {
    const path = `/conversations/${id}/${mode === 'reply' ? 'replies' : 'notes'}`;
    await api(path, mode === 'reply' ? { text, requestId: request.current } : { text });
    request.current = requestKey();
    drafts.delete(`${id}:${mode}`);
    setText('');
  });
  const macro = useChange((macroId: number) => api(`/conversations/${id}/macros/${macroId}`, {}));

  function write(value: string) {
    setText(value);
    drafts.set(`${id}:${mode}`, value);
    request.current = requestKey();
  }

  function change(next: Mode) {
    setMode(next);
    setText(drafts.get(`${id}:${next}`) ?? '');
  }

  function focus(next: Mode) {
    change(next);
    box.current?.focus();
  }
  useShortcuts({ r: () => focus('reply'), n: () => focus('note') });

  const ready = text.trim() !== '' && !send.isPending;
  function keys(event: KeyboardEvent) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && ready) send.mutate();
  }

  return (
    <div className={`grid gap-2 border-t p-4 ${mode === 'note' ? 'bg-amber-500/10' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={mode === 'reply' ? 'secondary' : 'ghost'}
          size="sm"
          aria-pressed={mode === 'reply'}
          onClick={() => change('reply')}
        >
          Reply
        </Button>
        <Button
          variant={mode === 'note' ? 'secondary' : 'ghost'}
          size="sm"
          aria-pressed={mode === 'note'}
          onClick={() => change('note')}
        >
          Internal note
        </Button>
        {!!macros.data?.items.length && (
          <ShortcutMenu
            label="Macros"
            options={macros.data.items.map((m) => ({
              label: m.name,
              choose: () => macro.mutate(m.id),
            }))}
          />
        )}
        <span className="text-xs text-muted-foreground">
          {mode === 'reply' ? `To ${to}` : 'Only your team sees this'}
        </span>
      </div>
      <Textarea
        ref={box}
        aria-label={mode === 'reply' ? 'Reply' : 'Internal note'}
        className="min-h-28 bg-background"
        value={text}
        onChange={(event) => write(event.target.value)}
        onKeyDown={keys}
      />
      <div className="flex items-center gap-3">
        <Button size="sm" disabled={!ready} onClick={() => send.mutate()}>
          {mode === 'reply' ? 'Send reply' : 'Add note'}
        </Button>
        {(send.error ?? macro.error) && (
          <span className="text-sm text-destructive">{(send.error ?? macro.error)!.message}</span>
        )}
      </div>
    </div>
  );
}
