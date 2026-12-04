import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openStore, type Store } from '@/store/db';
import { Shell } from './Shell';

/** A system setting the test can turn: `set(true)` is dark. Listeners are counted so a leak shows. */
function stubSystem(dark: boolean) {
  let now = dark;
  const listeners = new Set<() => void>();
  window.matchMedia = ((q: string) => ({
    get matches() { return q.includes('dark') ? now : !now; },
    media: q, onchange: null,
    addEventListener: (_: string, l: () => void) => { listeners.add(l); },
    removeEventListener: (_: string, l: () => void) => { listeners.delete(l); },
    addListener() {}, removeListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  return {
    listeners,
    set(v: boolean) { now = v; for (const l of [...listeners]) l(); },
  };
}

let store: Store;
beforeEach(async () => {
  document.documentElement.removeAttribute('data-theme');
  stubSystem(false);
  store = await openStore();
  await store.eraseAll();
});

test('with no stored choice and a dark system the app opens dark, and with a light one light', async () => {
  stubSystem(true);
  const dark = render(<Shell store={store}><p>body</p></Shell>);
  // Before the settings have loaded the page is as index.html has it.
  expect(document.documentElement.dataset.theme).toBe('dawn');
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('lamplight'));
  dark.unmount();
  stubSystem(false);
  render(<Shell store={store}><p>body</p></Shell>);
  await store.getSettings();
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dawn'));
  expect((await store.getSettings()).theme).toBeNull();
});

test('a change of the system\'s setting is followed while no choice is stored, and the listening stops on unmount', async () => {
  const sys = stubSystem(false);
  const view = render(<Shell store={store}><p>body</p></Shell>);
  await waitFor(() => expect(sys.listeners.size).toBe(1));
  await store.getSettings();
  act(() => sys.set(true));
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('lamplight'));
  act(() => sys.set(false));
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dawn'));
  view.unmount();
  expect(sys.listeners.size).toBe(0);
});

function olderListenerSystem(dark: boolean) {
  let now = dark;
  const listeners = new Set<() => void>();
  window.matchMedia = ((q: string) => ({
    get matches() { return q.includes('dark') ? now : !now; },
    media: q, onchange: null,
    addListener: (l: () => void) => { listeners.add(l); },
    removeListener: (l: () => void) => { listeners.delete(l); },
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  return { listeners, set(v: boolean) { now = v; for (const l of [...listeners]) l(); } };
}

test('the app opens when the media query has only the older listener, and a change is still followed', async () => {
  const sys = olderListenerSystem(false);
  const view = render(<Shell store={store}><p>body</p></Shell>);
  expect(screen.getByText('body')).toBeInTheDocument();
  await waitFor(() => expect(sys.listeners.size).toBe(1));
  await store.getSettings();
  act(() => sys.set(true));
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('lamplight'));
  view.unmount();
  expect(sys.listeners.size).toBe(0);
});

test('the app opens when the media query has no listener at all, and when matchMedia is missing', async () => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('dark'), media: q })) as unknown as typeof window.matchMedia;
  const first = render(<Shell store={store}><p>body</p></Shell>);
  expect(screen.getByText('body')).toBeInTheDocument();
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('lamplight'));
  first.unmount();
  // @ts-expect-error a browser with no matchMedia
  delete window.matchMedia;
  document.documentElement.setAttribute('data-theme', 'lamplight');
  render(<Shell store={store}><p>body</p></Shell>);
  expect(screen.getByText('body')).toBeInTheDocument();
  await store.getSettings();
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dawn'));
});

test('a choice made after the system was being followed stops the listening', async () => {
  const sys = stubSystem(false);
  render(<Shell store={store}><p>body</p></Shell>);
  await waitFor(() => expect(sys.listeners.size).toBe(1));
  await userEvent.click(screen.getByRole('button', { name: /lamplight/i }));
  await waitFor(() => expect(sys.listeners.size).toBe(0));
});

test('a stored choice holds against the system, both ways', async () => {
  const sys = stubSystem(true);
  await store.saveSettings({ theme: 'dawn' });
  const first = render(<Shell store={store}><p>body</p></Shell>);
  await store.getSettings();
  await new Promise((r) => setTimeout(r, 20));
  expect(document.documentElement.dataset.theme).toBe('dawn');
  act(() => sys.set(false));
  act(() => sys.set(true));
  expect(document.documentElement.dataset.theme).toBe('dawn');
  first.unmount();

  const sys2 = stubSystem(false);
  await store.saveSettings({ theme: 'lamplight' });
  render(<Shell store={store}><p>body</p></Shell>);
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('lamplight'));
  act(() => sys2.set(true));
  act(() => sys2.set(false));
  expect(document.documentElement.dataset.theme).toBe('lamplight');
});

