// The notices page (M4 Task 8): the Public Reasoning Mapper's acknowledgement, with its link opened through openOutside, then the
// licences of what the app is made of. It reads and writes nothing and makes no call: its text is in the build.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { THIRD_PARTY } from '@/legal/third-party';
import { MAPPER_ACK, MAPPER_ACK_LINK, NOTICES_HEADING } from '@/ui/copy-batch-11';
import { OUTSIDE_LINK_FAILED } from '@/ui/copy-batch-9';
import { MAPPER_URL } from '@/ui/explain/Story';
import { NoticesPage } from './NoticesPage';

let calls: Array<{ cmd: string; args: Record<string, unknown> }>;
let fail: boolean;
function onMac() {
  mockIPC((cmd, args) => {
    calls.push({ cmd, args: args as Record<string, unknown> });
    if (fail && cmd === 'open_outside') throw new Error('open_outside failed');
    return null;
  });
}
beforeEach(() => {
  calls = [];
  fail = false;
});
afterEach(() => {
  const w = window as unknown as Record<string, unknown>;
  delete w.__TAURI_INTERNALS__;
  delete w.__TAURI_EVENT_PLUGIN_INTERNALS__;
  vi.restoreAllMocks();
});

const crate = THIRD_PARTY.crates.flatMap((g) => g.packages).find((p) => p.name === 'objc2')!;
const npm = THIRD_PARTY.npm.flatMap((g) => g.packages).find((p) => p.name === 'zod')!;

test('the page opens on its heading, M136, and says the method comes from the Public Reasoning Mapper, with the link', async () => {
  render(<NoticesPage onBack={vi.fn()} />);
  expect(screen.getByRole('heading', { name: NOTICES_HEADING })).toHaveFocus();
  expect(NOTICES_HEADING).toBe('Notices');
  const line = screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === MAPPER_ACK);
  const link = within(line).getByRole('link', { name: MAPPER_ACK_LINK });
  expect(link).toHaveAttribute('href', MAPPER_URL);
});

test('on the web the link goes through openOutside: a new window with no opener, and the page is not left', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  render(<NoticesPage onBack={vi.fn()} />);
  const link = screen.getByRole('link', { name: MAPPER_ACK_LINK });
  // fireEvent returns false when the click's default was prevented: the page itself is not navigated away.
  expect(fireEvent.click(link)).toBe(false);
  expect(open).toHaveBeenCalledExactlyOnceWith(MAPPER_URL, '_blank', 'noopener,noreferrer');
});

test('in the Mac app the link is handed to the Mac to open, and a refusal says so', async () => {
  onMac();
  const user = userEvent.setup();
  render(<NoticesPage onBack={vi.fn()} />);
  await user.click(screen.getByRole('link', { name: MAPPER_ACK_LINK }));
  await waitFor(() => expect(calls.filter((c) => c.cmd === 'open_outside')).toEqual([{ cmd: 'open_outside', args: { url: MAPPER_URL } }]));
  expect(screen.queryByText(OUTSIDE_LINK_FAILED)).toBeNull();
  fail = true;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await user.click(screen.getByRole('link', { name: MAPPER_ACK_LINK }));
  await waitFor(() => expect(screen.getByText(OUTSIDE_LINK_FAILED)).toBeInTheDocument());
});

test('the licences of what the app is made of are shown, each with its text', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  render(<NoticesPage onBack={vi.fn()} />);
  const row = await screen.findByText((_, el) => el?.tagName === 'LI' && el.textContent === `${npm.name} ${npm.version} (${npm.licence})`, {}, { timeout: 5000 });
  expect(row).toBeVisible();
  const group = THIRD_PARTY.npm.find((g) => g.packages.includes(npm))!;
  expect(screen.getAllByText((_, el) => el?.tagName === 'PRE' && el.textContent === group.text).length).toBeGreaterThan(0);
  // Every npm package is named on the page.
  for (const g of THIRD_PARTY.npm) for (const p of g.packages) expect(screen.getByText((_, el) => el?.tagName === 'LI' && el.textContent?.startsWith(`${p.name} ${p.version} (`) === true), `${p.name}`).toBeDefined();
  expect(fetchSpy).not.toHaveBeenCalled();
});

test('the crates the Mac app links are shown in the Mac app only', async () => {
  const { unmount } = render(<NoticesPage onBack={vi.fn()} />);
  await screen.findByText((_, el) => el?.tagName === 'LI' && el.textContent?.startsWith(`${npm.name} ${npm.version} (`) === true, {}, { timeout: 5000 });
  expect(screen.queryByText((_, el) => el?.tagName === 'LI' && el.textContent?.startsWith(`${crate.name} ${crate.version} (`) === true)).toBeNull();
  unmount();
  onMac();
  render(<NoticesPage onBack={vi.fn()} />);
  expect(await screen.findByText((_, el) => el?.tagName === 'LI' && el.textContent === `${crate.name} ${crate.version} (${crate.licence})`, {}, { timeout: 5000 })).toBeVisible();
});

test('the standard licence texts the crates point to are shown in the Mac app only, each once under its licence', async () => {
  const { heading, texts } = THIRD_PARTY.standardTexts;
  const { unmount } = render(<NoticesPage onBack={vi.fn()} />);
  await screen.findByText((_, el) => el?.tagName === 'LI' && el.textContent?.startsWith(`${npm.name} ${npm.version} (`) === true, {}, { timeout: 5000 });
  expect(screen.queryByRole('heading', { name: heading })).toBeNull();
  unmount();
  onMac();
  render(<NoticesPage onBack={vi.fn()} />);
  const section = (await screen.findByRole('heading', { name: heading }, { timeout: 5000 })).closest('section')!;
  expect(texts.length).toBeGreaterThan(0);
  for (const t of texts) {
    const sub = within(section).getByRole('heading', { name: t.licence }).closest('section')!;
    expect(within(sub).getByText(t.note)).toBeVisible();
    expect(within(sub).getAllByText((_, el) => el?.tagName === 'PRE' && el.textContent === t.text)).toHaveLength(1);
  }
  expect(within(section).getAllByText((_, el) => el?.tagName === 'PRE')).toHaveLength(texts.length);
});

test('Back runs the page it was opened from', async () => {
  const onBack = vi.fn();
  render(<NoticesPage onBack={onBack} />);
  await userEvent.setup().click(screen.getByRole('button', { name: 'Back' }));
  expect(onBack).toHaveBeenCalledOnce();
});

test('the page says nothing of where these particular habits came from', async () => {
  render(<NoticesPage onBack={vi.fn()} />);
  await screen.findByText((_, el) => el?.tagName === 'LI' && el.textContent?.startsWith(`${npm.name} `) === true, {}, { timeout: 5000 });
  const text = document.body.textContent ?? '';
  expect(text).not.toMatch(/\b(emails?|corpus)\b/i);
});
