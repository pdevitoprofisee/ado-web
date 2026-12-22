import { cn } from '@/lib/utils'

import type { Tone } from '@/lib/deploys'

const DOT: Record<Tone, string> = {
  ok: 'bg-pen-green',
  busy: 'bg-ink motion-safe:animate-pulse',
  bad: 'bg-pen-red',
  wait: 'bg-pen-amber',
  idle: 'bg-ink-300',
}

const GLYPH: Record<Tone, string> = { ok: '✓', busy: '◐', bad: '✕', wait: '!', idle: '–' }

/** Only red is readable enough for a word, so the other states keep their words in ink. */
export const toneText = (tone: Tone) => (tone === 'bad' ? 'text-pen-red' : 'text-ink')

/** Only beside the words for the state. */
export function Dot({ tone }: { tone: Tone }) {
  return <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', DOT[tone])} />
}

/** Where there is no room for words, the shape tells the states apart. */
export function ToneMark({ tone }: { tone: Tone }) {
  return (
    <span aria-hidden data-tone={tone} className={cn('text-on-ink grid size-3 place-items-center rounded-full text-[0.5rem] leading-none font-bold', DOT[tone])}>
      {GLYPH[tone]}
    </span>
  )
}
