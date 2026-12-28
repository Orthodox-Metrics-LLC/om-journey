import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { ChmsState } from '../core'

const digest = (value: string) => 'sha256:' + bytesToHex(sha256(new TextEncoder().encode(value)))

export function importFingerprint(payload: Record<string, unknown>) {
  // The legacy contract compared the exact JSON string. New imports preserve
  // row order but allow object properties to arrive in a different order.
  const value = payload.version === 2 ? JSON.stringify(payload, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
      : item) : JSON.stringify(payload)
  return digest(value)
}

// First-generation receipts stored a full upload and a normalized preview.
// Reduce them in memory on load so the next write and its backup are both
// clean, without turning a read-only request into a write.
export function compactImportReceipts(receipts: ChmsState['receipts']) {
  for (const receipt of Object.values(receipts)) {
    if (receipt.action !== 'people.import') continue
    if (!receipt.fingerprint.startsWith('sha256:')) receipt.fingerprint = digest(receipt.fingerprint)
    delete receipt.result.review
  }
}
