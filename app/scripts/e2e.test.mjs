// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { lockPathFor, runE2E, takeLock, UPTIME_FILE, withLock } from './e2e.mjs';

// Every test locks a path inside a temp folder of its own, never the real lock. (The folder is left to the system's temp cleaning.)
const lockIn = () => join(mkdtempSync(join(tmpdir(), 'ttt-e2e-test-')), 'run.lock');
const LINE = /^Another end-to-end run of this checkout is in progress \(pid 4242, started \d\d:\d\d\)\. Nothing was built and no test results were touched\.$/;

describe('the run lock', () => {
  test('a free lock is taken, holds the pid, and is released', () => {
    const path = lockIn();
    const lock = takeLock(path, { pid: 111 });
    expect(lock).toMatchObject({ ok: true, stale: false });
    expect(JSON.parse(readFileSync(path, 'utf8')).pid).toBe(111);
    lock.release();
    expect(existsSync(path)).toBe(false);
  });

  test('a lock held by a live pid refuses with the line, and leaves the lock as it was', () => {
    const path = lockIn();
    writeFileSync(path, JSON.stringify({ pid: 4242, started: new Date().toISOString() }));
    const before = readFileSync(path, 'utf8');
    const lock = takeLock(path, { pid: 111, alive: (p) => p === 4242 });
    expect(lock.ok).toBe(false);
    expect(lock.line).toMatch(LINE);
    expect(readFileSync(path, 'utf8')).toBe(before);
  });

  test('a lock held by a dead pid is taken over', () => {
    const path = lockIn();
    writeFileSync(path, JSON.stringify({ pid: 4242, started: new Date().toISOString() }));
    const lock = takeLock(path, { pid: 111, alive: () => false });
    expect(lock).toMatchObject({ ok: true, stale: true });
    expect(JSON.parse(readFileSync(path, 'utf8')).pid).toBe(111);
  });

  test('a refused run does not start the child; the lock is released when the child exits non-zero, or throws', async () => {
    const path = lockIn();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    writeFileSync(path, JSON.stringify({ pid: 4242, started: new Date().toISOString() }));
    const never = vi.fn(async () => 0);
    expect(await withLock(path, never, { alive: () => true })).toBe(1);
    expect(never).not.toHaveBeenCalled();
    writeFileSync(path, JSON.stringify({ pid: 4242, started: new Date().toISOString() }));
    expect(await withLock(path, async () => 0, { alive: () => false })).toBe(0);
    expect(existsSync(path)).toBe(false);
    expect(await withLock(path, async () => {
      expect(existsSync(path)).toBe(true);
      return 3;
    })).toBe(3);
    expect(existsSync(path)).toBe(false);
    await expect(withLock(path, async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(existsSync(path)).toBe(false);
    err.mockRestore();
  });

  test('the real lock path is in the temp folder, per checkout, and names no folder of the user', () => {
    const a = lockPathFor(tmpdir());
    expect(a).toMatch(/ttt-e2e-[0-9a-f]{12}\.lock$/);
    expect(a.startsWith(tmpdir())).toBe(true);
    expect(lockPathFor(mkdtempSync(join(tmpdir(), 'ttt-e2e-other-')))).not.toBe(a);
  });
});

describe("a failed run's results", () => {
  test("a failed run's results survive the next run", async () => {
    // A checkout and a temp folder of the test's own; the "runs" write test-results/ as Playwright does, emptying it first.
    const app = mkdtempSync(join(tmpdir(), 'ttt-e2e-app-'));
    const temp = mkdtempSync(join(tmpdir(), 'ttt-e2e-temp-'));
    const results = join(app, 'test-results');
    const playwrightRun = (trace, code) => async () => {
      rmSync(results, { recursive: true, force: true });
      mkdirSync(join(results, 'a-test'), { recursive: true });
      writeFileSync(join(results, 'a-test', 'trace.zip'), trace);
      return code;
    };
    const said = [];
    const err = vi.spyOn(console, 'error').mockImplementation((line) => said.push(String(line)));
    const at = new Date('2026-12-01T19:47:56Z');
    const opts = { lockPath: join(temp, 'run.lock'), tempDir: temp, now: () => at };

    expect(await runE2E(app, playwrightRun('the first failure', 1), opts)).toBe(1);
    expect(await runE2E(app, playwrightRun('a pass', 0), opts)).toBe(0);
    expect(await runE2E(app, playwrightRun('the second failure', 1), opts)).toBe(1);
    err.mockRestore();

    // The two failures, each in its own folder in the temp folder, neither overwritten; the pass kept nothing.
    const kept = readdirSync(temp).filter((n) => n.startsWith('ttt-e2e-results-20261201T194756-')).sort();
    expect(kept).toHaveLength(2);
    const traces = kept.map((k) => readFileSync(join(temp, k, 'a-test', 'trace.zip'), 'utf8')).sort();
    expect(traces).toEqual(['the first failure', 'the second failure']);
    // Nothing kept inside the checkout, and each failure said where its results went.
    expect(readdirSync(app)).toEqual(['test-results']);
    expect(said).toHaveLength(2);
    for (const k of kept) expect(said.some((l) => l.includes(join(temp, k)))).toBe(true);
  });

  test('a failed run with no results keeps its notes alone: the uptime at its start and end', async () => {
    const app = mkdtempSync(join(tmpdir(), 'ttt-e2e-app-'));
    const temp = mkdtempSync(join(tmpdir(), 'ttt-e2e-temp-'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await runE2E(app, async () => 1, { lockPath: join(temp, 'run.lock'), tempDir: temp, uptime: () => 'load averages: 1 2 3' })).toBe(1);
    const kept = readdirSync(temp).filter((n) => n.startsWith('ttt-e2e-results-'));
    expect(kept).toHaveLength(1);
    expect(readdirSync(join(temp, kept[0]))).toEqual([UPTIME_FILE]);
    expect(err).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });

  test("a failed run keeps the preview servers' output and the uptime at its start and end beside its results; a pass keeps neither", async () => {
    const app = mkdtempSync(join(tmpdir(), 'ttt-e2e-app-'));
    const temp = mkdtempSync(join(tmpdir(), 'ttt-e2e-temp-'));
    const results = join(app, 'test-results');
    const { serverLogged } = await import('../playwright.config.ts');
    let n = 0;
    const uptime = () => `load averages: ${++n} ${n} ${n}`;
    // A run as Playwright makes one: each preview server's command run by a shell, through the config's own wrapping, writing to
    // stdout and stderr; then a result written, and the exit code.
    const playwrightRun = (code) => async ({ serverLogDir }) => {
      const was = process.env.TTT_E2E_SERVER_LOG_DIR;
      process.env.TTT_E2E_SERVER_LOG_DIR = serverLogDir;
      try {
        for (const [name, file] of [['e2e', 'preview-e2e.log'], ['prod', 'preview-prod.log']]) {
          execFileSync('sh', ['-c', serverLogged(`echo "${name} server ready"; echo "${name} server warning" >&2`, file)]);
        }
      } finally {
        if (was === undefined) delete process.env.TTT_E2E_SERVER_LOG_DIR;
        else process.env.TTT_E2E_SERVER_LOG_DIR = was;
      }
      rmSync(results, { recursive: true, force: true });
      mkdirSync(join(results, 'a-test'), { recursive: true });
      writeFileSync(join(results, 'a-test', 'trace.zip'), 'a trace');
      return code;
    };
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const opts = { lockPath: join(temp, 'run.lock'), tempDir: temp, uptime };
    expect(await runE2E(app, playwrightRun(0), opts)).toBe(0);
    // A pass: nothing kept, and its notes folder is gone.
    expect(readdirSync(temp).filter((f) => f.startsWith('ttt-e2e-'))).toEqual([]);
    expect(await runE2E(app, playwrightRun(1), opts)).toBe(1);
    err.mockRestore();

    const kept = readdirSync(temp).filter((f) => f.startsWith('ttt-e2e-results-'));
    expect(kept).toHaveLength(1);
    const dir = join(temp, kept[0]);
    expect(readdirSync(dir).sort()).toEqual(['a-test', 'preview-e2e.log', 'preview-prod.log', UPTIME_FILE].sort());
    for (const name of ['e2e', 'prod']) {
      expect(readFileSync(join(dir, `preview-${name}.log`), 'utf8')).toBe(`${name} server ready\n${name} server warning\n`);
    }
    // The failed run's own uptime lines: its start and its end (the pass took the first two readings).
    const lines = readFileSync(join(dir, UPTIME_FILE), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^start \S+ load averages: 3 3 3$/);
    expect(lines[1]).toMatch(/^end \S+ load averages: 4 4 4$/);
    // Only the kept folder remains: the notes folder was removed once copied.
    expect(readdirSync(temp).filter((f) => f.startsWith('ttt-e2e-notes-'))).toEqual([]);
  });

  test('without the notes folder named, the preview servers write as before', async () => {
    const { serverLogged } = await import('../playwright.config.ts');
    const was = process.env.TTT_E2E_SERVER_LOG_DIR;
    delete process.env.TTT_E2E_SERVER_LOG_DIR;
    try {
      expect(serverLogged('npx vite preview', 'preview-e2e.log')).toBe('npx vite preview');
    } finally {
      if (was !== undefined) process.env.TTT_E2E_SERVER_LOG_DIR = was;
    }
  });
});
