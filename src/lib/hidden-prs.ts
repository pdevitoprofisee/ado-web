import { useCallback, useState } from 'react'

import type { PullRequestRow } from '@/server/inbox'

/** Where the hidden set is kept. Nothing else reads this key. */
const STORAGE_KEY = 'ado-web.inbox.hidden'

/** What a hidden row looked like when it was hidden. */
type Fingerprint = string & { readonly __brand: 'Fingerprint' }

/**
 * The parts of a row that, when they change, mean a hidden pull request needs
 * you again: a push, a draft flip, a reviewer added or removed, or somebody
 * else's vote. Your own vote is left out, so voting does not bring it back.
 *
 * A team's vote is left out too. Azure DevOps copies a member's vote onto the
 * team, and that member can be you. Anyone else who votes is also listed as
 * themselves, so their vote still counts.
 */
export function fingerprint(row: PullRequestRow, meId: string): Fingerprint {
  const me = meId.toLowerCase()
  const reviewers = row.reviewers
    .filter((reviewer) => reviewer.isContainer || reviewer.id.toLowerCase() !== me)
    .map((reviewer) =>
      reviewer.isContainer
        ? reviewer.id.toLowerCase()
        : `${reviewer.id.toLowerCase()}:${reviewer.vote}`,
    )
    .sort()

  return [row.commitId ?? '', row.isDraft ? 'draft' : 'ready', ...reviewers].join('|') as Fingerprint
}

/**
 * Splits rows into the ones to draw and the ones still hidden, keeping their
 * order. `stale` lists the hidden ids that no longer apply: the row changed, or
 * it is no longer in `rows`.
 */
export function partitionHidden(
  rows: readonly PullRequestRow[],
  hidden: ReadonlyMap<number, Fingerprint>,
  meId: string,
): { visible: PullRequestRow[]; hidden: PullRequestRow[]; stale: number[] } {
  const visible: PullRequestRow[] = []
  const kept: PullRequestRow[] = []
  const stale: number[] = []

  for (const row of rows) {
    const was = hidden.get(row.id)
    if (was === undefined) {
      visible.push(row)
    } else if (was === fingerprint(row, meId)) {
      kept.push(row)
    } else {
      visible.push(row)
      stale.push(row.id)
    }
  }

  const present = new Set(rows.map((row) => row.id))
  for (const id of hidden.keys()) {
    if (!present.has(id)) stale.push(id)
  }

  return { visible, hidden: kept, stale }
}

function read(): Map<number, Fingerprint> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    if (typeof parsed !== 'object' || parsed === null) return new Map()

    return new Map(
      Object.entries(parsed).flatMap(([id, print]): Array<[number, Fingerprint]> =>
        typeof print === 'string' && Number.isInteger(Number(id))
          ? [[Number(id), print as Fingerprint]]
          : [],
      ),
    )
  } catch {
    return new Map()
  }
}

function write(hidden: ReadonlyMap<number, Fingerprint>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(hidden)))
  } catch {
    // A session that cannot persist still gets to hide rows until it reloads.
  }
}

/**
 * The pull requests you hid from "Assigned to me", remembered. Same defensive
 * reads as `useHideDrafts`, because `localStorage` throws in a hardened profile.
 */
export function useHiddenPullRequests(): {
  hidden: ReadonlyMap<number, Fingerprint>
  hide: (row: PullRequestRow, meId: string) => void
  unhide: (id: number) => void
  forget: (ids: readonly number[]) => void
} {
  const [hidden, setHidden] = useState<ReadonlyMap<number, Fingerprint>>(read)

  const change = useCallback((edit: (next: Map<number, Fingerprint>) => boolean) => {
    setHidden((current) => {
      const next = new Map(current)
      if (!edit(next)) return current
      write(next)
      return next
    })
  }, [])

  const hide = useCallback(
    (row: PullRequestRow, meId: string) =>
      change((next) => {
        next.set(row.id, fingerprint(row, meId))
        return true
      }),
    [change],
  )
  const unhide = useCallback((id: number) => change((next) => next.delete(id)), [change])
  const forget = useCallback(
    (ids: readonly number[]) =>
      change((next) => ids.map((id) => next.delete(id)).some(Boolean)),
    [change],
  )

  return { hidden, hide, unhide, forget }
}
