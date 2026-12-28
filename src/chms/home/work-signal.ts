// Only decisions and handoffs that affect the parish or family inbox warrant
// a check. No details of the action or its author leave the sending window.
const updates = new Set([
  'orthodox.readNotification','orthodox.submitRequest','orthodox.reviewRequest','orthodox.replyRequest','orthodox.cancelRequest',
  'workflows.submit','workflows.assign','workflows.review','workflows.note','workflows.complete','workflows.cancel',
  'people.requestCorrection','people.reviewCorrection','people.welcomeHousehold','people.updateWelcomeTask',
  'ministries.apply','ministries.reviewApplication','ministries.assign','ministries.respond',
  'communications.send','communications.deliverDue','communications.markRead',
])
const name = 'om-journey:parish-work'
let listener:BroadcastChannel | undefined

export function notifyWork(action:string) {
  if (!updates.has(action)) return
  try {
    // The sender never receives its own notification. Its command response
    // already contains the updated projection and any success notice.
    const sender = listener ?? new BroadcastChannel(name)
    sender.postMessage('changed')
    if (!listener) sender.close()
  } catch { /* The normal queue and manual refresh paths remain available. */ }
}

export function listenForWork(changed:()=>void) {
  try {
    const channel = listener = new BroadcastChannel(name)
    channel.onmessage = event => { if (event.data === 'changed' && !document.hidden) changed() }
    return () => {
      channel.close()
      if (listener === channel) listener = undefined
    }
  } catch { return () => {} }
}
