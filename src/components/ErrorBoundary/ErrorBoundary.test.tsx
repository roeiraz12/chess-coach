import { render, screen } from '@testing-library/react';
import { ErrorBoundary } from './ErrorBoundary';

function Broken(): never {
  throw new Error('broken page');
}

describe('ErrorBoundary', () => {
  it('shows a message instead of a white screen, and another page works again', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { rerender } = render(
      <ErrorBoundary path="/library">
        <Broken />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('משהו השתבש');
    expect(screen.getByRole('button', { name: 'טעינה מחדש' })).toBeInTheDocument();
    rerender(<ErrorBoundary path="/more">more</ErrorBoundary>);
    expect(screen.getByText('more')).toBeInTheDocument();
    quiet.mockRestore();
  });
});
