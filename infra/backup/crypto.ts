import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";

/**
 * Passphrase encryption for backup files: AES-256-GCM with a scrypt-derived key.
 * Layout: MAGIC(8) | salt(16) | iv(12) | ciphertext | authTag(16). The tag is verified before any
 * decrypted byte is trusted, so a wrong passphrase or any modification fails instead of restoring garbage.
 */
const MAGIC = Buffer.from("MONOBK01");
const HEADER = MAGIC.length + 16 + 12;
const TAG = 16;
const key = (passphrase: string, salt: Buffer) =>
  scryptSync(passphrase, salt, 32, {
    N: 1 << 15,
    r: 8,
    p: 1,
    maxmem: 128 << 20,
  });

export function assertPassphrase(passphrase: string | undefined): string {
  if (!passphrase || passphrase.length < 16)
    throw new Error("BACKUP_PASSPHRASE must be set to at least 16 characters.");
  return passphrase;
}

export async function encryptToFile(
  source: Readable,
  target: string,
  passphrase: string,
): Promise<void> {
  assertPassphrase(passphrase);
  const salt = randomBytes(16),
    iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(passphrase, salt), iv);
  const out = createWriteStream(target, { mode: 0o600 });
  out.write(Buffer.concat([MAGIC, salt, iv]));
  await pipeline(source, cipher, out, { end: false });
  out.write(cipher.getAuthTag());
  await new Promise<void>((resolve, reject) =>
    out.end((e?: Error | null) => (e ? reject(e) : resolve())),
  );
}

/** Decrypt to a file. Throws (and removes nothing) if the passphrase is wrong or the file was altered. */
export async function decryptToFile(
  source: string,
  target: string,
  passphrase: string,
): Promise<void> {
  assertPassphrase(passphrase);
  const size = (await stat(source)).size;
  if (size < HEADER + TAG) throw new Error("Not a Monolith backup file.");
  const handle = await open(source, "r");
  let header: Buffer, tag: Buffer;
  try {
    header = Buffer.alloc(HEADER);
    await handle.read(header, 0, HEADER, 0);
    tag = Buffer.alloc(TAG);
    await handle.read(tag, 0, TAG, size - TAG);
  } finally {
    await handle.close();
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC))
    throw new Error("Not a Monolith backup file.");
  const salt = header.subarray(MAGIC.length, MAGIC.length + 16);
  const iv = header.subarray(MAGIC.length + 16, HEADER);
  const decipher = createDecipheriv("aes-256-gcm", key(passphrase, salt), iv);
  decipher.setAuthTag(tag);
  await pipeline(
    createReadStream(source, { start: HEADER, end: size - TAG - 1 }),
    decipher,
    createWriteStream(target, { mode: 0o600 }),
  ).catch(() => {
    throw new Error(
      "Backup could not be decrypted: wrong passphrase or corrupted file.",
    );
  });
}
