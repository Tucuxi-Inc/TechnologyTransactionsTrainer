// The web's key, sealed under a passphrase the learner chooses (M4 Task 4b, "Remember on this device"). WebCrypto alone: the
// passphrase is stretched by PBKDF2-SHA256 at 600,000 rounds, with a fresh random 16-byte salt, into an AES-GCM 256 key that cannot
// be exported, and the key is sealed with a fresh random 12-byte iv. A new salt and iv are drawn on every seal; no iv is ever reused.
// The sealed form holds no part of the key or the passphrase. Opening it with any other passphrase, or after any change to it,
// gives null. The method follows the Kindred vault's sealing (AES-GCM with a random iv per seal), with PBKDF2 in place of Argon2id
// so that nothing but the browser's own WebCrypto is needed.

/** The pinned parameters. A sealed key that names any others is not opened. */
const ITERATIONS = 600_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
/** Bound into every seal, so a sealed key opens only as what it is. */
const LABEL = new TextEncoder().encode('ttt-web-key-v1');

export type SealedKey = {
  v: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: typeof ITERATIONS;
  cipher: 'AES-GCM-256';
  /** Base64, standard and padded. */
  salt: string;
  iv: string;
  ct: string;
};

const subtle = () => globalThis.crypto.subtle;
// WebCrypto's BufferSource rejects SharedArrayBuffer-backed views at the type level; none are used here.
const bs = (u: Uint8Array) => u as Uint8Array<ArrayBuffer>;

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** The AES-GCM 256 key for `passphrase` and `salt`: PBKDF2-SHA256, 600,000 rounds, not extractable. */
async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, use: KeyUsage): Promise<CryptoKey> {
  // NFC first, so a passphrase typed with a differently composed accent opens the same key.
  const material = await subtle().importKey('raw', bs(new TextEncoder().encode(passphrase.normalize('NFC'))), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [use],
  );
}

/** Seal `key` under `passphrase`, with a fresh random salt and iv. */
export async function sealKey(key: string, passphrase: string): Promise<SealedKey> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const aes = await deriveKey(passphrase, salt, 'encrypt');
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: bs(LABEL) }, aes, bs(new TextEncoder().encode(key))));
  return { v: 1, kdf: 'PBKDF2-SHA256', iterations: ITERATIONS, cipher: 'AES-GCM-256', salt: toB64(salt), iv: toB64(iv), ct: toB64(ct) };
}

/**
 * The key `sealed` holds, or null: for any other passphrase, for a sealed key changed in any part, and for anything that is not a
 * sealed key with the pinned parameters (those are checked before any key is derived). It never throws.
 */
export async function openKey(sealed: SealedKey, passphrase: string): Promise<string | null> {
  try {
    const s = sealed as Partial<Record<keyof SealedKey, unknown>> | null;
    if (!s || s.v !== 1 || s.kdf !== 'PBKDF2-SHA256' || s.iterations !== ITERATIONS || s.cipher !== 'AES-GCM-256') return null;
    if (typeof s.salt !== 'string' || typeof s.iv !== 'string' || typeof s.ct !== 'string') return null;
    const salt = fromB64(s.salt);
    const iv = fromB64(s.iv);
    if (salt.length !== SALT_BYTES || iv.length !== IV_BYTES) return null;
    const aes = await deriveKey(passphrase, salt, 'decrypt');
    const plain = await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: bs(LABEL) }, aes, fromB64(s.ct));
    return new TextDecoder('utf-8', { fatal: true }).decode(plain);
  } catch {
    return null;
  }
}
