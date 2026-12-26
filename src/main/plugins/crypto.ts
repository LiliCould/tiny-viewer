import { verify } from 'node:crypto';

/** Verify a detached base64 Ed25519 signature over the exact catalog bytes. */
export function verifyCatalogSignature(
  payload: Uint8Array,
  signatureBase64: string,
  publicKeyPem: string,
): boolean {
  try {
    const signature = Buffer.from(signatureBase64.trim(), 'base64');
    if (signature.length !== 64) return false;
    return verify(null, Buffer.from(payload), publicKeyPem, signature);
  } catch {
    return false;
  }
}
