// The 3D view's loader (load-map3d.ts): one import, kept once it succeeds, and a failed one tried again, never kept.
import { retrying } from './load-map3d';

test('a failed import of the 3D view is tried again at the next opening, and a successful one is kept', async () => {
  const importer = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('module');
  const m = retrying(importer);
  expect(m.loaded()).toBeNull();
  await expect(m.load()).rejects.toThrow('offline');
  expect(m.loaded()).toBeNull();
  // Tried again: a new import, which now arrives.
  await expect(m.load()).resolves.toBe('module');
  expect(importer).toHaveBeenCalledTimes(2);
  expect(m.loaded()).toBe('module');
  // Kept: no further import.
  await expect(m.load()).resolves.toBe('module');
  expect(importer).toHaveBeenCalledTimes(2);
});

test('two openings while one import is under way share it', async () => {
  let done!: (v: string) => void;
  const importer = vi.fn(() => new Promise<string>((r) => (done = r)));
  const m = retrying(importer);
  const a = m.load();
  const b = m.load();
  done('module');
  expect(await a).toBe('module');
  expect(await b).toBe('module');
  expect(importer).toHaveBeenCalledTimes(1);
});
