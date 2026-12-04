// `npm run e2e`: one end-to-end run of this checkout at a time. The run takes a lock before Playwright starts (before any
// build and before test-results/ is emptied); a second run stops at once, touching neither. The lock is a file in the system
// temp folder, named for this folder's real path, so no ignore file is involved and nothing can be committed by mistake.
// Arguments pass through to `playwright test`. A run that fails has its test-results/ copied to a new folder in the system temp
// folder (keepResults), and says where, so the next run's emptying of test-results/ cannot lose a failure's traces.
// Each run also keeps notes of its own, in a folder of the temp folder (M4 Task 9, fix round 1): the preview servers' stdout and
// stderr (playwright.config.ts writes them there, one file per server, when TTT_E2E_SERVER_LOG_DIR names the folder) and the
// machine's `uptime` at the start and the end of the run. A failed run's kept folder holds them beside its results; a passing
// run's notes are removed with it.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  closeSync,
  cpSync,
  existsSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The lock's path for an app folder: in the temp folder, by the first 12 hex of the sha1 of the folder's real path. */
export function lockPathFor(appDir) {
  const id = createHash('sha1').update(realpathSync(appDir)).digest('hex').slice(0, 12);
  return join(tmpdir(), `ttt-e2e-${id}.lock`);
}

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};

const hhmm = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'unknown' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function create(path, pid, now) {
  const fd = openSync(path, 'wx');
  try {
    writeSync(fd, JSON.stringify({ pid, started: now().toISOString() }));
  } finally {
    closeSync(fd);
  }
}

/**
 * Takes the lock at `path`. { ok: true, stale, release } when taken (stale: a dead run's lock was taken over); otherwise
 * { ok: false, line } with the one line to print. `alive` and `now` are for tests.
 */
export function takeLock(path, { pid = process.pid, alive = isAlive, now = () => new Date() } = {}) {
  let stale = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      create(path, pid, now);
      return {
        ok: true,
        stale,
        release() {
          try {
            if (JSON.parse(readFileSync(path, 'utf8')).pid === pid) unlinkSync(path);
          } catch {
            // already gone
          }
        },
      };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    let held = null;
    try {
      held = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      held = null; // unreadable or half-written: judged below
    }
    if (held && Number.isInteger(held.pid) && alive(held.pid)) {
      return { ok: false, line: `Another end-to-end run of this checkout is in progress (pid ${held.pid}, started ${hhmm(held.started)}). Nothing was built and no test results were touched.` };
    }
    if (!held) return { ok: false, line: 'Another end-to-end run of this checkout is in progress (its lock is being written). Nothing was built and no test results were touched.' };
    stale = true;
    try {
      unlinkSync(path);
    } catch {
      // someone else took it over first: the next attempt finds out
    }
  }
  return { ok: false, line: 'Another end-to-end run of this checkout is in progress. Nothing was built and no test results were touched.' };
}

/**
 * Runs `run()` (which returns an exit code) holding the lock; the lock is released however it ends, a throw included.
 * Returns the exit code: run's, or 1 with the line printed when the lock is held.
 */
export async function withLock(path, run, opts = {}) {
  const lock = takeLock(path, opts);
  if (!lock.ok) {
    console.error(lock.line);
    return 1;
  }
  if (lock.stale) console.error('The lock of an earlier end-to-end run that is no longer running was taken over.');
  try {
    return await run();
  } finally {
    lock.release();
  }
}

/**
 * Keeps a failed run's results: copies `resultsDir` (test-results/, which the next run empties) to a new folder of its own in the
 * system temp folder, named for the time, so nothing in the checkout holds it and no earlier copy is overwritten. Returns the
 * folder, or null when there was nothing to keep. `tempDir` and `now` are for tests.
 */
export function keepResults(resultsDir, { tempDir = tmpdir(), now = () => new Date(), notesDir = null } = {}) {
  const has = (dir) => dir !== null && existsSync(dir) && readdirSync(dir).length > 0;
  if (!has(resultsDir) && !has(notesDir)) return null;
  const stamp = now().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');
  // mkdtemp adds a unique tail: two failures in the same second each get their own folder.
  const to = mkdtempSync(join(tempDir, `ttt-e2e-results-${stamp}-`));
  if (has(resultsDir)) cpSync(resultsDir, to, { recursive: true, force: false, errorOnExist: true });
  // The run's notes (the preview servers' output and the uptime lines), beside the results.
  if (has(notesDir)) cpSync(notesDir, to, { recursive: true, force: false, errorOnExist: true });
  return to;
}

/** The run's notes: the file of uptime lines, and one file of output for each preview server (playwright.config.ts names them). */
export const UPTIME_FILE = 'uptime.txt';
export const SERVER_LOG_ENV = 'TTT_E2E_SERVER_LOG_DIR';

/** The machine's `uptime` line (its load averages among it), or what went wrong reading it. */
function readUptime() {
  try {
    return execFileSync('uptime', { encoding: 'utf8' }).trim();
  } catch (e) {
    return `uptime could not be read: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/**
 * One end-to-end run: `run({ serverLogDir })` under the lock, with the run's notes in a folder of its own (uptime at the start and
 * the end; the preview servers' output, written by Playwright's web servers into `serverLogDir`). When the run fails, its results
 * and its notes are kept (keepResults) and where they went printed; when it passes, the notes are removed. Returns the exit code.
 * `uptime` is for tests.
 */
export async function runE2E(appDir, run, { lockPath = lockPathFor(appDir), tempDir = tmpdir(), now = () => new Date(), alive, uptime = readUptime } = {}) {
  return withLock(
    lockPath,
    async () => {
      const notesDir = mkdtempSync(join(tempDir, 'ttt-e2e-notes-'));
      const uptimeFile = join(notesDir, UPTIME_FILE);
      writeFileSync(uptimeFile, `start ${now().toISOString()} ${uptime()}\n`);
      let code = 1;
      try {
        code = await run({ serverLogDir: notesDir });
      } finally {
        appendFileSync(uptimeFile, `end ${now().toISOString()} ${uptime()}\n`);
      }
      if (code !== 0) {
        const kept = keepResults(join(appDir, 'test-results'), { tempDir, now, notesDir });
        if (kept) console.error(`This run failed. Its test results (traces, screenshots), the preview servers' output and the uptime at its start and end were kept in ${kept}`);
      }
      rmSync(notesDir, { recursive: true, force: true });
      return code;
    },
    { alive },
  );
}

function playwright(args, serverLogDir) {
  return new Promise((resolve) => {
    const child = spawn('npx', ['playwright', 'test', ...args], { stdio: 'inherit', env: { ...process.env, [SERVER_LOG_ENV]: serverLogDir } });
    const forward = (signal) => () => child.kill(signal);
    process.on('SIGINT', forward('SIGINT'));
    process.on('SIGTERM', forward('SIGTERM'));
    child.on('error', () => resolve(1));
    child.on('exit', (code, signal) => resolve(code ?? (signal ? 128 : 1)));
  });
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const appDir = fileURLToPath(new URL('..', import.meta.url));
  process.exit(await runE2E(appDir, ({ serverLogDir }) => playwright(process.argv.slice(2), serverLogDir)));
}
