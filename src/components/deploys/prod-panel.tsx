import { Link } from '@tanstack/react-router'
import { HugeiconsIcon } from '@hugeicons/react'
import { ArrowDown01Icon, ArrowUp01Icon } from '@hugeicons/core-free-icons'

import { Ago, StateBadge, link } from './run-parts'
import { Dot, toneText } from './tone'
import { useDeploys } from './use-deploys'
import { liveTagOf, recentRunsOf, statusOf } from '@/lib/deploys'
import { useRememberedFlag } from '@/lib/remembered-flag'
import { cn } from '@/lib/utils'

const OPEN_KEY = 'ado-web.prod-panel.open'

export function ProdPanel() {
  const { deployments, disconnected, error } = useDeploys()
  const [open, setOpen] = useRememberedFlag(OPEN_KEY, true)
  if (disconnected) return null

  const prod = deployments?.environments.find((env) => env.name === 'Prod')
  if (!deployments || !prod) {
    return (
      <p className={cn('sketch-box sketch-box--quiet text-muted-foreground w-full px-3 py-2 text-sm', open && 'min-h-36')}>
        {error ? `The Prod state is unknown. ${error}` : 'Reading the deploy runs…'}
      </p>
    )
  }

  const status = statusOf(prod, deployments.runs)
  const recent = recentRunsOf(prod, deployments.runs, status)
  const { live, liveUncertain } = prod
  const summary = status.detail ?? live?.subject
  const toggle = open ? 'Collapse the Prod panel' : 'Expand the Prod panel'

  return (
    <section aria-label="Prod deploys" className="sketch-box sketch-box--quiet @container flex w-full flex-col text-sm">
      <div className="flex flex-wrap items-center gap-x-2 py-1.5 pr-1.5 pl-3 @xl:flex-nowrap">
        <Dot tone={status.tone} />
        <h2 className="font-semibold">Prod</h2>
        <span className={cn('min-w-0 truncate text-xs', toneText(status.tone))}>{status.label}</span>
        {!open && summary ? (
          <span
            title={summary}
            className={cn('order-last min-w-0 basis-full truncate text-xs @xl:order-none @xl:basis-auto', status.tone === 'bad' && 'text-pen-red')}
          >
            {summary}
          </span>
        ) : null}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {open ? null : <span className="text-muted-foreground font-mono text-xs">{liveTagOf(prod)}</span>}
          <Link to="/deploys" className={link}>
            all deploys
          </Link>
          <button
            type="button"
            aria-label={toggle}
            title={toggle}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="hover:bg-accent grid size-7 place-items-center rounded-sm"
          >
            <HugeiconsIcon icon={open ? ArrowUp01Icon : ArrowDown01Icon} size={16} aria-hidden />
          </button>
        </span>
      </div>

      {error ? (
        <p className="border-border border-t px-3 py-2 text-xs">
          <span className="text-pen-red">The last read failed.</span> This is the state from before it. {error}
        </p>
      ) : null}

      {open ? (
        <>
          {status.detail ? (
            <p title={status.detail} className={cn('border-border line-clamp-2 border-t px-3 py-2 text-xs break-words', status.tone === 'bad' && 'text-pen-red')}>
              {status.detail}
            </p>
          ) : null}
          <div className="border-border grid border-t @xl:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1 p-3">
              <span className="annotation">{liveUncertain ? 'Last known live' : 'Live now'}</span>
              <span className="font-mono text-lg break-words">{liveTagOf(prod)}</span>
              {live ? (
                <>
                  {live.subject ? <span className="truncate text-xs">{live.subject}</span> : null}
                  <span className="text-muted-foreground truncate text-xs">
                    <Ago at={live.at} /> by {live.by}
                  </span>
                </>
              ) : null}
              {liveUncertain ? (
                <span className="text-xs">A later run can have changed Prod. The live build can be different.</span>
              ) : null}
            </div>
            <div className="border-border flex min-w-0 flex-col gap-2 border-t p-3 @xl:border-t-0 @xl:border-l">
              <span className="annotation">Recent</span>
              {recent.length > 0 ? (
                <ol aria-label="Recent runs" className="flex flex-col gap-1.5">
                  {recent.map((run) => (
                    <li key={run.id} className="flex min-w-0 items-center gap-2 text-xs">
                      <span className="flex w-20 shrink-0">
                        <StateBadge run={run} />
                      </span>
                      <span className="truncate">{run.subject ?? run.number}</span>
                      <span className="ml-auto shrink-0">
                        <Ago at={run.finishedAt ?? run.queuedAt} />
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <span className="text-muted-foreground text-xs">No other recent run.</span>
              )}
            </div>
          </div>
        </>
      ) : null}
    </section>
  )
}
