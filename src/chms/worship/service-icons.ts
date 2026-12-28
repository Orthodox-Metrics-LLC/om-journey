import type { REQUEST_TYPES } from '../modules/orthodox'

export type ParishService = typeof REQUEST_TYPES[number]

const symbols: Record<ParishService, string> = {
  memorial: 'candle',
  house_blessing: 'blessing',
  catechumen: 'book',
  marriage_preparation: 'rings',
  baptism_preparation: 'font',
  clergy_appointment: 'conversation',
  certificate: 'seal',
}

export const serviceIcon = (type: string) => Object.hasOwn(symbols, type) ? symbols[type as ParishService] : 'cross'
