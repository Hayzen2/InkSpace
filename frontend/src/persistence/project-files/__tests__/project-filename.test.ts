import { describe, expect, it } from 'vitest'
import { projectFilename } from '../project-filename'

describe('project filenames', () => {
  it.each([
    ['My sketch', 'My sketch.inkproj'],
    ['a/b\\c:d*e?f"g<h>i|j', 'abcdefghij.inkproj'],
    ['line\nbreak\u0000\u007f', 'linebreak.inkproj'],
    ['ends with dots.. . ', 'ends with dots.inkproj'],
    ['  spaced', 'spaced.inkproj'],
    ['???', 'Untitled.inkproj'],
    ['...', 'Untitled.inkproj'],
    ['', 'Untitled.inkproj'],
    ['Größe 🖌️', 'Größe 🖌️.inkproj'],
  ])('%j becomes %j', (title, name) => {
    expect(projectFilename(title, 'project')).toBe(name)
  })

  it('names an emergency file as a recovery', () => {
    expect(projectFilename('Big: one', 'recovery')).toBe(
      'Big one (recovery).inkproj',
    )
    expect(projectFilename('Big: one', 'png')).toBe('Big one.png')
  })
})
