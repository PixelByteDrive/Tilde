import { EditorContent, useEditorState, type Editor } from '@tiptap/react';
import {
  BoldIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  QuoteIcon,
  StrikethroughIcon,
  UnderlineIcon,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const TOOLS = [
  { name: 'bold', label: 'Bold', icon: BoldIcon, run: (e: Editor) => e.chain().toggleBold() },
  {
    name: 'italic',
    label: 'Italic',
    icon: ItalicIcon,
    run: (e: Editor) => e.chain().toggleItalic(),
  },
  {
    name: 'underline',
    label: 'Underline',
    icon: UnderlineIcon,
    run: (e: Editor) => e.chain().toggleUnderline(),
  },
  {
    name: 'strike',
    label: 'Strikethrough',
    icon: StrikethroughIcon,
    run: (e: Editor) => e.chain().toggleStrike(),
  },
  {
    name: 'bulletList',
    label: 'Bulleted list',
    icon: ListIcon,
    run: (e: Editor) => e.chain().toggleBulletList(),
  },
  {
    name: 'orderedList',
    label: 'Numbered list',
    icon: ListOrderedIcon,
    run: (e: Editor) => e.chain().toggleOrderedList(),
  },
  {
    name: 'blockquote',
    label: 'Quote',
    icon: QuoteIcon,
    run: (e: Editor) => e.chain().toggleBlockquote(),
  },
];

/** A message box with its formatting buttons. */
export function RichText({ editor }: { editor: Editor }) {
  const [linking, setLinking] = useState(false);
  const active = useEditorState({
    editor,
    selector: ({ editor }) =>
      Object.fromEntries(
        [...TOOLS.map((t) => t.name), 'link'].map((name) => [name, editor.isActive(name)]),
      ),
  });

  /** An empty address removes the link. */
  function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get('url')).trim();
    const chain = editor.chain().focus().extendMarkRange('link');
    if (!typed) chain.unsetLink().run();
    else {
      const href = /^(https?:|mailto:)/i.test(typed) ? typed : `https://${typed}`;
      // With nothing selected, the address itself is the text.
      if (editor.state.selection.empty && !editor.isActive('link')) {
        chain
          .insertContent({ type: 'text', text: typed, marks: [{ type: 'link', attrs: { href } }] })
          .run();
      } else chain.setLink({ href }).run();
    }
    setLinking(false);
  }

  return (
    <div className="rounded-lg border border-input bg-background focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
      <div className="flex flex-wrap gap-0.5 border-b p-1" role="toolbar" aria-label="Formatting">
        {TOOLS.map(({ name, label, icon: Icon, run }) => (
          <Button
            key={name}
            variant={active[name] ? 'secondary' : 'ghost'}
            size="icon-sm"
            aria-label={label}
            title={label}
            aria-pressed={active[name]}
            // Keeps the selection in the text.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => run(editor).focus().run()}
          >
            <Icon />
          </Button>
        ))}
        <Button
          variant={linking || active.link ? 'secondary' : 'ghost'}
          size="icon-sm"
          aria-label="Link"
          title="Link"
          aria-expanded={linking}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setLinking(!linking)}
        >
          <LinkIcon />
        </Button>
      </div>
      {linking && (
        <form className="flex gap-2 border-b p-2" onSubmit={link}>
          <Input
            name="url"
            aria-label="Link address"
            placeholder="https://… (leave empty to remove)"
            defaultValue={String(editor.getAttributes('link').href ?? '')}
            autoFocus
          />
          <Button type="submit" size="sm" variant="outline">
            Apply
          </Button>
        </form>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
