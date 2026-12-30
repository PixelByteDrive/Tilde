import { useQuery } from '@tanstack/react-query';
import type { Conversation } from '@tilde/shared';
import { cn } from 'cn';
import { AlarmClockIcon, ReplyIcon, StickyNoteIcon } from 'lucide-react';
import { useState } from 'react';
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
import { useIsMobile } from '@/hooks/use-mobile';
import { useShortcuts } from '@/lib/keys';
import { strings } from '@tilde/shared/strings';
import { useCan } from './access';
import { api, useChange } from './api';
import { ComposerSheet } from './ComposerSheet';
import { useDraft, useSavedDrafts } from './drafts';
import { DropZone } from './Files';
import { Problem } from './Problem';
import { RecipientFields } from './RecipientFields';
import { complete, recipients } from './recipients';
import { ShortcutMenu } from './ShortcutMenu';
import { SNOOZES } from './snooze';
import { canSend, useTextFocus, WritingActions, WritingBox } from './Writing';

type Mode = 'reply' | 'note';

const label = (mode: Mode) => (mode === 'reply' ? strings.composer.reply : strings.composer.note);

interface Props {
  id: number;
  /** Who a reply goes to unless someone changes it. */
  replyTo: Conversation['replyTo'];
}

export function Composer({ id, replyTo }: Props) {
  const can = useCan();
  const canReply = can('tickets.reply');
  const canNote = can('tickets.note');
  const canSnooze = can('tickets.status');
  const [chosen, setMode] = useState<Mode>(canReply ? 'reply' : 'note');
  const mode: Mode = canReply && canNote ? chosen : canReply ? 'reply' : 'note';
  useSavedDrafts(id);
  const drafts = {
    reply: useDraft({ conversationId: id, kind: 'reply' }),
    note: useDraft({ conversationId: id, kind: 'note' }),
  };
  const { draft, state } = drafts[mode];
  const people = state.body.recipients ?? recipients(replyTo);
  const addresses = complete(people);
  const text = useTextFocus();
  /** A phone has no room for both, so the box is opened over the ticket when it is wanted. */
  const phone = useIsMobile();
  const [expanded, setExpanded] = useState(false);
  const collapse = () => setExpanded(false);

  const macros = useQuery({
    queryKey: ['macros'],
    queryFn: () => api<{ items: { id: number; name: string; allowed: boolean }[] }>('/macros'),
    refetchInterval: false,
  });
  const allowedMacros = (macros.data?.items ?? []).filter((m) => m.allowed);

  /** With `snooze`, the ticket is put away for that many minutes once the reply is queued. */
  const send = useChange(async (snooze: number | undefined) => {
    await draft.send(({ body, draftVersion, requestId }) => {
      const message = {
        html: body.html,
        uploadIds: body.files.map((file) => file.id),
        draftVersion,
      };
      return mode === 'note'
        ? api(`/conversations/${id}/notes`, message)
        : api(`/conversations/${id}/replies`, {
            ...message,
            ...addresses,
            signature: !body.leaveOutSignature,
            requestId,
          });
    });
    if (snooze) {
      const actions = [{ type: 'snooze', minutes: snooze }];
      await api(`/conversations/${id}/actions`, { actions });
    }
    // Back to the ticket, to see what was sent.
    collapse();
  });
  const macro = useChange((macroId: number) => api(`/conversations/${id}/macros/${macroId}`, {}));

  function focus(next: Mode) {
    if ((next === 'reply' && !canReply) || (next === 'note' && !canNote)) return;
    setExpanded(true);
    if (next === mode && text.now) return text.now();
    text.wanted = true;
    setMode(next);
  }
  useShortcuts({ r: () => focus('reply'), n: () => focus('note') });

  if (!canReply && !canNote && allowedMacros.length === 0) return null;

  const ready = canSend(state) && (mode === 'note' || addresses !== null);
  /** Marks a kind that is not on screen when something is waiting in it. */
  const waiting = (kind: Mode, shown: boolean = kind === mode) =>
    !shown &&
    !drafts[kind].draft.blank && (
      <>
        <span className="size-1.5 rounded-full bg-info" />
        <span className="sr-only">{strings.drafts.waiting}</span>
      </>
    );

  const macroMenu = allowedMacros.length > 0 && (
    <ShortcutMenu
      label={strings.composer.macros}
      options={allowedMacros.map((m) => ({
        label: m.name,
        choose: () => macro.mutate(m.id),
      }))}
    />
  );

  if (!canReply && !canNote) {
    return (
      <>
        <Separator />
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          {macroMenu}
          <Problem error={macro.error} />
        </div>
      </>
    );
  }

  const top = (
    <div className="flex flex-wrap items-center gap-2">
      {canReply && canNote && (
        <ToggleGroup
          type="single"
          size="sm"
          value={mode}
          aria-label={strings.composer.writeA}
          // Empty when the one already chosen is pressed again.
          onValueChange={(next) => next && setMode(next as Mode)}
        >
          <ToggleGroupItem value="reply">
            {label('reply')}
            {waiting('reply')}
          </ToggleGroupItem>
          <ToggleGroupItem value="note">
            {label('note')}
            {waiting('note')}
          </ToggleGroupItem>
        </ToggleGroup>
      )}
      {macroMenu}
      {mode === 'note' && (
        <span className="text-xs text-muted-foreground">{strings.composer.teamOnly}</span>
      )}
    </div>
  );
  const fields = (
    <>
      {mode === 'reply' && (
        <RecipientFields
          key={state.epoch}
          value={people}
          onChange={(next) => draft.change({ recipients: next })}
        />
      )}
      <WritingBox
        draft={draft}
        state={state}
        label={label(mode)}
        signed={mode === 'reply'}
        focus={text}
        onSubmit={() => ready && send.mutate(undefined)}
      />
      <Problem error={send.error ?? macro.error} />
    </>
  );
  const actions = (
    // The message about a discarded draft, with its Undo, cannot be pressed through the sheet.
    <WritingActions draft={draft} state={state} onDiscard={collapse}>
      <Button size="sm" disabled={!ready} onClick={() => send.mutate(undefined)}>
        {send.isPending && <Spinner data-icon="inline-start" />}
        {mode === 'reply' ? strings.composer.sendReply : strings.composer.addNote}
      </Button>
      {mode === 'reply' && canSnooze && (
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
    </WritingActions>
  );

  if (phone) {
    const opener = (kind: Mode) => (
      <Button variant="outline" className="flex-1" onClick={() => focus(kind)}>
        {kind === 'reply' ? (
          <ReplyIcon data-icon="inline-start" />
        ) : (
          <StickyNoteIcon data-icon="inline-start" />
        )}
        {label(kind)}
        {waiting(kind, false)}
      </Button>
    );
    return (
      <>
        <Separator />
        <div className="grid gap-2 px-4 py-3">
          <div className="flex items-center gap-2">
            {canReply && opener('reply')}
            {canNote && opener('note')}
            {macroMenu}
          </div>
          {!expanded && <Problem error={macro.error} />}
        </div>
        {expanded && (
          <ComposerSheet title={label(mode)} onCollapse={collapse}>
            <DropZone draft={draft} className="flex min-h-0 flex-1 flex-col">
              <div
                className={cn(
                  'flex min-h-0 flex-1 flex-col gap-2 px-4 py-3',
                  mode === 'note' && 'bg-note',
                )}
              >
                {/* The text takes what the rest leaves over. */}
                <div className="-m-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-1 *:shrink-0 [&_.rich]:max-h-none [&_.rich]:h-full [&>[data-slot=input-group]]:grow [&>[data-slot=input-group]>div:has(>.rich)]:grow">
                  {top}
                  {fields}
                </div>
                {actions}
              </div>
            </DropZone>
          </ComposerSheet>
        )}
      </>
    );
  }

  return (
    <>
      <Separator />
      <DropZone draft={draft}>
        {/* Never so tall that the messages above it are gone. What does not fit scrolls. */}
        <div
          className={cn(
            'grid max-h-[75dvh] grid-rows-[minmax(0,1fr)_auto] gap-2 px-4 py-3',
            mode === 'note' && 'bg-note',
          )}
        >
          <div className="-m-1 grid content-start gap-2 overflow-y-auto p-1">
            {top}
            {fields}
          </div>
          {actions}
        </div>
      </DropZone>
    </>
  );
}
