const ENDINGS = {
  project: '.inkproj',
  recovery: ' (recovery).inkproj',
  png: '.png',
}

// Leaves out what file systems refuse: control characters, <>:"/\|?* and spaces or
// dots at the end.
export function projectFilename(title: string, kind: keyof typeof ENDINGS) {
  const name = title
    .replace(/[\u0000-\u001f\u007f-\u009f<>:"/\\|?*]/g, '')
    .trimStart()
    .replace(/[\s.]+$/, '')
  return (name || 'Untitled') + ENDINGS[kind]
}
