import { useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useRef } from 'react';

export const editorAttributes = (label: string) => ({
  role: 'textbox',
  'aria-multiline': 'true',
  'aria-label': label,
  // The surrounding InputGroup shows its focus.
  'data-slot': 'input-group-control',
  class: 'rich max-h-64 min-h-24 overflow-y-auto px-3 py-2 text-sm outline-none',
});

interface Options {
  label: string;
  content?: string;
  onChange?: (html: string) => void;
  /** Ctrl or ⌘ + Enter. */
  onSubmit: () => void;
}

/** The formatting editor behind every message box. */
export function useMessageEditor({ label, content = '', onChange, onSubmit }: Options) {
  // The editor keeps the handlers it was made with, so these reach the current ones.
  const latest = useRef({ onChange, onSubmit });
  latest.current = { onChange, onSubmit };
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
      attributes: editorAttributes(label),
      handleKeyDown: (_view, event) => {
        if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return false;
        latest.current.onSubmit();
        return true;
      },
    },
    onUpdate: ({ editor }) => latest.current.onChange?.(editor.getHTML()),
  });
  const empty = useEditorState({ editor, selector: ({ editor }) => !editor.getText().trim() });
  return { editor, empty };
}

/** Unlike randomUUID, this also works on a plain http address. */
export const requestKey = () => crypto.getRandomValues(new Uint32Array(4)).join('-');
