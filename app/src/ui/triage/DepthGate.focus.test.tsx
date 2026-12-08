// The depth gate's wait (draft triage, Task 21): while it reads the triages before a session opens, the session's waiting line shows
// and holds focus, so focus never rests on nothing (e2e/dynamic.spec.ts's keyboard walk found it resting on the page for ~20 frames).
import { render, screen } from '@testing-library/react';
import { ScriptedProvider } from '@/provider/scripted';
import { GETTING_READY } from '@/ui/session/SessionView';
import { DepthGate } from './DepthGate';

test('while the triages are read, the waiting line shows and has focus; a session no triage links to then passes', async () => {
  let release: (v: unknown[]) => void = () => {};
  const store = { allTriages: () => new Promise<unknown[]>((r) => (release = r)), saveTriage: vi.fn(), getSession: async () => undefined } as never;
  const onPass = vi.fn();
  render(<DepthGate store={store} provider={new ScriptedProvider([])} sessionId="sess-1" onPass={onPass} onBack={vi.fn()} />);
  const line = screen.getByRole('status');
  expect(line).toHaveTextContent(GETTING_READY);
  expect(document.activeElement).toBe(line);
  release([]);
  await vi.waitFor(() => expect(onPass).toHaveBeenCalledWith(undefined));
}); // fails if the gate shows nothing, or its line does not take focus, while it reads
