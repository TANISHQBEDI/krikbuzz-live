import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { Injectable } from '@nestjs/common';

function scryptAsync(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

/**
 * Password hashing with scrypt (Node's built-in, memory-hard KDF recommended by OWASP).
 * Runs on libuv's thread pool, so it never blocks the event loop that serves every WebSocket.
 * Stored format: `scrypt$N$r$p$<salt b64>$<hash b64>` so parameters can be raised later without breaking old hashes.
 */
@Injectable()
export class PasswordHasher {
  private static readonly N = 16_384;
  private static readonly r = 8;
  private static readonly p = 1;
  private static readonly KEYLEN = 64;

  async hash(password: string): Promise<string> {
    const { N, r, p, KEYLEN } = PasswordHasher;
    const salt = randomBytes(16);
    const key = await scryptAsync(password, salt, KEYLEN, { N, r, p });
    return ['scrypt', N, r, p, salt.toString('base64'), key.toString('base64')].join('$');
  }

  async verify(password: string, stored: string): Promise<boolean> {
    const [algo, n, r, p, saltB64, hashB64] = stored.split('$');
    if (algo !== 'scrypt' || !saltB64 || !hashB64) return false;
    const expected = Buffer.from(hashB64, 'base64');
    const actual = await scryptAsync(password, Buffer.from(saltB64, 'base64'), expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected); // constant-time compare
  }
}
