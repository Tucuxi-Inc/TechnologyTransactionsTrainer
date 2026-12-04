// The temp-folder guard (ruling T35-b): a run counts only the folders its own run made, named with its run id, and lists
// the temp directory once. Proved by making folders with mkdtemp in the system temp directory and removing each by the
// exact path mkdtemp gave back; no removal code is changed, and nothing else in the temp directory is touched.
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inject } from 'vitest';
import type { TestProject } from 'vitest/node';
import setup from './test-temp-guard';
import { tempPrefix } from './test-temp';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, readdirSync: vi.fn(actual.readdirSync) };
});

/** A stand-in for the project the guard is given: it records what is provided. */
function project() {
  const provided: Record<string, unknown> = {};
  return { provided, p: { provide: (key: string, value: unknown) => void (provided[key] = value) } as unknown as TestProject };
}

/** Folders this test made, removed by their exact paths whatever happens. */
const made: string[] = [];
const make = (prefix: string) => {
  const dir = fs.mkdtempSync(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('the temp-folder guard', () => {
  test('it gives its run an id the workers can read, and the prefix carries it', () => {
    const { provided, p } = project();
    setup(p);
    const run = provided.tttTempRun;
    expect(typeof run).toBe('string');
    expect(run).toMatch(/^[a-z0-9]+$/);
    // This run's own id, as the tests see it.
    expect(tempPrefix('app')).toMatch(new RegExp(`^ttt-app-${inject('tttTempRun')}-$`));
    expect(tempPrefix('suite')).toMatch(/^ttt-suite-[a-z0-9]+-$/);
  });

  test('a folder its own run left behind fails it, naming the folder; once removed, it passes', () => {
    const { provided, p } = project();
    const teardown = setup(p);
    const dir = make(`ttt-app-${provided.tttTempRun}-left-`);
    const name = dir.slice(dir.lastIndexOf('/') + 1);
    expect(() => teardown()).toThrow(name);
    fs.rmSync(dir, { recursive: true, force: true });
    expect(() => teardown()).not.toThrow();
  });

  test('a folder another run made meanwhile, or one with no run id, does not fail it', () => {
    const { p } = project();
    const teardown = setup(p);
    make('ttt-app-otherrun-left-');
    make('ttt-suite-');
    expect(() => teardown()).not.toThrow();
  });

  test('it lists the temp directory once, at the end, and not at the start', () => {
    const list = vi.mocked(fs.readdirSync);
    list.mockClear();
    const { p } = project();
    const teardown = setup(p);
    expect(list).not.toHaveBeenCalled();
    teardown();
    expect(list).toHaveBeenCalledTimes(1);
  });
});
