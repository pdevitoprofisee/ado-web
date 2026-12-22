import { useState } from 'react'

import { Actions, Ago, Badge, BlockedNote, PlanSummary, StateBadge, Steps, useNow } from './run-parts'
import { STATUS_FILTERS, formatSeconds, stepSeconds, short } from '@/lib/deploys'
import { ENVIRONMENTS } from '@/lib/deploys-contract'
import { cn } from '@/lib/utils'

import type { Filters, StatusFilter } from '@/lib/deploys'
import type { Run } from '@/lib/deploys-contract'

const chip = (on: boolean) => cn('hover:bg-accent rounded-sm px-2 py-1 text-xs', on && 'bg-teal-100 font-semibold')

export function DeployList({
  runs,
  liveRunIds,
  filters,
  onFilter,
}: {
  runs: readonly Run[]
  liveRunIds: readonly number[]
  filters: Filters
  onFilter: (filters: Filters) => void
}) {
  const [open, setOpen] = useState<number | null>(null)
  const inEnv = runs.filter((r) => r.env === filters.env)
  const shown = inEnv.filter(STATUS_FILTERS[filters.status].has)

  return (
    <section className="w-full" aria-label="Deploys">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <h2 className="annotation">Deploys</h2>
        <div role="group" aria-label="Status" className="flex flex-wrap gap-1">
          {(Object.keys(STATUS_FILTERS) as StatusFilter[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === filters.status}
              onClick={() => onFilter({ ...filters, status: key })}
              className={chip(key === filters.status)}
            >
              {STATUS_FILTERS[key].label}{' '}
              <span className="text-muted-foreground font-mono">{inEnv.filter(STATUS_FILTERS[key].has).length}</span>
            </button>
          ))}
        </div>
        <div role="group" aria-label="Environment" className="ml-auto flex gap-1">
          {ENVIRONMENTS.map((env) => (
            <button
              key={env}
              type="button"
              aria-pressed={env === filters.env}
              onClick={() => onFilter({ ...filters, env })}
              className={chip(env === filters.env)}
            >
              {env}
            </button>
          ))}
        </div>
      </div>
      <div className="sketch-rule mt-1 mb-1.5" aria-hidden />
      <ul className="sketch-box sketch-box--quiet p-1">
        {shown.length === 0 ? <li className="text-muted-foreground px-2 py-1.5 text-sm">No deploys match these filters.</li> : null}
        {shown.map((run) => (
          <Row
            key={run.id}
            run={run}
            live={liveRunIds.includes(run.id)}
            open={open === run.id}
            onOpen={() => setOpen(open === run.id ? null : run.id)}
          />
        ))}
      </ul>
    </section>
  )
}

function Row({ run, live, open, onOpen }: { run: Run; live: boolean; open: boolean; onOpen: () => void }) {
  const now = useNow(run.state.kind === 'running' || run.state.kind === 'canceling')
  const seconds = run.steps ? stepSeconds(run.steps, now) : null
  const failure = run.state.kind === 'failed' ? run.state.failure : null

  return (
    <li
      data-run-id={run.id}
      className={cn(
        'border-border border-b last:border-b-0',
        live && 'relative bg-teal-100/60 before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:w-1.5 before:bg-[image:var(--hatch-teal)]',
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={onOpen}
        className="hover:bg-accent/50 grid w-full focus-visible:relative focus-visible:z-10 grid-cols-[7.5rem_6rem_minmax(0,1fr)_auto] items-baseline gap-x-3 rounded-sm px-2 py-2 text-left"
      >
        <span className="truncate font-mono text-sm">{run.tag ?? '–'}</span>
        <span>{live ? <Badge tone="border-pen-green bg-pen-green text-on-ink font-bold">live</Badge> : <StateBadge run={run} />}</span>
        <span className="truncate text-sm">{run.subject ?? short(run.commit)}</span>
        <Ago at={run.finishedAt ?? run.queuedAt} />
        <span className="text-muted-foreground text-xs">{run.env}</span>
        <span className="text-muted-foreground font-mono text-xs">{seconds === null ? '' : formatSeconds(seconds)}</span>
        <span className="text-muted-foreground truncate text-xs">{failure ? failure.cause : `main@${short(run.commit)}`}</span>
        <span className="text-muted-foreground text-right text-xs">{run.manual ? 'manual' : 'auto'}</span>
      </button>
      {open ? (
        <div className="flex min-w-0 flex-col gap-3 px-2 pt-1 pb-4">
          <p className="text-muted-foreground text-xs">
            Run <code>{run.number}</code> by {run.by}
          </p>
          {run.state.kind === 'blocked' ? <BlockedNote run={run} /> : null}
          {run.state.kind === 'unchanged' ? (
            <p className="text-sm">This run succeeded and changed nothing, because a newer commit replaced it.</p>
          ) : null}
          {run.logUnread ? <p className="text-sm">A log of this run could not be read, so what it did is unknown.</p> : null}
          {failure && failure.lines.length > 0 ? (
            <pre className="border-destructive bg-pen-red-tint overflow-x-auto rounded-sm border-[1.5px] p-2 font-mono text-xs break-words whitespace-pre-wrap">
              {failure.lines.join('\n')}
            </pre>
          ) : null}
          <PlanSummary run={run} />
          <Steps run={run} />
          <Actions run={run} />
        </div>
      ) : null}
    </li>
  )
}
