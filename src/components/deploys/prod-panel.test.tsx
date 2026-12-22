import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render as renderReact, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterContextProvider, createMemoryHistory, createRootRoute, createRouter } from '@tanstack/react-router'

import { ProdPanel } from './prod-panel'
import { environmentsOf, toRun } from '@/lib/deploys'
import { deploysQuery } from '@/server/deploys-fn'
import { KEY_VAULT_LOG, RECORDS, build, deployedLog } from '@/test/deploys-fixtures'

import type { Deployments, Run } from '@/lib/deploys-contract'

vi.mock('@/server/deploys-fn', () => ({ deploysQuery: vi.fn(), deployAction: vi.fn() }))

const query = vi.mocked(deploysQuery)

const run = (id: number, subject: string, logs = deployedLog(`tag${id}`), result = 'succeeded'): Run =>
  toRun(build(id, { result }), { records: RECORDS, logs }, subject, 'Contoso', false)

const live = run(4, 'Ship it')
const older = [run(3, 'Third'), run(2, 'Second'), run(1, 'First')]
const failed = run(6, 'Break it', [...KEY_VAULT_LOG], 'failed')

const deployments = (runs: readonly Run[]): Deployments => ({
  environments: environmentsOf({
    org: 'Contoso',
    runs,
    environments: null,
    commits: [{ sha: 'sha4', subject: 'Ship it' }],
    images: null,
  }),
  runs,
  busy: false,
  warnings: [],
})

const answer = (data: Deployments) => query.mockResolvedValue({ connected: true, error: null, deployments: data })

function render() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })

  return {
    client,
    ...renderReact(
      <RouterContextProvider router={router}>
        <QueryClientProvider client={client}>
          <ProdPanel />
        </QueryClientProvider>
      </RouterContextProvider>,
    ),
  }
}

const panel = async () => within(await screen.findByRole('region', { name: 'Prod deploys' }))

beforeEach(() => {
  query.mockReset()
})

describe('ProdPanel', () => {
  it('shows what is live and three recent runs', async () => {
    answer(deployments([live, ...older]))
    render()
    const prod = await panel()

    expect(prod.getByText('Level with main')).toBeInTheDocument()
    expect(prod.getByText('Live now')).toBeInTheDocument()
    expect(prod.getByText('tag4')).toBeInTheDocument()
    expect(prod.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Third'),
      expect.stringContaining('Second'),
      expect.stringContaining('First'),
    ])
    expect(prod.getByRole('link', { name: 'all deploys' })).toHaveAttribute('href', '/deploys')
    expect(prod.getByRole('button', { name: 'Collapse the Prod panel' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('collapses to one line, and remembers that', async () => {
    answer(deployments([live, ...older]))
    const first = render()

    await userEvent.click((await panel()).getByRole('button', { name: 'Collapse the Prod panel' }))
    first.unmount()
    render()
    const prod = await panel()

    expect(prod.getByRole('button', { name: 'Expand the Prod panel' })).toHaveAttribute('aria-expanded', 'false')
    expect(prod.queryByText('Live now')).not.toBeInTheDocument()
    expect(prod.getByText('Level with main')).toBeInTheDocument()
    expect(prod.getByText('Ship it')).toBeInTheDocument()
    expect(prod.getByText('tag4')).toBeInTheDocument()
  })

  it('says why a deploy failed, open and collapsed', async () => {
    answer(deployments([failed, live]))
    render()
    const prod = await panel()

    expect(prod.getByText('Deploy failed')).toBeInTheDocument()
    expect(prod.getByText(/Mismatched X509/)).toHaveClass('text-pen-red')

    await userEvent.click(prod.getByRole('button', { name: 'Collapse the Prod panel' }))

    expect(prod.getByText(/Mismatched X509/)).toBeInTheDocument()
  })

  it('does not present an uncertain live build as certain', async () => {
    // A cancel after the apply started can have changed the environment.
    answer(deployments([run(5, 'Stop it', ['Plan: 1 to add, 0 to change, 0 to destroy.'], 'canceled'), live]))
    render()
    const prod = await panel()

    expect(prod.getByText('Live build uncertain')).toBeInTheDocument()
    expect(prod.getByText('Last known live')).toBeInTheDocument()
    expect(prod.queryByText('Live now')).not.toBeInTheDocument()
    expect(prod.getByText('tag4 (uncertain)')).toBeInTheDocument()

    await userEvent.click(prod.getByRole('button', { name: 'Collapse the Prod panel' }))

    expect(prod.getByText('tag4 (uncertain)')).toBeInTheDocument()
  })

  it('says that the state is unknown when it never read one', async () => {
    query.mockResolvedValue({ connected: true, error: 'TF400813', deployments: null })
    render()

    expect(await screen.findByText('The Prod state is unknown. TF400813')).toBeInTheDocument()
  })

  it('keeps the last state when a later read fails', async () => {
    answer(deployments([live]))
    const { client } = render()
    await panel()

    query.mockResolvedValue({ connected: true, error: 'TF400813', deployments: null })
    await client.refetchQueries()
    const prod = await panel()

    expect(await prod.findByText('The last read failed.')).toBeInTheDocument()
    expect(prod.getByText('tag4')).toBeInTheDocument()
  })

  it('shows nothing when there is no connection', async () => {
    query.mockResolvedValue({ connected: false, error: 'no token', deployments: null })
    const { container } = render()

    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })
})
