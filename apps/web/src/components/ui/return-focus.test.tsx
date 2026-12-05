import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from './sheet';

function StateDialog({
  kind,
  autoFocus = false,
}: {
  kind: 'dialog' | 'sheet';
  autoFocus?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Open
      </button>
      {kind === 'dialog' ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogTitle>Title</DialogTitle>
            <DialogDescription>Body</DialogDescription>
            {/* autoFocus reproduces RenameDialog: Radix then skips onOpenAutoFocus. */}
            <input aria-label="Field" autoFocus={autoFocus} />
          </DialogContent>
        </Dialog>
      ) : (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent>
            <SheetTitle>Title</SheetTitle>
            <SheetDescription>Body</SheetDescription>
            <input aria-label="Field" />
          </SheetContent>
        </Sheet>
      )}
    </>
  );
}

describe('dialog focus return (WCAG 2.4.3, P14)', () => {
  it.each([
    ['dialog', false],
    ['sheet', false],
    ['dialog with an autoFocus field', true],
  ] as const)(
    '%s opened from state gives focus back to the opener on Escape',
    async (label, autoFocus) => {
      const user = userEvent.setup();
      render(<StateDialog kind={label === 'sheet' ? 'sheet' : 'dialog'} autoFocus={autoFocus} />);
      const opener = screen.getByRole('button', { name: 'Open' });
      await user.click(opener);
      await waitFor(() => {
        expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
      });
      await act(async () => {
        await user.keyboard('{Escape}');
      });
      await waitFor(() => {
        expect(opener).toHaveFocus();
      });
    },
  );
});
