import { mockIPC } from '@tauri-apps/api/mocks';
import { devAnthropicKey } from '../../dev-key.config';
import { seedDevKey } from './dev-key';
import { forgetKeys, getKey, setKey } from './keys';

declare const __TTT_DEV_ANTHROPIC_KEY__: string;

const ENV = { TTT_DEV_ANTHROPIC_KEY: 'sk-dev-key' };

beforeEach(() => forgetKeys());
afterEach(() => forgetKeys());

describe('which runs are given the developer key', () => {
  test('the dev server is', () => {
    expect(devAnthropicKey('serve', 'development', ENV)).toBe('sk-dev-key');
  });

  test('no build is, whatever its mode', () => {
    for (const mode of ['production', 'development', 'test']) {
      expect(devAnthropicKey('build', mode, ENV)).toBe('');
    }
  });

  test('a test run and a preview of a build are not', () => {
    expect(devAnthropicKey('serve', 'test', ENV)).toBe('');
    expect(devAnthropicKey('serve', 'production', ENV)).toBe('');
  });

  test('with nothing in the environment there is no key', () => {
    expect(devAnthropicKey('serve', 'development', {})).toBe('');
    expect(devAnthropicKey('serve', 'development', { TTT_DEV_ANTHROPIC_KEY: '   ' })).toBe('');
  });

  test('space around the key in the file is not part of it', () => {
    expect(devAnthropicKey('serve', 'development', { TTT_DEV_ANTHROPIC_KEY: ' sk-dev-key \n' })).toBe('sk-dev-key');
  });

  test('this test run was compiled with no key, whatever is in .env.local', () => {
    expect(__TTT_DEV_ANTHROPIC_KEY__).toBe('');
  });
});

describe('seeding the key at start-up', () => {
  test('a developer key is held in memory, as a typed key is', () => {
    expect(seedDevKey('sk-dev-key')).toBe(true);
    expect(getKey('anthropic')).toBe('sk-dev-key');
  });

  test('with no developer key nothing is held', () => {
    expect(seedDevKey('')).toBe(false);
    expect(getKey('anthropic')).toBeNull();
    // What this run was compiled with: nothing.
    expect(seedDevKey()).toBe(false);
    expect(getKey('anthropic')).toBeNull();
  });

  test('a key already in memory is left alone', () => {
    setKey('anthropic', 'sk-typed');
    expect(seedDevKey('sk-dev-key')).toBe(false);
    expect(getKey('anthropic')).toBe('sk-typed');
  });

  test('it writes nothing to browser storage', () => {
    seedDevKey('sk-dev-key');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  test('in the Mac app (tauri dev) nothing is seeded, nothing throws, and the key goes nowhere near the Keychain', () => {
    const calls: string[] = [];
    mockIPC((cmd, args) => {
      calls.push(cmd + JSON.stringify(args));
      return null;
    });
    try {
      expect(() => seedDevKey('sk-dev-key')).not.toThrow();
      expect(seedDevKey('sk-dev-key')).toBe(false);
      expect(getKey('anthropic')).toBeNull();
      expect(calls.join(' ')).not.toContain('sk-dev-key');
    } finally {
      const w = window as unknown as Record<string, unknown>;
      delete w.__TAURI_INTERNALS__;
      delete w.__TAURI_EVENT_PLUGIN_INTERNALS__;
    }
  });
});
