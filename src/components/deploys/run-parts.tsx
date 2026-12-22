import { useEffect, useState } from 'react'

import { ActionButton } from './action-button'
import { age } from '@/components/pr-list'
import { cancelConfirmation, formatSeconds, retryConfirmation, stepSeconds } from '@/lib/deploys'
import { cn } from '@/lib/utils'

import type { ReactNode } from 'react'
import type { Run, RunState, Step } from '@/lib/deploys-contract'

export const short = (sha: string) => sha.slice(0, 8)

export const link = 'text-ink hover:text-teal-600 text-xs underline underline-offset-4'

const BADGE: Record<RunState['kind'], readonly [label: string, tone: string]> = {
  queued: ['queued', 'prof-badge--navy'],
  running: ['deploying', 'prof-badge--navy'],
  canceling: ['canceling', 'prof-badge--navy'],
  blocked: ['blocked', 'prof-badge--amber text-ink'],
  deployed: ['deployed', 'prof-badge--teal'],
  unchanged: ['no change', ''],
  unverified: ['succeeded', ''],
  failed: ['failed', 'prof-badge--red'],
  canceled: ['canceled', ''],
}

export function Badge({ children, tone }: { children: ReactNode; tone?: string }) {
  return (
    <span className={cn('prof-badge tracking-label text-2xs shrink-0 px-1.5 py-0.5 leading-none whitespace-nowrap uppercase', tone)}>
      {children}
    </span>
  )
}

export function StateBadge({ run }: { run: Run }) {
  const [label, tone] = BADGE[run.state.kind]
  return <Badge tone={tone}>{label}</Badge>
}

export function Ago({ at }: { at: string }) {
  const now = useNow(true, 30_000)
  return (
    <time dateTime={at} title={at} className="text-muted-foreground shrink-0 text-xs">
      {age(at, now)}
    </time>
  )
}

export function useNow(ticking: boolean, every = 1000): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!ticking) return
    const timer = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(timer)
  }, [ticking, every])
  return now
}

const MARK: Record<Step['state'], string> = { pending: '○', running: '◐', succeeded: '✓', failed: '✕', skipped: '–', canceled: '–' }

export function Steps({ run }: { run: Run }) {
  const now = useNow(run.state.kind === 'running' || run.state.kind === 'canceling')
  if (run.steps === null) {
    return <p className="text-muted-foreground text-xs">Azure DevOps did not return the steps of this run.</p>
  }
  if (run.steps.length === 0) return <p className="text-muted-foreground text-xs">No step started yet.</p>

  return (
    <ol className="flex flex-col gap-1 text-xs">
      {run.steps.map((s, i) => {
        const seconds = stepSeconds([s], now)
        return (
          <li key={i} className={cn('flex items-baseline gap-2', s.state === 'pending' && 'text-muted-foreground')}>
            <span aria-hidden className={cn('font-mono', s.state === 'failed' && 'text-destructive', s.state === 'succeeded' && 'text-pen-green')}>
              {MARK[s.state]}
            </span>
            <span className={cn(s.state === 'running' && 'font-semibold')}>{s.name}</span>
            <span className="sr-only">{s.state}</span>
            {seconds === null ? null : <span className="text-muted-foreground font-mono tabular-nums">{formatSeconds(seconds)}</span>}
          </li>
        )
      })}
    </ol>
  )
}

export function PlanSummary({ run }: { run: Run }) {
  if (!run.plan) return null
  return (
    <p className="text-xs">
      <span className="font-mono">{run.plan}</span>
      {run.replacesVm ? <strong className="font-semibold"> · replaces the server VM</strong> : null}
    </p>
  )
}

export function BlockedNote({ run }: { run: Run }) {
  return (
    <p className="text-sm">
      This run waits for an approval or a permission in Azure DevOps.{' '}
      <a className={link} href={run.url} target="_blank" rel="noreferrer">
        Open it there
      </a>
    </p>
  )
}

export function Actions({ run }: { run: Run }) {
  const { kind } = run.state
  return (
    <div className="flex flex-wrap items-center gap-2">
      {run.retryable ? (
        <ActionButton action={{ kind: 'retry', buildId: run.id }} confirmation={retryConfirmation(run)} />
      ) : null}
      {kind === 'queued' || kind === 'running' || kind === 'blocked' ? (
        <ActionButton variant="destructive" action={{ kind: 'cancel', buildId: run.id }} confirmation={cancelConfirmation(run)} />
      ) : null}
      <a className={link} href={run.url} target="_blank" rel="noreferrer">
        Open in Azure DevOps
      </a>
    </div>
  )
}
