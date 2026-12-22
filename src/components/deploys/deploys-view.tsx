import { DeployList } from './deploy-list'
import { EnvironmentTile } from './environment-tile'
import { environmentName } from '@/lib/deploys'
import { cn } from '@/lib/utils'

import type { Filters } from '@/lib/deploys'
import type { Deployments } from '@/lib/deploys-contract'

export function DeploysView({
  deployments,
  filters,
  onFilter,
}: {
  deployments: Deployments
  filters: Filters
  onFilter: (filters: Filters) => void
}) {
  const { environments, runs, warnings } = deployments
  const tiles = environments.filter((e) => e.setup === 'ready' || e.live)
  const others = environments.filter((e) => e.setup !== 'ready' && !e.live)

  return (
    <>
      {warnings.length > 0 ? (
        <div role="status" className="border-pen-amber bg-pen-amber-tint w-full rounded-sm border-[1.5px] px-3 py-2 text-xs">
          <ul>
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className={cn('grid w-full items-start gap-5', tiles.length > 1 && 'md:grid-cols-2')}>
        {tiles.map((e) => (
          <EnvironmentTile key={e.name} env={e} runs={runs} wide={tiles.length === 1} />
        ))}
      </div>
      {others.map((e) => (
        <p key={e.name} className="text-muted-foreground text-xs">
          <strong className="font-semibold">{e.name}</strong>
          {e.setup === 'missing' ? (
            <>
              {' '}
              is not set up. Create the environment <code>{environmentName(e.name)}</code> in Azure DevOps to see it here.
            </>
          ) : (
            ': it is unknown whether it is set up, because the Azure DevOps environments could not be read.'
          )}
        </p>
      ))}
      <DeployList
        runs={runs}
        liveRunIds={environments.flatMap((e) => (e.live ? [e.live.runId] : []))}
        filters={filters}
        onFilter={onFilter}
      />
    </>
  )
}
