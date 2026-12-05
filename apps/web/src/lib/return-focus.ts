import { useRef } from 'react';

type AutoFocusHandler = (event: Event) => void;

/**
 * Radix Dialog returns focus on close only to its own `<Dialog.Trigger>`. Most of our dialogs and
 * sheets are opened from state (a button's onClick, a menu item, a keyboard shortcut), so without
 * this focus fell back to <body> and keyboard and screen-reader users lost their place
 * (WCAG 2.4.3, P14 keyboard pass). Remember what had focus when the dialog opened and give focus
 * back to it when it closes; if that element has gone, keep Radix's default.
 */
export function useReturnFocus(
  onOpenAutoFocus?: AutoFocusHandler,
  onCloseAutoFocus?: AutoFocusHandler,
): { onOpenAutoFocus: AutoFocusHandler; onCloseAutoFocus: AutoFocusHandler } {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: (event) => {
      const active = document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
      onOpenAutoFocus?.(event);
    },
    onCloseAutoFocus: (event) => {
      onCloseAutoFocus?.(event);
      const target = opener.current;
      opener.current = null;
      if (event.defaultPrevented || !target?.isConnected) return;
      event.preventDefault();
      target.focus({ preventScroll: true });
    },
  };
}
