import { Children, type ReactNode, useEffect, useState } from 'react';

/**
 * Shows its first child at once and adds one more on each following frame.
 * Drawing every row (and its icon) at once took over a second, so the screen opened late.
 */
export function StagedList({ children }: { children: ReactNode }) {
  const parts = Children.toArray(children);
  const [shown, setShown] = useState(1);
  const more = shown < parts.length;
  useEffect(() => {
    if (!more) return;
    const id = requestAnimationFrame(() => setShown((n) => n + 1));
    return () => cancelAnimationFrame(id);
  }, [shown, more]);
  return parts.slice(0, shown);
}
