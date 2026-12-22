import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { DEPLOYS_KEY } from '@/components/deploys/action-button'
import { DeploysView } from '@/components/deploys/deploys-view'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { CADENCE, useCadence } from '@/lib/cadence'
import { deploysSearch, filtersOf } from '@/lib/deploys'
import { pageTitle } from '@/lib/page-title'
import { deploysQuery } from '@/server/deploys-fn'

export const Route = createFileRoute('/deploys')({
  component: DeploysPage,
  validateSearch: deploysSearch,
  head: () => pageTitle('Deploys'),
})

function DeploysPage() {
  const filters = filtersOf(Route.useSearch())
  const navigate = useNavigate({ from: '/deploys' })
  const interval = useCadence(CADENCE.deploys)
  const query = useQuery({
    queryKey: DEPLOYS_KEY,
    // Thrown, so that a failed poll keeps the last good answer on screen.
    queryFn: async () => {
      const result = await deploysQuery()
      if (result.connected && result.error) throw new Error(result.error)
      return result
    },
    refetchInterval: ({ state }) =>
      interval !== false && state.data?.deployments?.busy ? CADENCE.deploysBusy : interval,
    staleTime: 0,
  })
  const deployments = query.data?.deployments ?? null

  return (
    <main className="mx-auto flex max-w-4xl flex-col items-start gap-5 p-8">
      <header className="flex w-full items-baseline justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            <span className="sketch-underline sketch-underline--teal">Deploys</span>
          </h1>
          <p className="text-muted-foreground text-xs">
            What <span className="font-mono">formation-deploy</span> has live, what it deploys now, and what failed.
          </p>
        </div>
        <p className="text-muted-foreground text-xs">
          <Link to="/" className="text-ink hover:text-teal-600 underline underline-offset-4">
            inbox
          </Link>
        </p>
      </header>

      {query.isPending ? (
        <p className="sketch-box sketch-box--quiet text-muted-foreground w-full px-3 py-2 text-sm">
          Reading the deploy runs…
        </p>
      ) : null}

      {query.data && !query.data.connected ? (
        <Alert>
          <AlertTitle>Not connected yet</AlertTitle>
          <AlertDescription>
            Add an Azure DevOps personal access token in <Link to="/onboarding">connections</Link> and this page will
            fill in.
          </AlertDescription>
        </Alert>
      ) : null}

      {query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Azure DevOps did not answer</AlertTitle>
          <AlertDescription>{query.error.message}</AlertDescription>
        </Alert>
      ) : null}

      {deployments ? (
        <DeploysView
          deployments={deployments}
          filters={filters}
          onFilter={(next) =>
            void navigate({
              search: deploysSearch({ env: next.env, status: next.status }),
              replace: true,
            })
          }
        />
      ) : null}
    </main>
  )
}
