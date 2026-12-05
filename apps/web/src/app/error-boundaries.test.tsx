import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import AppError from './(app)/error';
import GlobalError from './global-error';

/** SCREENS S25 (500): the route and root error boundaries (P14; previously checked by hand). */
describe('error boundaries (S25)', () => {
  it('route boundary: heading, retry and a way back to the dashboard', async () => {
    const retry = vi.fn();
    render(
      <AppError error={Object.assign(new Error('boom'), { digest: 'abc123' })} retry={retry} />,
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Something went wrong on our side' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to dashboard' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
    expect(screen.queryByText('boom')).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('root boundary: its own document with retry, dashboard link and the error id only', () => {
    const html = renderToStaticMarkup(
      <GlobalError
        error={Object.assign(new Error('secret detail'), { digest: 'd1g3st' })}
        retry={vi.fn()}
      />,
    );
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('Something went wrong on our side');
    expect(html).toContain('Try again');
    expect(html).toContain('href="/dashboard"');
    expect(html).toContain('d1g3st');
    expect(html).not.toContain('secret detail');
  });
});
