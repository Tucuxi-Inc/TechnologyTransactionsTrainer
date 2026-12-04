import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { FOCUS } from '@/ui/focus';

/**
 * A heading that takes focus when it mounts, without scrolling, so a keyboard or screen-reader
 * learner starts where the new screen or stage begins. The session's stage heading and every
 * first-run screen use it. It takes focus in the commit that shows it (a layout effect), so focus never rests on
 * the page between the screen it replaces going and this one arriving.
 */
export function FocusHeading({
  children,
  className = '',
  style,
  id,
  autoFocus = true,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  id?: string;
  /** False where the screen puts focus elsewhere as it opens (the explainer, returning to the place the learner left it). */
  autoFocus?: boolean;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (autoFocus) ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <h2 ref={ref} id={id} tabIndex={-1} data-stage-heading="" className={`${className} ${FOCUS}`} style={style}>
      {children}
    </h2>
  );
}
