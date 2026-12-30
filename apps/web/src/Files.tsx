import { strings } from '@tilde/shared/strings';
import { FileIcon, PaperclipIcon, RotateCcwIcon, XIcon } from 'lucide-react';
import { cn } from 'cn';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert';
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from '@/components/ui/attachment';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';
import type { Draft, State } from './draft';

const words = strings.files;

export function AttachButton({ draft }: { draft: Draft }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          draft.attach([...(event.target.files ?? [])]);
          // So that the same file can be chosen again after it is removed.
          event.target.value = '';
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        quiet
        aria-label={words.attach}
        title={words.attach}
        onClick={() => input.current?.click()}
      >
        <PaperclipIcon />
      </Button>
    </>
  );
}

/** Takes files dropped anywhere on `children`. */
export function DropZone({
  draft,
  className,
  children,
}: {
  draft: Draft;
  className?: string;
  children: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

  function drop(event: DragEvent) {
    if (!carriesFiles(event)) return;
    // Before the editor sees it, which would take it for text.
    event.preventDefault();
    event.stopPropagation();
    setOver(false);
    const files: File[] = [];
    for (const item of event.dataTransfer.items) {
      const file = item.getAsFile();
      if (!file) continue;
      if (item.webkitGetAsEntry()?.isDirectory) draft.refuse(file.name, words.folder);
      else files.push(file);
    }
    draft.attach(files);
  }

  return (
    <div
      className={cn('relative min-w-0', className)}
      onDragEnter={(event) => carriesFiles(event) && setOver(true)}
      onDragOver={(event) => carriesFiles(event) && event.preventDefault()}
      onDragLeave={(event) =>
        !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)
      }
      onDropCapture={drop}
    >
      {children}
      {over && (
        <div className="absolute inset-0 z-20 grid place-items-center rounded-lg border-2 border-dashed border-ring bg-background/90 text-sm font-medium">
          {words.drop}
        </div>
      )}
    </div>
  );
}

/** The files on a draft, those on their way, and those that could not be attached. */
export function FileList({ draft, state }: { draft: Draft; state: State }) {
  const { body, uploading, refused } = state;
  // The focus stays where it is when a file comes or goes, so a screen reader is told.
  const [removed, setRemoved] = useState('');
  const last = body.files.at(-1);

  return (
    <>
      <span role="status" className="sr-only">
        {removed ? words.removed(removed) : last && words.added(last.filename)}
      </span>
      {body.files.length + uploading.length > 0 && (
        <ul
          aria-label={words.attached}
          className="flex max-h-36 flex-wrap gap-2 overflow-y-auto p-px"
        >
          {body.files.map((file) => (
            <li key={file.id} className="max-w-full min-w-0">
              <Attachment size="xs">
                <AttachmentMedia>
                  <FileIcon />
                </AttachmentMedia>
                <AttachmentContent>
                  <AttachmentTitle title={file.filename}>{file.filename}</AttachmentTitle>
                  <AttachmentDescription>{words.size(file.size)}</AttachmentDescription>
                </AttachmentContent>
                <AttachmentActions className="pr-1">
                  <AttachmentAction
                    type="button"
                    aria-label={words.remove(file.filename)}
                    onClick={() => {
                      setRemoved(file.filename);
                      draft.change({ files: body.files.filter((f) => f.id !== file.id) });
                    }}
                  >
                    <XIcon />
                  </AttachmentAction>
                </AttachmentActions>
              </Attachment>
            </li>
          ))}
          {uploading.map(({ key, filename, percent }) => (
            <li key={key} className="max-w-full min-w-0">
              <Attachment size="xs" state="uploading" className="overflow-hidden">
                <AttachmentMedia>
                  <Spinner />
                </AttachmentMedia>
                <AttachmentContent>
                  <AttachmentTitle title={filename}>{filename}</AttachmentTitle>
                  <AttachmentDescription className="tabular-nums">
                    {words.uploading(percent)}
                  </AttachmentDescription>
                </AttachmentContent>
                <AttachmentActions className="pr-1">
                  <AttachmentAction
                    type="button"
                    aria-label={words.remove(filename)}
                    onClick={() => draft.cancelUploads(key)}
                  >
                    <XIcon />
                  </AttachmentAction>
                </AttachmentActions>
                <Progress
                  value={percent}
                  aria-label={words.progress(filename)}
                  className="absolute inset-x-0 bottom-0 h-0.5 rounded-none"
                />
              </Attachment>
            </li>
          ))}
        </ul>
      )}
      {refused.map(({ key, filename, reason, file }) => (
        <Alert key={key} variant="destructive">
          <AlertDescription className="wrap-anywhere">
            {words.refused(filename, reason)}
          </AlertDescription>
          <AlertAction className="top-1.5 flex">
            {file && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={words.again(filename)}
                title={strings.common.tryAgain}
                onClick={() => draft.settle(key, true)}
              >
                <RotateCcwIcon />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={words.dismiss(filename)}
              onClick={() => draft.settle(key)}
            >
              <XIcon />
            </Button>
          </AlertAction>
        </Alert>
      ))}
    </>
  );
}
