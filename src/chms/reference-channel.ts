export const referenceChannel = 'om-journey:reference-changed'

// Broadcast only an invalidation. Another tab must get its own projection.
export function notifyReferenceChange() {
  try {
    const channel = new BroadcastChannel(referenceChannel)
    channel.postMessage('refresh')
    channel.close()
  } catch { /* Cross-tab messaging is optional. A fresh read is always required. */ }
}
