'use client';

import { forwardRef, useEffect, useImperativeHandle, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type HoverTooltipHandle = {
  show: (content: ReactNode, x: number, y: number) => void;
  move: (x: number, y: number) => void;
  hide: () => void;
};

// Cursor-following tooltip, driven through a ref so hovering never re-renders the page that owns it,
// and rendered into <body> so it never takes part in the page's layout (a tooltip inside a
// `space-y-*` container pushed the next block down and made the Projects Report jump; AI chat
// request №8, 2026-12-01).
export const HoverTooltip = forwardRef<HoverTooltipHandle, { className: string; offsetY?: number }>(function HoverTooltip(
  { className, offsetY = 10 },
  ref
) {
  const [state, setState] = useState<{ content: ReactNode; x: number; y: number } | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useImperativeHandle(
    ref,
    () => ({
      show: (content, x, y) => setState({ content, x, y }),
      move: (x, y) => setState((s) => (s ? { ...s, x, y } : s)),
      hide: () => setState(null),
    }),
    []
  );
  if (!mounted || !state) return null;
  return createPortal(
    <div
      className={`fixed z-[9999] pointer-events-none ${className}`}
      style={{ left: state.x, top: state.y - offsetY, transform: 'translate(-50%, -100%)' }}
    >
      {state.content}
    </div>,
    document.body
  );
});
