import { describe, expect, it } from 'vitest'

import { contributors, pushedByOther } from './contributors'

import type { Person } from '@/server/pull-request'

const CREATOR = 'AAAAAAAA-1111-2222-3333-444444444444'

const person = (id: string, displayName: string): Person => ({ id, displayName, avatarHref: null })

const patrick = person(CREATOR.toLowerCase(), 'Patrick Mize')
const martin = person('bbbbbbbb-1111-2222-3333-444444444444', 'Martin Perry')
const jane = person('cccccccc-1111-2222-3333-444444444444', 'Jane Doe')

describe('contributors', () => {
  it('leaves out the creator, whatever the case of the id', () => {
    expect(contributors([patrick, martin, patrick], CREATOR)).toEqual([martin])
  })

  it('lists each person once, in the order they first pushed', () => {
    const martinAgain = person(martin.id.toUpperCase(), 'Martin Perry')

    expect(contributors([jane, martin, jane, martinAgain], CREATOR)).toEqual([jane, martin])
  })

  it('is empty when only the creator pushed', () => {
    expect(contributors([patrick, patrick], CREATOR)).toEqual([])
  })

  it('skips a pusher with no id', () => {
    expect(contributors([person('', 'unknown'), martin], CREATOR)).toEqual([martin])
  })
})

describe('pushedByOther', () => {
  it('is true only for a known person who is not the creator', () => {
    expect(pushedByOther(martin, CREATOR)).toBe(true)
    expect(pushedByOther(patrick, CREATOR)).toBe(false)
    expect(pushedByOther(person('', 'unknown'), CREATOR)).toBe(false)
  })
})
