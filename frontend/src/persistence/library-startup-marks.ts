export type StartupStage =
  | 'app-start'
  | 'db-requested'
  | 'db-blocked'
  | 'db-upgrade'
  | 'db-open'
  | 'db-failed'
  | 'list-read'
  | 'list-shown'

const PREFIX = 'inkspace:library:'
const reached = new Set<StartupStage>()

// Records when the library first reaches a stage. The entries hold stage names and
// times only and stay in this page.
export function markStartup(stage: StartupStage) {
  if (reached.has(stage)) return
  reached.add(stage)
  performance.mark(PREFIX + stage)
}

// Lets a new attempt after a failure record its stages again.
export function restartStartupMarks() {
  reached.clear()
}
