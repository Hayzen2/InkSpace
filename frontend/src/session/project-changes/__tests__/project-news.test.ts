import { beforeEach, describe, expect, it } from 'vitest'
import { createProjectNews } from '../project-news'

let news: ReturnType<typeof createProjectNews>
beforeEach(() => {
  news = createProjectNews()
})

describe('an answer about a project', () => {
  it('is accepted when nothing newer is known', () => {
    const first = news.start()
    expect(news.accept('a', first)).toBe(true)
    expect(news.accept('a', news.start())).toBe(true)
  })

  it('is refused when an answer to a later request came first', () => {
    const earlier = news.start()
    const later = news.start()
    expect(news.accept('a', later)).toBe(true)
    expect(news.accept('a', earlier)).toBe(false)
  })

  it('is refused when an answer to an earlier request came in between', () => {
    // Which of the two is newer is not known, so the project is read again.
    const earlier = news.start()
    const later = news.start()
    expect(news.accept('a', earlier)).toBe(true)
    expect(news.accept('a', later)).toBe(false)
    expect(news.accept('a', news.start())).toBe(true)
  })

  it('is refused when another tab reported a change meanwhile', () => {
    const mark = news.start()
    news.heard('a')
    expect(news.accept('a', mark)).toBe(false)
    expect(news.accept('a', news.start())).toBe(true)
  })

  it('is refused when it was requested before a deletion', () => {
    const mark = news.start()
    news.heard('a')
    expect(news.isOutdated('a', mark)).toBe(true)
    expect(news.accept('a', mark)).toBe(false)
  })

  it('does not depend on news about other projects', () => {
    const mark = news.start()
    news.heard('b')
    expect(news.isOutdated('a', mark)).toBe(false)
    expect(news.accept('a', mark)).toBe(true)
  })
})

it('tells for which projects a list is outdated', () => {
  news.heard('before')
  const list = news.start()
  news.heard('message')
  expect(news.accept('own', news.start())).toBe(true)
  const outdated = ['before', 'message', 'own', 'unknown'].filter((id) =>
    news.isOutdated(id, list),
  )
  expect(outdated).toEqual(['message', 'own'])
  expect(news.outdatedSince(list)).toEqual(['message', 'own'])
})

it('refuses an answer that was requested before the list that is shown', () => {
  const read = news.start()
  const list = news.start()
  news.acceptList()
  expect(news.isOutdated('a', list)).toBe(true)
  expect(news.accept('a', read)).toBe(false)
  expect(news.accept('a', news.start())).toBe(true)
})
