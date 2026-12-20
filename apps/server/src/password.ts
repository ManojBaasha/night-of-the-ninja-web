/**
 * Salted PBKDF2-SHA256 password hashing & opaque token helpers using Web Crypto.
 * Compatible with both Cloudflare Workers (`workerd`) and Node 22+.
 *
 * Note: Cloudflare Workers Web Crypto caps PBKDF2 at 100,000 iterations.
 */
export const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const DERIVED_KEY_BITS = 256;
const HASH_PREFIX = 'pbkdf2_sha256';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

async function derivePbkdf2(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: salt as unknown as BufferSource,
      iterations,
    },
    keyMaterial,
    DERIVED_KEY_BITS,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(
  password: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<string> {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const derived = await derivePbkdf2(password, salt, iterations);
  return `${HASH_PREFIX}$${iterations}$${bytesToBase64Url(salt)}$${bytesToBase64Url(derived)}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== HASH_PREFIX) {
    return false;
  }
  const iterations = Number.parseInt(parts[1]!, 10);
  if (!Number.isFinite(iterations) || iterations < 1_000 || iterations > PBKDF2_ITERATIONS) {
    return false;
  }
  const salt = base64UrlToBytes(parts[2]!);
  const expected = base64UrlToBytes(parts[3]!);
  if (!salt || !expected || expected.length !== DERIVED_KEY_BITS / 8) {
    return false;
  }
  const actual = await derivePbkdf2(password, salt, iterations);
  return timingSafeEqual(actual, expected);
}

/** Dummy verification target used when a username does not exist to reduce timing leaks. */
const DUMMY_SALT = new Uint8Array(SALT_BYTES).fill(0x5a);
export async function runDummyPasswordCheck(password: string): Promise<void> {
  await derivePbkdf2(password, DUMMY_SALT, PBKDF2_ITERATIONS);
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

export function generateOpaqueToken(numBytes = 32): string {
  const bytes = new Uint8Array(numBytes);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function generateUserId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `usr_${bytesToBase64Url(bytes)}`;
}

export function generateDefaultDisplayName(): string {
  const buf = new Uint16Array(1);
  crypto.getRandomValues(buf);
  const num = 1000 + (buf[0]! % 9000);
  return `Shinobi #${num}`;
}

export function randomStandeeId(): number {
  const buf = new Uint8Array(1);
  crypto.getRandomValues(buf);
  return (buf[0]! % 11) + 1;
}
