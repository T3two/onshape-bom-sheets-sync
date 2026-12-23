import crypto from "crypto";
import { getSessionSecret } from "./env";
import { AppError } from "./errors";

const DEV_FALLBACK_KEY = crypto
  .createHash("sha256")
  .update("dev-only-onshape-bom-sheets-sync-ephemeral-key")
  .digest();

let warnedDevKey = false;

function getEncryptionKey(): Buffer {
  const secret = getSessionSecret();
  if (secret) {
    return crypto.createHash("sha256").update(secret).digest();
  }
  if (process.env.NODE_ENV === "production") {
    throw new AppError(
      "Server session encryption secret is not configured. Set NEXTAUTH_SECRET in your environment.",
      500,
      "CONFIG_ERROR"
    );
  }
  if (!warnedDevKey) {
    warnedDevKey = true;
    console.warn(
      "[bom-sync] NEXTAUTH_SECRET is not set; using an ephemeral development encryption key."
    );
  }
  return DEV_FALLBACK_KEY;
}

/**
 * Encrypts a JSON-serializable payload with AES-256-GCM.
 * Returns base64url(iv[12] || authTag[16] || ciphertext).
 */
export function encryptPayload(payload: unknown): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString("base64url");
}

/**
 * Decrypts a token produced by `encryptPayload`. Returns null if tampered or invalid.
 */
export function decryptPayload<T>(token: string): T | null {
  try {
    const key = getEncryptionKey();
    const raw = Buffer.from(token, "base64url");
    if (raw.length <= 28) return null;
    const iv = raw.subarray(0, 12);
    const authTag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(decrypted.toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function generateOAuthState(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
