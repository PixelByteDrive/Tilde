import type { Card } from '@tilde/shared';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSidebar } from '@/components/ui/sidebar';

/**
 * Which tickets are selected in the lists. Only ones that are listed count: a ticket that leaves
 * the lists, whose group is closed, or that is not loaded, cannot be changed by mistake.
 */
interface Selection {
  /** As the lists have them now, in the order they were chosen. */
  selected: Card[];
  has: (id: number) => boolean;
  /** Every ticket that is listed, once. */
  listed: Card[];
  /** `card` is the button of a ticket. With `range`, everything since the last one goes along. */
  toggle: (card: HTMLElement, range?: boolean) => void;
  choose: (ids: number[]) => void;
}

interface Lists {
  show: (list: string, cards: Card[]) => void;
  hide: (list: string) => void;
}

const SelectionContext = createContext<Selection>(null!);
const ListsContext = createContext<Lists>(null!);

/** A ticket can be gone from one list a moment before it is in the next. */
const GONE_AFTER_MS = 3000;
const NONE = new Map<string, Card[]>();

const buttons = () => [...document.querySelectorAll<HTMLElement>('nav [data-ticket]')];
const idOf = (card: HTMLElement) => Number(card.dataset.ticket);

export function SelectionProvider({ children }: { children: ReactNode }) {
  const [lists, setLists] = useState<ReadonlyMap<string, Card[]>>(NONE);
  const [chosen, setChosen] = useState<number[]>([]);
  const anchor = useRef<HTMLElement>(undefined);
  const { open, isMobile } = useSidebar();
  // On a phone the lists go away with the drawer. Elsewhere they are only out of sight.
  const visible = open || isMobile ? lists : NONE;

  const listed = useMemo(
    () => new Map([...visible.values()].flat().map((card) => [card.id, card])),
    [visible],
  );
  const selected = useMemo(() => chosen.flatMap((id) => listed.get(id) ?? []), [chosen, listed]);

  useEffect(() => {
    if (selected.length === chosen.length) return;
    const timer = setTimeout(() => setChosen(chosen.filter((id) => listed.has(id))), GONE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [selected, chosen, listed]);

  const forLists = useMemo<Lists>(
    () => ({
      show: (list, cards) => setLists((all) => new Map(all).set(list, cards)),
      hide: (list) =>
        setLists((all) => {
          const next = new Map(all);
          next.delete(list);
          return next;
        }),
    }),
    [],
  );

  function toggle(card: HTMLElement, range = false) {
    const id = idOf(card);
    const on = !selected.some((ticket) => ticket.id === id);
    let ids = [id];
    if (range) {
      // By where they are on screen, whichever groups they are in.
      const all = buttons();
      const [from, to] = [all.indexOf(anchor.current!), all.indexOf(card)].sort((a, b) => a - b);
      if (from! >= 0) ids = all.slice(from, to! + 1).map(idOf);
    }
    anchor.current = card;
    const others = chosen.filter((each) => !ids.includes(each));
    setChosen(on ? [...others, ...new Set(ids)] : others);
  }

  const selection: Selection = {
    selected,
    has: (id) => selected.some((card) => card.id === id),
    listed: [...listed.values()],
    toggle,
    choose: setChosen,
  };
  return (
    <ListsContext value={forLists}>
      <SelectionContext value={selection}>{children}</SelectionContext>
    </ListsContext>
  );
}

export const useSelection = () => useContext(SelectionContext);

/** Tells the selection what a list holds, for as long as it is on screen. */
export function useListed(cards: Card[]) {
  const { show, hide } = useContext(ListsContext);
  const list = useId();
  useEffect(() => {
    show(list, cards);
    return () => hide(list);
  }, [show, hide, list, cards]);
}

/** The ticket the keyboard is on, or else the open one, if a list has it. */
export function currentCard() {
  const focused = document.activeElement
    ?.closest('nav li')
    ?.querySelector<HTMLElement>('[data-ticket]');
  // By the address, which is ahead of the screen for a moment after moving to another ticket.
  const open = Number(location.hash.slice(1)) || 0;
  return focused ?? document.querySelector<HTMLElement>(`nav [data-ticket="${open}"]`);
}
