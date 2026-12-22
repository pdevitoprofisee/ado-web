import { ActionButton } from './action-button'
import { Actions, Ago, BlockedNote, PlanSummary, StateBadge, Steps, link, short, useNow } from './run-parts'
import { cancelConfirmation, formatSeconds, runConfirmation } from '@/lib/deploys'
import { cn } from '@/lib/utils'

import type { Environment, EnvName, Run, UpNext } from '@/lib/deploys-contract'

const MODE: Record<EnvName, string> = {
  Prod: 'Each new image of main deploys automatically.',
  Dev: 'Deploys start by hand.',
}

export function EnvironmentTile({ env, runs, wide }: { env: Environment; runs: readonly Run[]; wide: boolean }) {
  const { live } = env
  const byId = (id: number) => runs.find((r) => r.id === id)

  return (
    <section aria-label={env.name} className="sketch-box flex min-w-0 flex-col gap-4 p-5">
      <header className="flex items-start gap-3">
        <div>
          <h2 className="text-lg font-semibold">{env.name}</h2>
          <p className="text-muted-foreground text-xs">{MODE[env.name]}</p>
        </div>
        <ActionButton
          className="ml-auto"
          action={{ kind: 'run', env: env.name }}
          confirmation={runConfirmation(env)}
        />
      </header>

      <div className={cn('grid gap-5', wide && 'md:grid-cols-2')}>
        <div className="flex min-w-0 flex-col gap-1">
          <span className="annotation">Live now</span>
          {live ? (
            <>
              <span className="font-mono text-2xl">{live.tag}</span>
              {live.subject ? <span className="text-sm">{live.subject}</span> : null}
              <span className="text-muted-foreground text-xs">
                {live.commit ? `main@${short(live.commit)}` : 'commit unknown'} · <Ago at={live.at} /> by {live.by}
              </span>
              <a className={cn(link, 'self-start')} href={live.url} target="_blank" rel="noreferrer">
                Deploy log
              </a>
            </>
          ) : (
            <span className="text-muted-foreground text-sm">
              {env.liveUncertain ? 'The live build is unknown.' : 'No successful deploy in the recent runs.'}
            </span>
          )}
          {env.liveUncertain ? (
            <span className="text-xs">
              A later run can have changed {env.name}, but it did not finish or it could not be read. The live build can be
              different.
            </span>
          ) : null}
        </div>
        <div className={cn('flex min-w-0 flex-col gap-2', wide ? 'md:border-border md:border-l md:pl-5' : 'border-border border-t pt-4')}>
          <Next env={env} byId={byId} />
        </div>
      </div>

      {env.waiting.map(({ runId, stale }) => {
        const run = byId(runId)
        if (!run) return null
        return (
          <div key={runId} className="border-border flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
            <StateBadge run={run} />
            <span>
              Run <code>{run.number}</code> waits for an approval or a permission in Azure DevOps{stale ? ', and it is older than the live build' : ''}.
            </span>
            <a className={link} href={run.url} target="_blank" rel="noreferrer">
              Open it
            </a>
            <ActionButton
              size="xs"
              action={{ kind: 'cancel', buildId: run.id }}
              confirmation={cancelConfirmation(run, 'Cancel it')}
            />
          </div>
        )
      })}
    </section>
  )
}

function distance(next: Extract<UpNext, { kind: 'level' | 'behind' | 'unknown' }>, hasLive: boolean): string {
  if (next.kind === 'level') return 'Live is level with main.'
  if (next.kind === 'behind') return `Live is ${next.by} ${next.by === 1 ? 'commit' : 'commits'} behind main. A commit that changes only docs does not deploy.`
  return hasLive ? 'It is unknown how far main is ahead of live.' : 'Nothing is queued.'
}

function Next({ env, byId }: { env: Environment; byId: (id: number) => Run | undefined }) {
  const next = env.upNext

  if (next.kind === 'run' || next.kind === 'failed') {
    const run = byId(next.runId)
    return run ? <NextRun key={run.id} run={run} /> : null
  }

  return (
    <>
      <span className="annotation">Up next</span>
      {next.kind === 'building' ? (
        <>
          <span className="text-sm font-semibold">Building the image</span>
          <span className="text-sm">{next.subject ?? short(next.commit)}</span>
          <span className="text-muted-foreground text-xs">
            main@{short(next.commit)} · image {next.image}. It deploys by itself when the build ends.
          </span>
        </>
      ) : next.kind === 'imageFailed' ? (
        <>
          <span className="text-sm font-semibold">The image build failed</span>
          <span className="text-sm">{next.subject ?? short(next.commit)}</span>
          <span className="text-muted-foreground text-xs">
            main@{short(next.commit)} · image {next.image}. Nothing deploys until an image build succeeds.
          </span>
          <a className={cn(link, 'self-start')} href={next.url} target="_blank" rel="noreferrer">
            Image build
          </a>
        </>
      ) : (
        <span className="text-sm">{distance(next, env.live !== null)}</span>
      )}
    </>
  )
}

function NextRun({ run }: { run: Run }) {
  const failed = run.state.kind === 'failed' ? run.state.failure : null

  return (
    <>
      <div className="flex items-center gap-2">
        <span className="annotation">{failed ? 'Last deploy' : 'Up next'}</span>
        <StateBadge run={run} />
        <code className="ml-auto font-mono text-xs">{run.tag ?? run.number}</code>
      </div>
      <span className="text-sm">{run.subject ?? short(run.commit)}</span>
      {failed ? (
        <>
          <p className="border-destructive bg-pen-red-tint line-clamp-6 rounded-sm border-[1.5px] px-2 py-1.5 text-sm break-words">
            {failed.cause}
          </p>
          <p className="text-muted-foreground text-xs">
            {failed.step ? `Failed in ${failed.step}.` : 'Failed outside a step.'}
          </p>
        </>
      ) : null}
      {run.state.kind === 'blocked' ? <BlockedNote run={run} /> : null}
      {run.state.kind === 'running' || run.state.kind === 'canceling' || run.state.kind === 'queued' ? (
        <>
          <Elapsed run={run} />
          <PlanSummary run={run} />
          <Steps run={run} />
        </>
      ) : null}
      <Actions run={run} />
    </>
  )
}

function Elapsed({ run }: { run: Run }) {
  const now = useNow(true)
  const started = run.steps?.find((s) => s.startedAt)?.startedAt
  // A retry keeps the queue time of the first attempt.
  if (!started && run.retried) return null
  const since = started ?? run.queuedAt
  const seconds = Math.max(0, Math.round((now - Date.parse(since)) / 1000))

  return (
    <p className="text-muted-foreground text-xs">
      {started ? 'Running for' : 'Queued for'} <span className="font-mono tabular-nums">{formatSeconds(seconds)}</span>
    </p>
  )
}
