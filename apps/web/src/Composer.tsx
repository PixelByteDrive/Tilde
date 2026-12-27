import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api, useChange } from './api';
import { Menu } from './Menu';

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

  useEffect(() => {
    function pressed(event: globalThis.KeyboardEvent) {
      if ((event.target as HTMLElement).matches('input, textarea, select')) return;
      if ((event.key !== 'r' && event.key !== 'n') || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      change(event.key === 'r' ? 'reply' : 'note');
      box.current?.focus();
    }
    addEventListener('keydown', pressed);
    return () => removeEventListener('keydown', pressed);
  });

  const ready = text.trim() !== '' && !send.isPending;
  function keys(event: KeyboardEvent) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && ready) send.mutate();
  }

  return (
    <div className={`composer ${mode}`}>
      <div className="actions">
        <button aria-pressed={mode === 'reply'} onClick={() => change('reply')}>
          Reply
        </button>
        <button aria-pressed={mode === 'note'} onClick={() => change('note')}>
          Internal note
        </button>
        {!!macros.data?.items.length && (
          <Menu
            label="Macros"
            options={macros.data.items.map((m) => ({
              label: m.name,
              choose: () => macro.mutate(m.id),
            }))}
          />
        )}
        <span className="muted">{mode === 'reply' ? `To ${to}` : 'Only your team sees this'}</span>
      </div>
      <textarea
        ref={box}
        aria-label={mode === 'reply' ? 'Reply' : 'Internal note'}
        rows={5}
        value={text}
        onChange={(event) => write(event.target.value)}
        onKeyDown={keys}
      />
      <div className="actions">
        <button className="primary" disabled={!ready} onClick={() => send.mutate()}>
          {mode === 'reply' ? 'Send reply' : 'Add note'}
        </button>
        {(send.error ?? macro.error) && (
          <span className="error">{(send.error ?? macro.error)!.message}</span>
        )}
      </div>
    </div>
  );
}