test('the app\'s own control stores the look picked as a choice, and the system no longer moves it', async () => {
  const sys = stubSystem(true);
  render(<Shell store={store}><p>body</p></Shell>);
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('lamplight'));
  await userEvent.click(screen.getByRole('button', { name: /dawn/i }));
  expect(document.documentElement.dataset.theme).toBe('dawn');
  await waitFor(async () => expect((await store.getSettings()).theme).toBe('dawn'));
  act(() => sys.set(false));
  act(() => sys.set(true));
  expect(document.documentElement.dataset.theme).toBe('dawn');
  await userEvent.click(screen.getByRole('button', { name: /lamplight/i }));
  await waitFor(async () => expect((await store.getSettings()).theme).toBe('lamplight'));
});

test('reopens in the learner\'s saved theme', async () => {
  await store.saveSettings({ theme: 'lamplight' });
  render(<Shell store={store}><p>body</p></Shell>);
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('lamplight'));
});

test('shows the title, a help button and its children', () => {
  render(<Shell store={store} onHelp={() => {}}><p>body text</p></Shell>);
  expect(screen.getByRole('heading', { name: 'Technology Transactions Trainer' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Help' })).toHaveTextContent('?');
  expect(screen.getByText('body text')).toBeInTheDocument();
});

test('a failed settings load leaves the app in dawn, whatever the system says, and usable', async () => {
  stubSystem(true);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const failing: Store = { ...store, getSettings: () => Promise.reject(new Error('idb down')) };
  render(<Shell store={failing}><p>body</p></Shell>);
  await waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
  expect(document.documentElement.dataset.theme).toBe('dawn');
  await userEvent.click(screen.getByRole('button', { name: /lamplight/i }));
  expect(document.documentElement.dataset.theme).toBe('lamplight');
  warn.mockRestore();
});

test('a failed save keeps the chosen theme on screen and warns once', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const failing: Store = { ...store, saveSettings: () => Promise.reject(new Error('quota')) };
  render(<Shell store={failing}><p>body</p></Shell>);
  await userEvent.click(screen.getByRole('button', { name: /lamplight/i }));
  await waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
  expect(document.documentElement.dataset.theme).toBe('lamplight');
  expect(screen.getByRole('button', { name: /dawn/i })).toBeInTheDocument();
  warn.mockRestore();
});

test('a settings load that resolves after the click does not overwrite the choice', async () => {
  let release!: (s: Awaited<ReturnType<Store['getSettings']>>) => void;
  const stale = await store.getSettings(); // no choice stored
  const slow: Store = { ...store, getSettings: () => new Promise((r) => { release = r; }) };
  render(<Shell store={slow}><p>body</p></Shell>);
  await userEvent.click(screen.getByRole('button', { name: /lamplight/i }));
  release(stale);
  await store.getSettings();
  await new Promise((r) => setTimeout(r, 0));
  expect(document.documentElement.dataset.theme).toBe('lamplight');
  expect(screen.getByRole('button', { name: /dawn/i })).toBeInTheDocument();
});

test('the header switch names the other look: Switch to Lamplight in River at dawn, Switch to River at dawn in Lamplight', async () => {
  render(<Shell store={store}><p>body</p></Shell>);
  await store.getSettings();
  await userEvent.click(await screen.findByRole('button', { name: 'Switch to Lamplight' }));
  expect(document.documentElement.dataset.theme).toBe('lamplight');
  const back = screen.getByRole('button', { name: 'Switch to River at dawn' });
  expect(screen.queryByRole('button', { name: 'Switch to Dawn' })).toBeNull();
  await userEvent.click(back);
  expect(document.documentElement.dataset.theme).toBe('dawn');
  expect(screen.getByRole('button', { name: 'Switch to Lamplight' })).toBeInTheDocument();
});

test('the Settings button calls onSettings, and is not there when there is no handler', async () => {
  const onSettings = vi.fn();
  const { unmount } = render(<Shell store={store} onSettings={onSettings}><p>body</p></Shell>);
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
  expect(onSettings).toHaveBeenCalledTimes(1);
  unmount();
  render(<Shell store={store}><p>body</p></Shell>);
  expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
});

test('a reread takes the look now stored, over a choice made before it', async () => {
  const { rerender } = render(<Shell store={store}><p>body</p></Shell>);
  await userEvent.click(await screen.findByRole('button', { name: 'Switch to Lamplight' }));
  await waitFor(async () => expect((await store.getSettings()).theme).toBe('lamplight'));
  // The settings are replaced underneath (an erase): no choice is stored, so the look is the system's (light here).
  await store.eraseAll();
  rerender(<Shell store={store} reread={1}><p>body</p></Shell>);
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dawn'));
  // An import that holds a choice: that choice.
  await store.saveSettings({ theme: 'lamplight' });
  rerender(<Shell store={store} reread={2}><p>body</p></Shell>);
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('lamplight'));
});

test('the "?" button calls onHelp, and is not there when there is no handler', async () => {
  const onHelp = vi.fn();
  const { unmount } = render(<Shell store={store} onHelp={onHelp}><p>body</p></Shell>);
  await userEvent.click(screen.getByRole('button', { name: 'Help' }));
  expect(onHelp).toHaveBeenCalledTimes(1);
  unmount();
  render(<Shell store={store}><p>body</p></Shell>);
  expect(screen.queryByRole('button', { name: 'Help' })).toBeNull();
});
