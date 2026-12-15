import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AboutPage, SOURCE_URL } from './AboutPage';

describe('about page', () => {
  it('links to the source code and lists every part with its license', () => {
    render(
      <MemoryRouter>
        <AboutPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'קוד המקור' })).toHaveAttribute('href', SOURCE_URL);
    const stockfish = screen.getByRole('link', { name: /Stockfish 19/ });
    expect(stockfish).toHaveTextContent('GPL-3.0');
    for (const name of ['chessops', 'chessground', 'Dexie', 'cburnett']) {
      expect(screen.getByRole('link', { name: new RegExp(name) })).toBeInTheDocument();
    }
    expect(screen.getByRole('link', { name: 'COPYING.txt' })).toHaveAttribute(
      'href',
      '/engine/sf-19.0.1/COPYING.txt',
    );
  });
});
