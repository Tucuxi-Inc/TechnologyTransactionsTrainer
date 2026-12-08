// The notices page shows the code vendored inside a bundled package (1.1.0, ruling of 2026-12-08): core-js, named as inside
// pdfjs-dist, with its licence text, on the web and in the Mac app. Without it the app ships core-js without the MIT notice.
import { render, screen } from '@testing-library/react';
import { mockIPC } from '@tauri-apps/api/mocks';
import { THIRD_PARTY } from '@/legal/third-party';
import { NoticesPage } from './NoticesPage';

afterEach(() => {
  const w = window as unknown as Record<string, unknown>;
  delete w.__TAURI_INTERNALS__;
  delete w.__TAURI_EVENT_PLUGIN_INTERNALS__;
});

async function expectVendoredShown() {
  expect(THIRD_PARTY.npmVendored.length).toBeGreaterThan(0);
  for (const g of THIRD_PARTY.npmVendored) {
    const p = g.packages[0];
    const row = await screen.findByText((_, el) => el?.tagName === 'LI' && el.textContent === `${p.name} ${p.version} (${p.licence})`, {}, { timeout: 5000 });
    expect(row).toBeVisible();
    expect(row.textContent).toBe('core-js (included inside pdfjs-dist) 3.51.0 (MIT)');
    expect(screen.getAllByText((_, el) => el?.tagName === 'PRE' && el.textContent === g.text)).toHaveLength(1);
    expect(g.text).toContain('© 2013–2025 Denis Pushkarev (zloirock.ru), 2025–2026 CoreJS Company (core-js.io). All rights reserved.');
  }
}

test('on the web the page names core-js as included inside pdfjs-dist, with its licence text', async () => {
  render(<NoticesPage onBack={vi.fn()} />);
  await expectVendoredShown();
});

test('in the Mac app the page shows it too', async () => {
  mockIPC(() => null);
  render(<NoticesPage onBack={vi.fn()} />);
  await expectVendoredShown();
});
