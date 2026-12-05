import { useRef, useState, type ReactNode } from 'react';

type AutoFocusHandler = (event: Event) => void;

/** The element to refocus: the focused element, or the trigger of the menu it sits in. */
function openerOf(active: Element | null): HTMLElement | null {
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  const menu = active.closest('[role="menu"]');
  const triggerId = menu?.getAttribute('aria-labelledby');
  const trigger = triggerId ? document.getElementById(triggerId) : null;
  return trigger ?? active;
}

/**
 * Reads the focused element while the dialog content first renders — before React's `autoFocus`
 * or Radix's FocusScope moves focus into it (Radix skips `onOpenAutoFocus` when an `autoFocus`
 * field already holds focus).
 */
function OpenerCapture({ onCapture }: { onCapture: (opener: HTMLElement | null) => void }) {
  useState(() => {
    onCapture(openerOf(document.activeElement));
    return null;
  });
  return null;
}

/**
 * Radix Dialog returns focus on close only to its own `<Dialog.Trigger>`. Most of our dialogs and
 * sheets are opened from state (a button's onClick, a menu item, a keyboard shortcut), so without
 * this focus fell back to <body> and keyboard and screen-reader users lost their place
 * (WCAG 2.4.3, P14 keyboard pass). Remember what had focus when the dialog opened and give focus
 * back to it when it closes; if that element has gone, keep Radix's default. A dialog opened from a
 * menu item gives focus to the menu's trigger: the item is gone once the menu closes.
 *
 * Render `capture` inside the Radix Content and spread `onCloseAutoFocus` on it.
 */
export function useReturnFocus(onCloseAutoFocus?: AutoFocusHandler): {
  capture: ReactNode;
  onCloseAutoFocus: AutoFocusHandler;
} {
  const opener = useRef<HTMLElement | null>(null);
  return {
    capture: (
      <OpenerCapture
        onCapture={(element) => {
          opener.current = element;
        }}
      />
    ),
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
