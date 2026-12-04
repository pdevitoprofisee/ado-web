import type { Person } from '@/server/pull-request'

/** Whether this push came from someone other than the pull request's creator. An unknown pusher never counts. */
export function pushedByOther(pusher: Person, creatorId: string): boolean {
  return pusher.id !== '' && pusher.id.toLowerCase() !== creatorId.toLowerCase()
}

/**
 * The people other than the creator who pushed to a pull request.
 *
 * @param pushers One entry per push, oldest first.
 * @returns Each person once, in the order of their first push.
 */
export function contributors(pushers: readonly Person[], creatorId: string): readonly Person[] {
  const seen = new Set<string>()
  const people: Person[] = []
  for (const pusher of pushers) {
    const id = pusher.id.toLowerCase()
    if (!pushedByOther(pusher, creatorId) || seen.has(id)) continue

    seen.add(id)
    people.push(pusher)
  }

  return people
}
