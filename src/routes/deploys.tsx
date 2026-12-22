import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'

import { DeploysView } from '@/components/deploys/deploys-view'
import { useDeploys } from '@/components/deploys/use-deploys'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { deploysSearch, filtersOf } from '@/lib/deploys'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/deploys')({
  component: DeploysPage,
  validateSearch: deploysSearch,
  head: () => pageTitle('Deploys'),
})

function DeploysPage() {
  const filters = filtersOf(Route.useSearch())
  const navigate = useNavigate({ from: '/deploys' })
  const { deployments, disconnected, error, pending } = useDeploys('page')
  return (
    <main className="mx-auto flex max-w-4xl flex-col items-start gap-5 p-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          <span className="sketch-underline sketch-underline--teal">Deploys</span>
        </h1>
        <p className="text-muted-foreground text-xs">
          What <span className="font-mono">formation-deploy</span> has live, what it deploys now, and what failed.
        </p>
      </header>

      {pending ? (
        <p className="sketch-box sketch-box--quiet text-muted-foreground w-full px-3 py-2 text-sm">
          Reading the deploy runs…
        </p>
      ) : null}

      {disconnected ? (
        <Alert>
          <AlertTitle>Not connected yet</AlertTitle>
          <AlertDescription>
            Add an Azure DevOps personal access token in <Link to="/onboarding">connections</Link> and this page will
            fill in.
          </AlertDescription>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Azure DevOps did not answer</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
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
