// As counted by a text field, where an emoji can count as two or more.
export const MAX_TITLE_LENGTH = 100

// The form in which a name is stored.
export const cleanTitle = (text: string) =>
  text.normalize('NFC').replace(/\s+/g, ' ').trim()

// Whether a project called `stored` can be renamed to this text.
export function isNewTitle(text: string, stored: string) {
  const title = cleanTitle(text)
  return !!title && title.length <= MAX_TITLE_LENGTH && title !== stored
}

export const shownTitle = (title: string) => (title.trim() ? title : 'Untitled')

// Equal for names that differ only in case, spaces or Unicode form.
export const comparable = (text: string) =>
  cleanTitle(text).toLowerCase().normalize('NFC')

const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

function shorten(text: string, length: number) {
  let short = ''
  for (const { segment } of characters.segment(text)) {
    if (short.length + segment.length > length) break
    short += segment
  }
  return short.trim()
}

// "Name copy", "Name copy 2" and so on: the first name that is free. Copying a copy
// continues its series.
export function copyTitle(title: string, used: Iterable<string>) {
  const original = cleanTitle(shownTitle(title))
  const taken = new Set([original, ...[...used].map(cleanTitle)])
  const series = /^(.+) copy(?: (?:[2-9]|[1-9]\d+))?$/.exec(original)
  const base = series?.[1] ?? original
  for (let number = 1; ; number++) {
    const ending = number === 1 ? ' copy' : ` copy ${number}`
    const name = shorten(base, MAX_TITLE_LENGTH - ending.length) + ending
    if (!taken.has(name)) return name
  }
}
