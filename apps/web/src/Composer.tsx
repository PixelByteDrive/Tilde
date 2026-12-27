import { useQuery } from '@tanstack/react-query';
import { AlarmClockIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useShortcuts } from '@/lib/keys';
import { api, useChange } from './api';
import { editorAttributes, requestKey, useMessageEditor } from './editor';
import { RichText } from './RichText';
import { ShortcutMenu } from './ShortcutMenu';
import { SNOOZES } from './snooze';

type Mode = 'reply' | 'note';

/** Unsent text, per ticket, so that moving around loses nothing and crosses nothing over. */
const drafts = new Map<string, string>();

const label = (mode: Mode) => (mode === 'reply' ? 'Reply' : 'Internal note');

export function Composer({ id, to }: { id: number; to: string }) {
  const [mode, setMode] = useState<Mode>('reply');
  // The same key is sent again if a send is retried, so it cannot go out twice.
  const request = useRef(requestKey());
  // The editor keeps the handlers it was made with, so this reaches the current mode.
  const current = useRef(mode);
  const { editor, empty } = useMessageEditor({
    label: label('reply'),
    content: drafts.get(`${id}:reply`),
    onChange: (html) => {
      drafts.set(`${id}:${current.current}`, html);
      request.current = requestKey();
    },
    onSubmit: () => {
      if (ready) send.mutate(undefined);
    },
  });

  const macros = useQuery({
    queryKey: ['macros'],
    queryFn: () => api<{ items: { id: number; name: string }[] }>('/macros'),
    refetchInterval: false,
  });

  /** With `snooze`, the ticket is put away for that many minutes once the reply is queued. */
  const send = useChange(async (snooze: number | undefined) => {
    const path = `/conversations/${id}/${mode === 'reply' ? 'replies' : 'notes'}`;
    const html = editor.getHTML();
    await api(path, mode === 'reply' ? { html, requestId: request.current } : { html });
    request.current = requestKey();
    drafts.delete(`${id}:${mode}`);
    if (current.current === mode) editor.commands.clearContent();
    if (snooze) {
      const actions = [{ type: 'snooze', minutes: snooze }];
      await api(`/conversations/${id}/actions`, { actions });
    }
  });
  const macro = useChange((macroId: number) => api(`/conversations/${id}/macros/${macroId}`, {}));

  function change(next: Mode) {
    setMode(next);
    current.current = next;
    editor.setOptions({
      editorProps: { ...editor.options.editorProps, attributes: editorAttributes(label(next)) },
    });
    editor.commands.setContent(drafts.get(`${id}:${next}`) ?? '', { emitUpdate: false });
  }

  function focus(next: Mode) {
    if (next !== current.current) change(next);
    editor.view.focus();
  }
  useShortcuts({ r: () => focus('reply'), n: () => focus('note') });

  const ready = !empty && !send.isPending;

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
      <RichText editor={editor} />
      <div className="flex items-center gap-3">
        <Button size="sm" disabled={!ready} onClick={() => send.mutate(undefined)}>
          {mode === 'reply' ? 'Send reply' : 'Add note'}
        </Button>
        {mode === 'reply' && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="sm" disabled={!ready}>
                <AlarmClockIcon data-icon="inline-start" />
                Send and snooze
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-36">
              {SNOOZES.map(({ label, minutes }) => (
                <DropdownMenuItem key={label} onSelect={() => send.mutate(minutes())}>
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {(send.error ?? macro.error) && (
          <span className="text-sm text-destructive">{(send.error ?? macro.error)!.message}</span>
        )}
      </div>
    </div>
  );
}
