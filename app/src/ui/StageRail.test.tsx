import { fireEvent, render, screen } from '@testing-library/react';
import { StageRail, type Stage } from './StageRail';

test('names the current stage for screen readers', () => {
  render(<StageRail current="advise" />);
  expect(screen.getByRole('img')).toHaveAccessibleName('Stage 3 of 4: Advise');
});

test('the second stage is spelled Analyze, for the eye and for screen readers', () => {
  render(<StageRail current="analyse" />);
  expect(screen.getByRole('img')).toHaveAccessibleName('Stage 2 of 4: Analyze');
});

test('shows all four stage names', () => {
  const { container } = render(<StageRail current="frame" />);
  expect([...container.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['Frame', 'Analyze', 'Advise', 'Reflect']);
});

test.each([['frame', 0], ['analyse', 1], ['advise', 2], ['reflect', 3]] as [Stage, number][])(
  'at %s, earlier pools are filled, only the current pool carries the lantern, later pools are empty',
  (current, idx) => {
    const { container } = render(<StageRail current={current} />);
    const pools = [...container.querySelectorAll('circle.pool')];
    expect(pools).toHaveLength(4);
    pools.forEach((p, i) => {
      expect(p.classList.contains('done')).toBe(i < idx);
      expect(p.classList.contains('cur')).toBe(i === idx);
    });
    expect(container.querySelectorAll('circle.halo')).toHaveLength(1);
    expect(container.querySelectorAll('path.flowed')).toHaveLength(idx);
  },
);

test('colours come from variables, never hard-coded', () => {
  const { container } = render(<StageRail current="analyse" />);
  expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,6}/i);
});

test('only a change of stage animates the flow', () => {
  const { container, rerender } = render(<StageRail current="frame" />);
  expect(container.querySelector('.advancing')).toBeNull();
  rerender(<StageRail current="analyse" />);
  expect(container.querySelector('.advancing')).not.toBeNull();
});

/**
 * The end of a CSS animation as React hears it: jsdom has no AnimationEvent, so React listens for the prefixed name
 * there and for animationend in a browser. Both are sent; the handler is the same either way.
 */
function animationEnd(el: Element) {
  fireEvent.animationEnd(el);
  fireEvent(el, new Event('webkitAnimationEnd', { bubbles: true }));
}

test('the flow of a change of stage is not cut short when the rail draws again before its animation ends', () => {
  const { container, rerender } = render(<StageRail current="analyse" />);
  rerender(<StageRail current="advise" />);
  // Anything on the page that draws the rail again (a save settling, a key typed) leaves the flow running.
  rerender(<StageRail current="advise" />);
  rerender(<StageRail current="advise" />);
  const seg = container.querySelector('path.seg.advancing');
  const halo = container.querySelector('circle.halo.advancing') as SVGCircleElement | null;
  expect(seg).not.toBeNull();
  expect(halo).not.toBeNull();
  expect(halo!.style.getPropertyValue('--from')).toBe('-70px');
  // The halo's animation is the later to end: then the flow is over, and the marks go.
  animationEnd(halo!);
  expect(container.querySelector('.advancing')).toBeNull();
  // The next change of stage flows again.
  rerender(<StageRail current="reflect" />);
  expect(container.querySelector('circle.halo.advancing')).not.toBeNull();
});

test('going back a stage does not flow', () => {
  const { container, rerender } = render(<StageRail current="advise" />);
  rerender(<StageRail current="analyse" />);
  expect(container.querySelector('.advancing')).toBeNull();
});

test('a second advance during the first flow is a flow of its own: it starts again, and the first one ending does not end it', () => {
  const { container, rerender } = render(<StageRail current="analyse" />);
  rerender(<StageRail current="advise" />);
  const first = container.querySelector('circle.halo.advancing')!;
  // The next stage arrives before the first halo has finished.
  rerender(<StageRail current="reflect" />);
  const second = container.querySelector('circle.halo.advancing') as SVGCircleElement | null;
  expect(second).not.toBeNull();
  // A new element, so the browser starts its animation from the beginning.
  expect(second).not.toBe(first);
  expect(second!.style.getPropertyValue('--from')).toBe('-70px');
  expect(container.querySelector('path.seg.advancing')!.getAttribute('d')).toBe('M26 166 C 0 190, 0 212, 26 236');
  // The first flow's end, heard late, leaves the second running.
  animationEnd(first);
  expect(container.querySelector('circle.halo.advancing')).not.toBeNull();
  animationEnd(container.querySelector('circle.halo.advancing')!);
  expect(container.querySelector('.advancing')).toBeNull();
});
