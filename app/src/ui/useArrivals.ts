import { useRef } from 'react';

/**
 * Which keys arrived after the first render. Things already there when a screen opens (a
 * resumed session, saved habits) do not move; only what the learner's actions add does.
 */
export function useArrivals(keys: string[]): (key: string) => boolean {
  const first = useRef<Set<string> | null>(null);
  if (first.current === null) first.current = new Set(keys);
  const seen = first.current;
  return (key) => !seen.has(key);
}
