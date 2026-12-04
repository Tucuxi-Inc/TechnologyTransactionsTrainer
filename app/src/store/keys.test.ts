import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openStore } from './db';
import { forgetKeys, forgetStoredKey, getKey, hasStoredKey, keepKey, openStoredKey, rememberKey, SEALED_KEY_ITEM, setKey } from './keys';
import { openKey, sealKey, type SealedKey } from './vault';

const KEY = 'sk-ant-test-0123456789-not-a-real-key';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  return forgetKeys();
});

/** Every browser storage the page can write, as one text. */
const everything = () => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie });

test('a key is held for the session and can be forgotten', () => {
  expect(getKey('anthropic')).toBeNull();
  setKey('anthropic', 'sk-test');
  expect(getKey('anthropic')).toBe('sk-test');
  forgetKeys();
  expect(getKey('anthropic')).toBeNull();
});

test('the key is not in any storage', () => {
  setKey('anthropic', 'sk-test');
  const all = JSON.stringify({ ...localStorage, ...sessionStorage });
  expect(all).not.toContain('sk-test');
});

test('nothing in storage holds the key in the clear', async () => {
  setKey('anthropic', KEY);
  // Not chosen: nothing is stored at all.
  expect(hasStoredKey()).toBe(false);
  expect(localStorage.length + sessionStorage.length).toBe(0);
  await rememberKey('anthropic', 'a passphrase');
  // Chosen: the sealed form alone, under its one item, and no part of the key or the passphrase anywhere.
  expect(hasStoredKey()).toBe(true);
  expect(Object.keys({ ...localStorage })).toEqual([SEALED_KEY_ITEM]);
  expect(sessionStorage.length).toBe(0);
  const all = everything();
  expect(all).not.toContain(KEY);
  expect(all).not.toContain(KEY.slice(-16));
  expect(all).not.toContain('a passphrase');
  // What is stored is a sealed key that opens to the key with that passphrase.
  const sealed = JSON.parse(localStorage.getItem(SEALED_KEY_ITEM)!) as SealedKey;
  expect(await openKey(sealed, 'a passphrase')).toBe(KEY);
  // Opened in a new tab (memory empty), the key is in memory again and storage still holds only the sealed form.
  forgetKeysInMemoryOnly();
  expect(getKey('anthropic')).toBeNull();
  expect(await openStoredKey('anthropic', 'a passphrase')).toBe(true);
  expect(getKey('anthropic')).toBe(KEY);
  expect(everything()).not.toContain(KEY);
});

test('a wrong passphrase leaves the stored key and memory as they were, and is tried once', async () => {
  localStorage.setItem(SEALED_KEY_ITEM, JSON.stringify(await sealKey(KEY, 'right')));
  const decrypt = vi.spyOn(globalThis.crypto.subtle, 'decrypt');
  expect(await openStoredKey('anthropic', 'not it')).toBe(false);
  expect(decrypt).toHaveBeenCalledTimes(1);
  expect(getKey('anthropic')).toBeNull();
  expect(hasStoredKey()).toBe(true);
  forgetStoredKey();
  expect(hasStoredKey()).toBe(false);
  expect(localStorage.length).toBe(0);
});

test('Erase everything removes the sealed key', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const store = await openStore();
  setKey('anthropic', KEY);
  await rememberKey('anthropic', 'a passphrase');
  expect(hasStoredKey()).toBe(true);
  await store.eraseAll();
  expect(hasStoredKey()).toBe(false);
  expect(localStorage.getItem(SEALED_KEY_ITEM)).toBeNull();
  expect(getKey('anthropic')).toBeNull();
});

test('Erase everything reports failure when the sealed key could not be removed', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const store = await openStore();
  setKey('anthropic', KEY);
  await rememberKey('anthropic', 'a passphrase');
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new Error('refused');
  });
  await expect(store.eraseAll()).rejects.toThrow('refused');
  // The rest was still erased: the key in memory is forgotten.
  expect(getKey('anthropic')).toBeNull();
});

test('Erase everything reports failure when browser storage is blocked', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const store = await openStore();
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError');
  });
  await expect(store.eraseAll()).rejects.toThrow('blocked');
});

test('a passphrase shorter than 8 characters is refused, and nothing is sealed or stored', async () => {
  setKey('anthropic', KEY);
  const encrypt = vi.spyOn(globalThis.crypto.subtle, 'encrypt');
  await expect(rememberKey('anthropic', 'seven77')).rejects.toThrow();
  expect(encrypt).not.toHaveBeenCalled();
  expect(hasStoredKey()).toBe(false);
  await rememberKey('anthropic', 'eight888');
  expect(hasStoredKey()).toBe(true);
});

test('a new key kept on the web drops a stored key it may not match; the same key keeps it', async () => {
  setKey('anthropic', KEY);
  await rememberKey('anthropic', 'a passphrase');
  await keepKey('anthropic', KEY);
  expect(hasStoredKey()).toBe(true);
  await keepKey('anthropic', `${KEY}-another`);
  expect(hasStoredKey()).toBe(false);
  expect(getKey('anthropic')).toBe(`${KEY}-another`);
});

test('a key not stored, or storage that refuses, is reported, never half done', async () => {
  // Nothing in memory: nothing to remember.
  await expect(rememberKey('anthropic', 'a passphrase')).rejects.toThrow();
  expect(hasStoredKey()).toBe(false);
  // An empty passphrase is refused.
  setKey('anthropic', KEY);
  await expect(rememberKey('anthropic', '')).rejects.toThrow();
  // Storage that refuses: the promise rejects and nothing is stored.
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('quota');
  });
  await expect(rememberKey('anthropic', 'a passphrase')).rejects.toThrow();
  expect(hasStoredKey()).toBe(false);
  // Storage that cannot be read: no stored key, and nothing to open.
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  expect(hasStoredKey()).toBe(false);
  expect(await openStoredKey('anthropic', 'a passphrase')).toBe(false);
});

/** A new tab: the memory is empty, the browser's storage is not. */
function forgetKeysInMemoryOnly() {
  const item = localStorage.getItem(SEALED_KEY_ITEM)!;
  forgetKeys();
  localStorage.setItem(SEALED_KEY_ITEM, item);
}
