const compact = (text: string) => text.trim().replace(/\s+/gu, ' ')
export const inboxText = (text: string) => compact(text).toLocaleLowerCase()

// Keep search useful when the only match is near the bottom of a bulletin.
// The expanded message always uses the unmodified, projected body.
export function inboxPreview(body: string, query: string) {
  const limit = 132
  if (body.length <= limit && body.split(/\r?\n/).length <= 3) return null
  const text = compact(body)
  const glyphs = Array.from(text)
  if (glyphs.length <= limit) return text
  const match = query ? text.toLocaleLowerCase().indexOf(query) : -1
  const before = match > 0 ? Array.from(text.slice(0, match)).length : 0
  const start = Math.max(0, Math.min(before - 32, glyphs.length - limit))
  let excerpt = glyphs.slice(start, start + limit).join('')
  if (start) excerpt = '…' + excerpt.replace(/^\S{1,22}\s+/, '').trimStart()
  if (start + limit < glyphs.length) excerpt = excerpt.replace(/\s+\S{1,18}$/, '').trimEnd() + '…'
  return excerpt
}
