// The 6 digits that an authenticator app shows (RFC 6238: SHA-1, 30 seconds). The tests use it as the admin's phone, and the stand-in sign-in service checks with it.
import { createHmac, randomBytes } from 'node:crypto';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newSecret = () => Array.from(randomBytes(32), (b) => LETTERS[b % 32]).join('');
export function totp(secret: string, at = Date.now()) {
  const bits = [...secret.replace(/\s/g, '')].map((c) => LETTERS.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2))), count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac('sha1', key).update(count).digest(), from = h[19] & 15;
  return String((h.readUInt32BE(from) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
/** The app shows a new code every 30 seconds, and the service takes one from the step before or after too. */
export const rightCode = (secret: string, code: string) => [-1, 0, 1].some((n) => totp(secret, Date.now() + n * 30_000) === code);
/** Six digits that are wrong for sure. */
export const wrongCode = (secret: string) => { for (let n = 0; ; n++) { const c = String(n).padStart(6, '0'); if (![-2, -1, 0, 1, 2].some((k) => totp(secret, Date.now() + k * 30_000) === c)) return c; } };
