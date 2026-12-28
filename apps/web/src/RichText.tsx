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
import { useRef, useState, type ReactNode } from 'react';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { strings } from '@tilde/shared/strings';

const TOOLS = [
  {
    name: 'bold',
    label: strings.editor.bold,
    icon: BoldIcon,
    run: (e: Editor) => e.chain().toggleBold(),
  },
  {
    name: 'italic',
    label: strings.editor.italic,
    icon: ItalicIcon,
    run: (e: Editor) => e.chain().toggleItalic(),
  },
  {
    name: 'underline',
    label: strings.editor.underline,
    icon: UnderlineIcon,
    run: (e: Editor) => e.chain().toggleUnderline(),
  },
  {
    name: 'strike',
    label: strings.editor.strikethrough,
    icon: StrikethroughIcon,
    run: (e: Editor) => e.chain().toggleStrike(),
  },
  {
    name: 'bulletList',
    label: strings.editor.bulletList,
    icon: ListIcon,
    run: (e: Editor) => e.chain().toggleBulletList(),
  },
  {
    name: 'orderedList',
    label: strings.editor.orderedList,
    icon: ListOrderedIcon,
    run: (e: Editor) => e.chain().toggleOrderedList(),
  },
  {
    name: 'blockquote',
    label: strings.editor.quote,
    icon: QuoteIcon,
    run: (e: Editor) => e.chain().toggleBlockquote(),
  },
];

/** A message box with its formatting buttons. `children` go under the text. */
export function RichText({ editor, children }: { editor: Editor; children?: ReactNode }) {
  const [linking, setLinking] = useState(false);
  const address = useRef<HTMLInputElement>(null);
  const active = useEditorState({
    editor,
    selector: ({ editor }) =>
      Object.fromEntries(
        [...TOOLS.map((t) => t.name), 'link'].map((name) => [name, editor.isActive(name)]),
      ),
  });

  /** An empty address removes the link. */
  function link() {
    const typed = address.current!.value.trim();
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

  const on = [...TOOLS.map((t) => t.name), 'link'].filter(
    (name) => active[name] || (name === 'link' && linking),
  );
  // Keeps the selection in the text.
  const keep = (event: { preventDefault: () => void }) => event.preventDefault();

  return (
    <InputGroup className="rounded-[10px] bg-foreground/5">
      <InputGroupAddon align="block-start" className="border-b p-1">
        <ToggleGroup
          type="multiple"
          size="sm"
          spacing={0.5}
          value={on}
          aria-label={strings.editor.formatting}
          className="flex-wrap text-foreground"
        >
          {TOOLS.map(({ name, label, icon: Icon, run }) => (
            <ToggleGroupItem
              key={name}
              value={name}
              aria-label={label}
              title={label}
              onMouseDown={keep}
              onClick={() => run(editor).focus().run()}
            >
              <Icon />
            </ToggleGroupItem>
          ))}
          <ToggleGroupItem
            value="link"
            aria-label={strings.editor.link}
            title={strings.editor.link}
            aria-expanded={linking}
            onMouseDown={keep}
            onClick={() => setLinking(!linking)}
          >
            <LinkIcon />
          </ToggleGroupItem>
        </ToggleGroup>
      </InputGroupAddon>
      {linking && (
        <InputGroupAddon align="block-start" className="border-b p-2">
          {/* Not a form: this box is also used inside one, and applying a link must not send it. */}
          <InputGroup className="text-foreground">
            <InputGroupInput
              ref={address}
              aria-label={strings.editor.linkAddress}
              placeholder={strings.editor.linkPlaceholder}
              defaultValue={String(editor.getAttributes('link').href ?? '')}
              autoFocus
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                link();
              }}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton onClick={link}>{strings.common.apply}</InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </InputGroupAddon>
      )}
      <EditorContent editor={editor} className="w-full" />
      {children}
    </InputGroup>
  );
}
