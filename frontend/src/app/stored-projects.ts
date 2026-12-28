import type { DrawingDocument } from '../editor/document/drawing-document'
import {
  moveEarlierProject,
  readEarlierProject,
} from '../persistence/storage/earlier-projects'
import { ProjectFileError } from '../persistence/project-files/project-archive'
import {
  readProject,
  type Concern,
} from '../persistence/project-files/project-reader'
import {
  storage,
  withStoredIdentity,
  type ProjectEntry,
} from '../persistence/storage/project-storage'
import type { Item } from '../services'
import { saveQueue } from '../session/saving/save-queue'

type LocalItem = Pick<Item, 'id' | 'revision'>

// Why projects could not be opened, for the export of their files.
const unreadable = new Map<string, string>()

export function copyQuestion(
  concerns: Concern[],
  source: 'project' | 'file' = 'project',
) {
  return [
    concerns.includes('damaged') &&
      `This ${source} is damaged, and something in it may be wrong.`,
    concerns.includes('unknown-fields') &&
      `This ${source} holds information that this version of Inkspace does not know. A copy will not keep it.`,
    'Open a copy? The original stays as it is.',
  ]
    .filter(Boolean)
    .join(' ')
}

export class ProjectMissingError extends Error {
  constructor() {
    super('This project is no longer in this browser.')
  }
}

export interface StoredProject {
  entry: ProjectEntry
  file: Blob
}

// Reads one local project, after its queued saves have landed. An earlier project
// that is still waiting to be moved is moved first.
export async function readStoredProject(
  item: LocalItem,
): Promise<StoredProject> {
  await saveQueue.flush(item.id)
  if (item.revision === undefined) await moveEarlierProject(item.id)
  const stored = await storage.read(item.id)
  if (!stored) throw new ProjectMissingError()
  return stored
}

// Unpacks and checks the file. Needs no storage, but takes long for a large project.
export async function openStoredProject(
  { entry, file }: StoredProject,
  current: () => boolean = () => true,
): Promise<{
  document: DrawingDocument
  entry: ProjectEntry
  concerns: Concern[]
}> {
  try {
    const { document, concerns } = await readProject(file, current)
    unreadable.delete(entry.id)
    return { document: withStoredIdentity(document, entry), entry, concerns }
  } catch (error) {
    if (!(error instanceof ProjectFileError)) throw error
    unreadable.set(entry.id, error.message)
    throw new ProjectFileError(
      `${error.message} You can still export it from the library.`,
    )
  }
}

// The stored bytes, whether or not this version can open them.
export async function readStoredFile(item: LocalItem) {
  const earlier =
    item.revision === undefined ? await readEarlierProject(item.id) : null
  // Another tab may have moved it since it was listed.
  const stored = earlier ?? (await storage.read(item.id))
  if (!stored) throw new ProjectMissingError()
  return { ...stored, problem: unreadable.get(item.id) }
}
