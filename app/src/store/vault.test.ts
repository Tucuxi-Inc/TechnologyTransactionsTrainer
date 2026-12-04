// The web's sealed key (M4 Task 4b): sealed under the learner's passphrase with WebCrypto alone, PBKDF2-SHA256 at 600,000 rounds
// into an AES-GCM 256 key, with a fresh random salt and iv on every seal. These tests run the real WebCrypto, so each seal and open
// pays the full key derivation.
import { afterEach, expect, test, vi } from 'vitest';
import { openKey, sealKey, type SealedKey } from './vault';

const KEY = 'sk-ant-test-0123456789-not-a-real-key';

afterEach(() => vi.restoreAllMocks());

const bytes = (b64: string) => atob(b64).length;

test('a sealed key opens with its passphrase and not with another', async () => {
  const sealed = await sealKey(KEY, 'river at dawn');
  // The sealed form holds no part of the key or the passphrase.
  const text = JSON.stringify(sealed);
  expect(text).not.toContain(KEY);
  expect(text).not.toContain(KEY.slice(0, 12));
  expect(text).not.toContain('river at dawn');
  expect(await openKey(sealed, 'river at dawn')).toBe(KEY);
  expect(await openKey(sealed, 'river at dusk')).toBeNull();
  expect(await openKey(sealed, '')).toBeNull();
  // Changed anywhere, it does not open.
  const flip = (b64: string) => {
    const raw = atob(b64);
    return btoa(String.fromCharCode(raw.charCodeAt(0) ^ 1) + raw.slice(1));
  };
  expect(await openKey({ ...sealed, ct: flip(sealed.ct) }, 'river at dawn')).toBeNull();
  expect(await openKey({ ...sealed, iv: flip(sealed.iv) }, 'river at dawn')).toBeNull();
  expect(await openKey({ ...sealed, salt: flip(sealed.salt) }, 'river at dawn')).toBeNull();
  // Not the pinned parameters, or not a sealed key at all: it is not opened, and nothing throws.
  expect(await openKey({ ...sealed, iterations: 1000 } as unknown as SealedKey, 'river at dawn')).toBeNull();
  expect(await openKey({ ...sealed, salt: 'not base64!' }, 'river at dawn')).toBeNull();
  expect(await openKey(null as unknown as SealedKey, 'river at dawn')).toBeNull();
});

test('every seal derives its key by PBKDF2-SHA256 at 600,000 rounds and seals with AES-GCM 256', async () => {
  const derive = vi.spyOn(globalThis.crypto.subtle, 'deriveKey');
  const encrypt = vi.spyOn(globalThis.crypto.subtle, 'encrypt');
  const sealed = await sealKey(KEY, 'passphrase');
  expect(derive).toHaveBeenCalledTimes(1);
  const [params, , derived, extractable] = derive.mock.calls[0] as unknown as [Pbkdf2Params, CryptoKey, AesKeyGenParams, boolean];
  // The derived AES key can never be exported from WebCrypto.
  expect(extractable).toBe(false);
  expect(params.name).toBe('PBKDF2');
  expect(params.hash).toBe('SHA-256');
  expect(params.iterations).toBe(600_000);
  expect(derived).toEqual({ name: 'AES-GCM', length: 256 });
  expect((encrypt.mock.calls[0][0] as AesGcmParams).name).toBe('AES-GCM');
  expect(sealed).toMatchObject({ v: 1, kdf: 'PBKDF2-SHA256', iterations: 600_000, cipher: 'AES-GCM-256' });
  expect(bytes(sealed.salt)).toBe(16);
  expect(bytes(sealed.iv)).toBe(12);
  // Opening derives the same way, and its key is not extractable either.
  await openKey(sealed, 'passphrase');
  expect(derive).toHaveBeenCalledTimes(2);
  expect(derive.mock.calls[1][3]).toBe(false);
});

test('no two seals share an iv or a salt, even of the same key under the same passphrase', async () => {
  const encrypt = vi.spyOn(globalThis.crypto.subtle, 'encrypt');
  const seals = await Promise.all([1, 2, 3].map(() => sealKey(KEY, 'same passphrase')));
  expect(new Set(seals.map((s) => s.iv)).size).toBe(3);
  expect(new Set(seals.map((s) => s.salt)).size).toBe(3);
  expect(new Set(seals.map((s) => s.ct)).size).toBe(3);
  // The iv each encryption was given is the one recorded, and none was given twice.
  const given = encrypt.mock.calls.map((c) => btoa(String.fromCharCode(...new Uint8Array((c[0] as AesGcmParams).iv as Uint8Array))));
  expect(new Set(given).size).toBe(3);
  expect(given.sort()).toEqual(seals.map((s) => s.iv).sort());
  for (const s of seals) expect(await openKey(s, 'same passphrase')).toBe(KEY);
});
