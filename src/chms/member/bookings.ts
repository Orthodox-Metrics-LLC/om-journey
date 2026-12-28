import type { ChmsRow } from '../core'

/** Group multiple parties booked separately for one event. Keep every
 * individual booking/action intact, and order events by actual start time. */
export function bookingGroups(bookings:ChmsRow[],events:Map<string,ChmsRow>) {
  const groups = new Map<string,ChmsRow[]>()
  for (const booking of bookings) {
    const group = groups.get(booking.eventId)
    if (group) group.push(booking)
    else groups.set(booking.eventId,[booking])
  }
  return Array.from(groups,([eventId,parties]) => {
    const event = events.get(eventId)
    const at = Date.parse(event?.start)
    return {eventId,parties,event,at:Number.isFinite(at) ? at : Infinity}
  }).sort((a,b) => a.at-b.at)
}
