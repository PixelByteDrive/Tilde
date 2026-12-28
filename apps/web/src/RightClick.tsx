import { useRef, type ReactElement, type ReactNode } from 'react';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu';

/** Whether any of the text in here is selected. */
export function hasSelection(target: Node) {
  const selection = target.ownerDocument?.getSelection();
  return !!selection && !selection.isCollapsed && selection.containsNode(target, true);
}

interface Props {
  /** The items. Only rendered while the menu is open. */
  menu: ReactNode;
  /** Opens on a long press too. Not for text, where a long press selects. */
  touch?: boolean;
  children: ReactElement;
}

/**
 * A menu of our own on right-click. Links inside and selected text keep the browser's menu,
 * which is the one that can open and copy them.
 */
export function RightClick({ menu, touch, children }: Props) {
  // Noted when the button goes down, because macOS then selects the word under the pointer.
  const selected = useRef(false);
  return (
    <ContextMenu>
      <ContextMenuTrigger
        asChild
        className={touch ? undefined : 'select-auto'}
        disabled={!touch && matchMedia('(pointer: coarse)').matches}
        onPointerDownCapture={(event) => {
          selected.current = hasSelection(event.target as Node);
        }}
        onContextMenuCapture={(event) => {
          const target = event.target as Element;
          const link = target.closest('a');
          // React also reports clicks in menus opened from here, which are elsewhere on the page.
          const outside = !event.currentTarget.contains(target);
          if (outside || selected.current || (link && link !== event.currentTarget)) {
            event.stopPropagation();
          } else if (hasSelection(target)) {
            getSelection()?.removeAllRanges();
          }
          selected.current = false;
        }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-44">{menu}</ContextMenuContent>
    </ContextMenu>
  );
}
