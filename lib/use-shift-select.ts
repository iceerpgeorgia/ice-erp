import { useCallback, useRef, type MouseEvent } from 'react';

/** The rows from `anchor` to `id` in the order shown, both included; null when one of them is not shown. */
export function idsBetween<T>(ids: T[], anchor: T, id: T): T[] | null {
  const a = ids.indexOf(anchor);
  const b = ids.indexOf(id);
  if (a < 0 || b < 0) return null;
  return ids.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** Ticks or unticks rows in a Set state. */
export const applyToSet =
  <T>(setSelected: (update: (prev: Set<T>) => Set<T>) => void) =>
  (ids: T[], checked: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (checked ? next.add(id) : next.delete(id)));
      return next;
    });

/**
 * Shift+click on row checkboxes, as in Excel: click one, hold Shift and click another, and every row
 * between them gets the state the second one is changing to. One call per list; spread the result on
 * each row's <Checkbox>. `getIds` gives the rows that can be ticked, in the order shown. A click
 * without Shift is left to the checkbox's own onCheckedChange.
 */
export function useShiftSelect<T>() {
  const anchorRef = useRef<T | null>(null);
  return useCallback(
    (id: T, getIds: () => T[], isSelected: boolean, apply: (ids: T[], checked: boolean) => void) => ({
      // Shift+click would otherwise select the text of the rows
      onMouseDown: (event: MouseEvent) => {
        if (event.shiftKey) event.preventDefault();
      },
      onClick: (event: MouseEvent) => {
        const range =
          event.shiftKey && anchorRef.current !== null ? idsBetween(getIds(), anchorRef.current, id) : null;
        if (!range) {
          anchorRef.current = id;
          return;
        }
        event.preventDefault(); // the checkbox does not toggle itself
        apply(range, !isSelected);
      },
    }),
    []
  );
}
