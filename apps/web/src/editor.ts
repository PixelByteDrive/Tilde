import { useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useRef } from 'react';

interface Options {
  label: string;
  content?: string;
  onChange?: (html: string) => void;
  /** Ctrl or ⌘ + Enter. */
  onSubmit?: () => void;
  /** Files that were pasted. */
  onFiles?: (files: File[]) => void;
  /** True while nothing can be typed. */
  busy?: boolean;
}

/** Files on the clipboard, unless they are only a picture of copied text, as from Word or Excel. */
function filesIn(clipboard: DataTransfer | null) {
  if (!clipboard) return [];
  const rich = clipboard.types.includes('text/html') && clipboard.types.includes('text/plain');
  return rich ? [] : [...clipboard.files];
}

/** The formatting editor behind every message box. */
export function useMessageEditor({ label, content = '', ...handlers }: Options) {
  // The editor keeps the handlers it was made with, so these reach the current ones.
  const latest = useRef(handlers);
  latest.current = handlers;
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
    content,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': label,
        // The surrounding InputGroup shows its focus.
        'data-slot': 'input-group-control',
        class: 'rich max-h-64 min-h-24 overflow-y-auto px-3 py-2 text-sm outline-none',
      },
      handleKeyDown: (_view, event) => {
        if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return false;
        latest.current.onSubmit?.();
        return true;
      },
      handlePaste: (_view, event) => {
        const files = latest.current.onFiles ? filesIn(event.clipboardData) : [];
        if (files.length === 0) return false;
        event.preventDefault();
        latest.current.onFiles!(files);
        return true;
      },
      handleDOMEvents: {
        beforeinput: (_view, event) => {
          if (latest.current.busy) event.preventDefault();
          return !!latest.current.busy;
        },
      },
    },
    onUpdate: ({ editor }) => latest.current.onChange?.(editor.getHTML()),
  });
  return editor;
}
