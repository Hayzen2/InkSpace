/** Saves a Blob or data URL as a file through a temporary link. */
export function download(data: Blob | string, name: string) {
  const link = document.createElement('a')
  link.href = typeof data === 'string' ? data : URL.createObjectURL(data)
  link.download = name
  link.click()
  if (typeof data !== 'string')
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
