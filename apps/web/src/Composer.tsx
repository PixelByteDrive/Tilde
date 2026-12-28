import { useQuery } from '@tanstack/react-query';
import type { Conversation } from '@tilde/shared';
import { cn } from 'cn';
import { AlarmClockIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useShortcuts } from '@/lib/keys';
import { strings } from '@tilde/shared/strings';
import { api, useChange } from './api';
import { editorAttributes, requestKey, useMessageEditor } from './editor';
import { Problem } from './Problem';
import { RecipientFields } from './RecipientFields';
import { complete, recipients, type Recipients } from './recipients';
import { RichText } from './RichText';
import { ShortcutMenu } from './ShortcutMenu';
import { SNOOZES } from './snooze';

type Mode = 'reply' | 'note';

/** Unsent text, per ticket, so that moving around loses nothing and crosses nothing over. */
const drafts = new Map<string, string>();
/** The recipients someone has changed, per ticket. Any other ticket follows its defaults. */
const chosen = new Map<number, Recipients>();

const label = (mode: Mode) => (mode === 'reply' ? strings.composer.reply : strings.composer.note);

interface Props {
  id: number;
  /** Who a reply goes to unless someone changes it. */
  replyTo: Conversation['replyTo'];
}

export function Composer({ id, replyTo }: Props) {
  const [mode, setMode] = useState<Mode>('reply');
  const [edited, setEdited] = useState(chosen.get(id));
  const people = edited ?? recipients(replyTo);
  const addresses = complete(people);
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
    await api(
      path,
      mode === 'reply' ? { html, ...addresses, requestId: request.current } : { html },
    );
    request.current = requestKey();
    drafts.delete(`${id}:${mode}`);
    if (mode === 'reply') choose(undefined);
    if (current.current === mode) editor.commands.clearContent();
    if (snooze) {
      const actions = [{ type: 'snooze', minutes: snooze }];
      await api(`/conversations/${id}/actions`, { actions });
    }
  });
  const macro = useChange((macroId: number) => api(`/conversations/${id}/macros/${macroId}`, {}));

  function choose(next: Recipients | undefined) {
    if (next) chosen.set(id, next);
    else chosen.delete(id);
    setEdited(next);
    request.current = requestKey();
  }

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

  const ready = !empty && !send.isPending && (mode === 'note' || addresses !== null);

  return (
    <>
      <Separator />
      <div className={cn('grid gap-2 px-4 py-3', mode === 'note' && 'bg-note')}>
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            size="sm"
            value={mode}
            aria-label={strings.composer.writeA}
            // Empty when the one already chosen is pressed again.
            onValueChange={(next) => next && change(next as Mode)}
          >
            <ToggleGroupItem value="reply">{label('reply')}</ToggleGroupItem>
            <ToggleGroupItem value="note">{label('note')}</ToggleGroupItem>
          </ToggleGroup>
          {!!macros.data?.items.length && (
            <ShortcutMenu
              label={strings.composer.macros}
              options={macros.data.items.map((m) => ({
                label: m.name,
                choose: () => macro.mutate(m.id),
              }))}
            />
          )}
          {mode === 'note' && (
            <span className="text-xs text-muted-foreground">{strings.composer.teamOnly}</span>
          )}
        </div>
        {mode === 'reply' && <RecipientFields value={people} onChange={choose} />}
        <RichText editor={editor} />
        <Problem error={send.error ?? macro.error} />
        <div className="flex items-center gap-3">
          <Button size="sm" disabled={!ready} onClick={() => send.mutate(undefined)}>
            {send.isPending && <Spinner data-icon="inline-start" />}
            {mode === 'reply' ? strings.composer.sendReply : strings.composer.addNote}
          </Button>
          {mode === 'reply' && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" disabled={!ready}>
                  <AlarmClockIcon data-icon="inline-start" />
                  {strings.composer.sendAndSnooze}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-36">
                <DropdownMenuGroup>
                  {SNOOZES.map(({ label, minutes }) => (
                    <DropdownMenuItem key={label} onSelect={() => send.mutate(minutes())}>
                      {label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
    </>
  );
}
