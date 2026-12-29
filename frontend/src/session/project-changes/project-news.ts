// Answers about a project can arrive in another order than they were asked for, and
// neither dates nor revisions tell which is newer. So this tab numbers its requests
// and its news. An answer is only used when nothing about that project was learned
// since it was requested; otherwise the project has to be read again.
export function createProjectNews() {
  let count = 0
  const latest = new Map<string, number>()
  // When the shown list arrived, which is news about every project.
  let listed = 0

  const latestAbout = (id: string) => Math.max(listed, latest.get(id) ?? 0)

  return {
    // Call it before a request goes to storage, and keep the mark for its answer.
    start: () => ++count,

    // Something changed, but not yet what: a message of another tab, or a deletion.
    heard(id: string) {
      latest.set(id, ++count)
    },

    isOutdated: (id: string, mark: number) => latestAbout(id) > mark,

    accept(id: string, mark: number) {
      if (latestAbout(id) > mark) return false
      latest.set(id, ++count)
      return true
    },

    acceptList() {
      listed = ++count
    },

    // The projects a list with this mark shows in an older state.
    outdatedSince: (mark: number) =>
      [...latest].filter(([, number]) => number > mark).map(([id]) => id),
  }
}
export type ProjectNews = ReturnType<typeof createProjectNews>

export const projectNews = createProjectNews()
