import { strings } from '@tilde/shared/strings';
import { Trash2Icon, XIcon } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InputGroupAddon, InputGroupButton } from '@/components/ui/input-group';
import { ApiError } from './api';
import { type Draft, hasText, type State } from './draft';
import { useMessageEditor } from './editor';
import { AttachButton, FileList } from './Files';
import { MailFrame } from './MailFrame';
import { useMe } from './me';
import { RichText } from './RichText';

const words = strings.drafts;

interface Props {
  draft: Draft;
  state: State;
}

/** The signature as it will be sent, and a way to leave it out of this message. */
function Signature({ draft, state }: Props) {
  const html = useMe().data?.agent.signature;
  if (!html) return null;
  const { leaveOutSignature } = state.body;
  const toggle = () => draft.change({ leaveOutSignature: !leaveOutSignature });
  return (
    <InputGroupAddon align="block-end" className="items-start gap-2 border-t py-1.5 pr-1.5 pl-3">
      {leaveOutSignature ? (
        <InputGroupButton className="-ml-2" onClick={toggle}>
          {strings.signature.add}
        </InputGroupButton>
      ) : (
        <>
          <div className="max-h-28 min-w-0 flex-1 overflow-y-auto py-0.5 font-normal">
            <MailFrame html={html} title={strings.signature.yours} />
          </div>
          <InputGroupButton
            size="icon-xs"
            aria-label={strings.signature.leaveOut}
            title={strings.signature.leaveOut}
            onClick={toggle}
          >
            <XIcon />
          </InputGroupButton>
        </>
      )}
    </InputGroupAddon>
  );
}

/** Asks which version to keep when the same draft was changed in two places. */
function Conflict({ draft, state }: Props) {
  if (state.status !== 'conflict') return null;
  const { other } = state;
  const text = other?.html
    .replace(/<\/(p|li|blockquote)>/g, ' ')
    .replace(/<[^>]*>/g, '')
    .trim();
  return (
    <Alert className="bg-background">
      <AlertTitle>{other ? words.conflict : words.gone}</AlertTitle>
      <AlertDescription className="grid justify-items-start gap-2">
        {text && <span className="line-clamp-3 wrap-anywhere">{words.otherText(text)}</span>}
        <span className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => draft.keepMine()}>
            {words.keepMine}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => draft.takeOther()}>
            {other ? words.takeOther : words.discardMine}
          </Button>
        </span>
      </AlertDescription>
    </Alert>
  );
}

/** Moves the keyboard to the text of a draft, now or once it is on screen. */
export interface TextFocus {
  wanted: boolean;
  now?: () => void;
}
export const useTextFocus = () => useRef<TextFocus>({ wanted: false }).current;

interface BoxProps extends Props {
  label: string;
  /** Ctrl or ⌘ + Enter. */
  onSubmit: () => void;
  /** False for notes, which have no signature. */
  signed: boolean;
  focus?: TextFocus;
}

function Text({ draft, state, label, onSubmit, signed, focus }: BoxProps) {
  const editor = useMessageEditor({
    label,
    content: state.body.html,
    busy: state.sending,
    onChange: (html) => draft.change({ html }),
    onSubmit,
    onFiles: (files) => draft.attach(files),
  });
  useEffect(() => {
    if (!focus) return;
    focus.now = () => editor.view.focus();
    if (focus.wanted) editor.commands.focus('end', { scrollIntoView: false });
    focus.wanted = false;
    return () => {
      // Gone with the editor, which may have nothing take its place.
      focus.now = undefined;
      // The text that takes its place takes over the keyboard too.
      focus.wanted ||= editor.isFocused;
    };
  }, [editor, focus]);
  return <RichText editor={editor}>{signed && <Signature draft={draft} state={state} />}</RichText>;
}

/** The text of a message with its signature, and its files. */
export function WritingBox(props: BoxProps) {
  const { draft, state } = props;
  return (
    <>
      <Conflict draft={draft} state={state} />
      {/* Another text gets an editor of its own, so that Undo cannot mix the two. */}
      <Text key={`${JSON.stringify(draft.place)} ${state.epoch}`} {...props} />
      <FileList draft={draft} state={state} />
    </>
  );
}

/** The buttons under a message: `children` send it. Then files, and how the draft is doing. */
export function WritingActions({
  draft,
  state,
  onDiscard,
  children,
}: Props & { onDiscard?: () => void; children: ReactNode }) {
  const { status, stored, uploading, sending, error } = state;

  async function discard() {
    try {
      const old = await draft.discard();
      toast(words.discarded, {
        action: { label: strings.common.undo, onClick: () => draft.restore(old) },
      });
      onDiscard?.();
    } catch (error) {
      toast.error(words.notDiscarded, { description: (error as Error).message });
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {children}
      <AttachButton draft={draft} />
      <div className="ml-auto flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
        {status === 'failed' ? (
          <span role="alert" className="text-destructive wrap-anywhere">
            {error instanceof ApiError && error.status < 500
              ? words.notSavedBecause(error.message)
              : words.notSavedYet}
          </span>
        ) : uploading.length > 0 ? (
          words.uploading
        ) : status === 'unsaved' ? (
          words.saving
        ) : (
          status === 'clean' && stored && words.saved
        )}
        {!draft.blank && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            quiet
            disabled={sending}
            aria-label={words.discard}
            title={words.discard}
            onClick={() => void discard()}
          >
            <Trash2Icon />
          </Button>
        )}
      </div>
    </div>
  );
}

/** Whether there is something to send, and nothing about the draft stands in the way. */
export const canSend = ({ body, status, sending, uploading }: State) =>
  hasText(body.html) && !sending && uploading.length === 0 && status !== 'conflict';
