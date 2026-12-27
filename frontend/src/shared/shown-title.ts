export const shownTitle = (title: string) => (title.trim() ? title : 'Untitled')

// In quotation marks and not too long, for messages.
export function quotedTitle(title: string) {
  const name = shownTitle(title)
  return `“${name.length > 30 ? name.slice(0, 29).trim() + '…' : name}”`
}
