import { beforeEach, describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'

import { fingerprint, partitionHidden, useHiddenPullRequests } from './hidden-prs'

import type { PullRequestRow, RowReviewer } from '@/server/inbox'

const ME = 'AAAAAAAA-0000-0000-0000-000000000000'
const OTHER = 'bbbbbbbb-0000-0000-0000-000000000000'
const TEAM = 'cccccccc-0000-0000-0000-000000000000'

const reviewer = (id: string, vote: number, isContainer = false): RowReviewer => ({
  id,
  displayName: id,
  vote,
  isContainer,
  avatarHref: null,
})

const row = (over: Partial<PullRequestRow> = {}): PullRequestRow => ({
  id: 1,
  title: 'a change',
  description: '',
  project: 'P',
  repository: 'R',
  author: 'Someone',
  authorId: 'dddddddd-0000-0000-0000-000000000000',
  targetBranch: 'main',
  createdAt: '2026-12-01T00:00:00Z',
  isDraft: false,
  commitId: 'abc',
  url: 'https://example.test/1',
  viaTeam: null,
  projectId: 'p',
  repositoryId: 'r',
  conflicted: false,
  myVote: 0,
  reviewers: [reviewer(ME.toLowerCase(), 0), reviewer(OTHER, 0), reviewer(TEAM, 0, true)],
  closed: null,
  ...over,
})

const hiddenAs = (hiddenRow: PullRequestRow) => new Map([[hiddenRow.id, fingerprint(hiddenRow, ME)]])

describe('partitionHidden', () => {
  it('hides a row that has not changed since it was hidden, and keeps the order', () => {
    const rows = [row({ id: 1 }), row({ id: 2 }), row({ id: 3 })]

    const result = partitionHidden(rows, hiddenAs(row({ id: 2 })), ME)

    expect(result.visible.map((one) => one.id)).toEqual([1, 3])
    expect(result.hidden.map((one) => one.id)).toEqual([2])
    expect(result.stale).toEqual([])
  })

  it.each([
    ['a new commit', { commitId: 'def' }],
    ['another reviewer voting', { reviewers: [reviewer(ME, 0), reviewer(OTHER, 10), reviewer(TEAM, 0, true)] }],
    ['a reviewer being added', { reviewers: [...row().reviewers, reviewer('eeee', 0)] }],
    ['the draft flag flipping', { isDraft: true }],
  ])('brings a row back after %s', (_, change) => {
    const result = partitionHidden([row(change)], hiddenAs(row()), ME)

    expect(result.visible.map((one) => one.id)).toEqual([1])
    expect(result.hidden).toEqual([])
    expect(result.stale).toEqual([1])
  })

  it('keeps a row hidden when only your own vote changed, even where your team shows it', () => {
    const voted = row({
      myVote: 10,
      reviewers: [reviewer(ME, 10), reviewer(OTHER, 0), reviewer(TEAM, 10, true)],
    })

    const result = partitionHidden([voted], hiddenAs(row()), ME)

    expect(result.hidden.map((one) => one.id)).toEqual([1])
    expect(result.stale).toEqual([])
  })

  it('reports a hidden pull request that is no longer in the inbox as stale', () => {
    const result = partitionHidden([row({ id: 2 })], hiddenAs(row({ id: 1 })), ME)

    expect(result.visible.map((one) => one.id)).toEqual([2])
    expect(result.stale).toEqual([1])
  })
})

describe('useHiddenPullRequests', () => {
  beforeEach(() => localStorage.clear())

  it('remembers a hidden row for the next session, and forgets it on request', () => {
    const first = renderHook(() => useHiddenPullRequests())
    act(() => first.result.current.hide(row({ id: 7 }), ME))

    const next = renderHook(() => useHiddenPullRequests())
    expect(partitionHidden([row({ id: 7 })], next.result.current.hidden, ME).hidden).toHaveLength(1)

    act(() => next.result.current.forget([7]))
    expect(renderHook(() => useHiddenPullRequests()).result.current.hidden.size).toBe(0)
  })
})
