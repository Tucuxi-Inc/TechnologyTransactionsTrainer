// The heading over the mentor's acknowledgement: a written or bundled session's, and an own session's (ruling T26-l).
import { render, screen } from '@testing-library/react';
import { GotRight, OWN_GOT_RIGHT_HEADING } from './GotRight';

test('a written or bundled session keeps "What you got right"', () => {
  render(<GotRight texts={['You named support.']} />);
  expect(screen.getByRole('region', { name: 'What you got right' })).toHaveTextContent('You named support.');
});

test('an own session says "Where it showed", and never "What you got right"', () => {
  expect(OWN_GOT_RIGHT_HEADING).toBe('Where it showed');
  render(<GotRight texts={['You named support.']} own />);
  expect(screen.getByRole('region', { name: 'Where it showed' })).toHaveTextContent('You named support.');
  expect(screen.queryByText('What you got right')).toBeNull();
});
