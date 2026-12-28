import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Item, ItemActions, ItemContent, ItemGroup } from '@/components/ui/item';
import { strings } from '@tilde/shared/strings';

const words = strings.automation;

/** Up and down, for changing the order without dragging. */
export function MoveButtons({
  name,
  at,
  count,
  onMove,
}: {
  name: string;
  at: number;
  count: number;
  onMove: (by: 1 | -1) => void;
}) {
  const pressed = useRef<HTMLButtonElement>(null);
  // Moving the row takes the keyboard off its button. This gives it back.
  useLayoutEffect(() => {
    pressed.current?.focus();
    pressed.current = null;
  }, [at]);
  const button = (by: 1 | -1, label: string, Icon: typeof ArrowUpIcon) => {
    const possible = at + by >= 0 && at + by < count;
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        quiet
        className="aria-disabled:opacity-40"
        aria-label={label}
        // Not `disabled`, which would drop the keyboard when a row reaches the end.
        aria-disabled={!possible}
        onClick={(event) => {
          if (!possible) return;
          pressed.current = event.currentTarget;
          onMove(by);
        }}
      >
        <Icon />
      </Button>
    );
  };
  return (
    <>
      {button(-1, words.moveUp(name), ArrowUpIcon)}
      {button(1, words.moveDown(name), ArrowDownIcon)}
    </>
  );
}

/** The same list with one entry moved. */
export function moved<T>(list: T[], at: number, by: number) {
  const next = [...list];
  next.splice(at + by, 0, ...next.splice(at, 1));
  return next;
}

let lastKey = 0;
export interface Row<T> {
  key: number;
  value: T;
}
/** Rows need a key that stays the same while they are edited and moved. */
export const rowOf = <T,>(value: T): Row<T> => ({ key: ++lastKey, value });

/** A list that can be added to, taken from and, with `ordered`, put in order. */
export function EditorList<T>({
  rows,
  onChange,
  blank,
  add,
  nameOf,
  ordered,
  children,
}: {
  rows: Row<T>[];
  onChange: (rows: Row<T>[]) => void;
  blank: () => T;
  add: string;
  nameOf: (n: number) => string;
  ordered?: boolean;
  children: (value: T, change: (next: T) => void, name: string) => ReactNode;
}) {
  const [added, setAdded] = useState<number>();
  const list = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (added) list.current?.querySelector<HTMLElement>(`[data-row="${added}"] select`)?.focus();
  }, [added]);

  return (
    <div className="grid gap-2" ref={list}>
      {rows.length > 0 && (
        <ItemGroup className="gap-2">
          {rows.map(({ key, value }, at) => {
            const name = nameOf(at + 1);
            const change = (next: T) =>
              onChange(rows.map((row) => (row.key === key ? { key, value: next } : row)));
            return (
              <Item
                key={key}
                data-row={key}
                role="listitem"
                variant="outline"
                aria-label={name}
                className="flex-nowrap items-start gap-1.5 p-2"
              >
                <ItemContent className="min-w-0 gap-2">{children(value, change, name)}</ItemContent>
                <ItemActions className="h-8 gap-0">
                  {ordered && rows.length > 1 && (
                    <MoveButtons
                      name={name}
                      at={at}
                      count={rows.length}
                      onMove={(by) => onChange(moved(rows, at, by))}
                    />
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    quiet
                    aria-label={words.remove(name)}
                    onClick={() => {
                      onChange(rows.filter((row) => row.key !== key));
                      addButton.current?.focus();
                    }}
                  >
                    <XIcon />
                  </Button>
                </ItemActions>
              </Item>
            );
          })}
        </ItemGroup>
      )}
      <Button
        ref={addButton}
        type="button"
        variant="outline"
        size="sm"
        className="justify-self-start"
        onClick={() => {
          const row = rowOf(blank());
          onChange([...rows, row]);
          setAdded(row.key);
        }}
      >
        <PlusIcon data-icon="inline-start" />
        {add}
      </Button>
    </div>
  );
}
