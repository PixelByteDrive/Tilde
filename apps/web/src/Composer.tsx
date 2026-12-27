import { useQuery } from '@tanstack/react-query';
import { useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useShortcuts } from '@/lib/keys';
import { api, useChange } from './api';
import { RichText } from './RichText';
import { ShortcutMenu } from './ShortcutMenu';

type Mode = 'reply' | 'note';

/** Unsent text, per ticket, so that moving around loses nothing and crosses nothing over. */
const drafts = new Map<string, string>();

/** Unlike randomUUID, this also works on a plain http address. */
const requestKey = () => crypto.getRandomValues(new Uint32Array(4)).join('-');

const attributes = (mode: Mode) => ({
  role: 'textbox',
  'aria-multiline': 'true',
  'aria-label': mode === 'reply' ? 'Reply' : 'Internal note',
  class: 'rich max-h-64 min-h-24 overflow-y-auto px-3 py-2 text-sm outline-none',
});

export function Composer({ id, to }: { id: number; to: string }) {
  const [mode, setMode] = useState<Mode>('reply');
  // The same key is sent again if a send is retried, so it cannot go out twice.
  const request = useRef(requestKey());
  // The editor keeps the handlers it was made with, so these reach the current ones.
  const current = useRef(mode);
  const submit = useRef(() => {});

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        link: { openOnClick: false },
      }),
    ],
    content: drafts.get(`${id}:reply`) ?? '',
    editorProps: {
      attributes: attributes('reply'),
      handleKeyDown: (_view, event) => {
        if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return false;
        submit.current();
        return true;
      },
    },
    onUpdate: ({ editor }) => {
      drafts.set(`${id}:${current.current}`, editor.getHTML());
      request.current = requestKey();
    },
  });
  const empty = useEditorState({ editor, selector: ({ editor }) => !editor.getText().trim() });

  const macros = useQuery({
    queryKey: ['macros'],
    queryFn: () => api<{ items: { id: number; name: string }[] }>('/macros'),
    refetchInterval: false,
  });

  const send = useChange(async () => {
    const path = `/conversations/${id}/${mode === 'reply' ? 'replies' : 'notes'}`;
    const html = editor.getHTML();
    await api(path, mode === 'reply' ? { html, requestId: request.current } : { html });
    request.current = requestKey();
    drafts.delete(`${id}:${mode}`);
    if (current.current === mode) editor.commands.clearContent();
  });
  const macro = useChange((macroId: number) => api(`/conversations/${id}/macros/${macroId}`, {}));

  function change(next: Mode) {
    setMode(next);
    current.current = next;
    editor.setOptions({
      editorProps: { ...editor.options.editorProps, attributes: attributes(next) },
    });
    editor.commands.setContent(drafts.get(`${id}:${next}`) ?? '', { emitUpdate: false });
  }

  function focus(next: Mode) {
    if (next !== current.current) change(next);
    editor.view.focus();
  }
  useShortcuts({ r: () => focus('reply'), n: () => focus('note') });

  const ready = !empty && !send.isPending;
  submit.current = () => {
    if (ready) send.mutate();
  };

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
