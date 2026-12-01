import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

/**
 * LAN HTTP pages do not expose crypto.subtle or crypto.randomUUID.
 * Keep the exact same SHA-256 document checks on those pages: use the
 * bundled implementation only when the native digest API is unavailable.
 * Native failures are propagated, never treated as successful validation.
 */
export async function sha256Blob(
  blob: Blob,
  cryptoApi: Crypto | null | undefined = globalThis.crypto,
): Promise<string> {
  const buffer = await blob.arrayBuffer()
  const digest = typeof cryptoApi?.subtle?.digest === 'function'
    ? new Uint8Array(await cryptoApi.subtle.digest('SHA-256', buffer))
    : sha256(new Uint8Array(buffer))
  return bytesToHex(digest)
}

/** UUIDv4 with secure randomness, including on plain HTTP LAN origins. */
export function randomUuid(cryptoApi: Crypto | null | undefined = globalThis.crypto): string {
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID()
  if (typeof cryptoApi?.getRandomValues !== 'function') {
    throw new Error('Secure random values are unavailable in this browser. Use a modern browser.')
  }
  // getRandomValues is available on insecure origins. Never use Math.random
  // for document storage keys or the shared demo reset generation.
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytesToHex(bytes)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
