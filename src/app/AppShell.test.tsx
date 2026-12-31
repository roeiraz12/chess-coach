import 'fake-indexeddb/auto';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { AppRoutes } from './routes';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('app shell', () => {
  it('shows the five bottom-nav items in order', () => {
    renderAt('/');
    const nav = screen.getByRole('navigation', { name: 'ניווט ראשי' });
    const labels = [...nav.querySelectorAll('a')].map((a) => a.textContent);
    expect(labels).toEqual(['בית', 'ספרייה', 'ניתוח', 'פרופיל', 'עוד']);
  });

  it('marks the current page and navigates', async () => {
    renderAt('/');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('בית');
    await userEvent.click(screen.getByRole('link', { name: /ספרייה/ }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('ספרייה');
    expect(screen.getByRole('link', { name: /ספרייה/ })).toHaveAttribute('aria-current', 'page');
  });

  it('reaches the lab from "more"', () => {
    renderAt('/more');
    expect(screen.getByRole('link', { name: /ניסויים/ })).toHaveAttribute('href', '/lab');
  });

  it('an address the app does not have opens the home page', () => {
    renderAt('/no/such/page');
    expect(screen.getByRole('link', { name: /בית/ })).toHaveAttribute('aria-current', 'page');
  });
});
