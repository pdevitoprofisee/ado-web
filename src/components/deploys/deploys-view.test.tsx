import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render as renderReact, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'

import { DeploysView } from './deploys-view'
import { environmentsOf, filtersOf, toRun } from '@/lib/deploys'
import { KEY_VAULT_LOG, RECORDS, build, deployedLog, task } from '@/test/deploys-fixtures'
import { deployAction } from '@/server/deploys-fn'

import type { Deployments, Run } from '@/lib/deploys-contract'

vi.mock('@/server/deploys-fn', () => ({ deployAction: vi.fn() }))

const action = vi.mocked(deployAction)

const live = toRun(build(4), { records: RECORDS, logs: deployedLog('tag4') }, 'Ship it', 'Contoso', false)
const failed = toRun(build(6, { result: 'failed' }), { records: RECORDS, logs: KEY_VAULT_LOG }, 'Break it', 'Contoso', true)
const applying = toRun(
  build(7, { status: 'inProgress', result: undefined, finishTime: undefined }),
  { records: [task('Apply infra/azure', 3, { state: 'inProgress', result: null, finishTime: null })], logs: [] },
  'Deploying it',
  'Contoso',
  false,
)
const blocked = toRun(
  build(3, { status: 'inProgress', result: undefined, finishTime: undefined }),
  { records: [{ type: 'Checkpoint.Approval', name: 'Checkpoint.Approval', state: 'inProgress' }], logs: [] },
  'Old one',
  'Contoso',
  false,
)

const deployments = (runs: readonly Run[], environments: string[] | null = ['formation-infra-prod']): Deployments => ({
  environments: environmentsOf({ org: 'Contoso', runs, environments, commits: null, images: null }),
  runs,
  busy: false,
  warnings: [],
})

const render = (data: Deployments) => {
  const client = new QueryClient()
  const view = (d: Deployments) => (
    <QueryClientProvider client={client}>
      <DeploysView deployments={d} filters={filtersOf({})} onFilter={vi.fn()} />
    </QueryClientProvider>
  )
  const { rerender } = renderReact(view(data))
  return { client, poll: (next: Deployments) => rerender(view(next)) }
}

const tile = () => within(screen.getByRole('region', { name: 'Prod' }))

afterEach(() => {
  vi.useRealTimers()
})

beforeEach(() => {
  action.mockReset()
  action.mockResolvedValue({ ok: true, error: null })
})

describe('DeploysView', () => {
  it('offers only Prod and Dev, with Prod pressed', () => {
    render(deployments([live]))

    const buttons = within(screen.getByRole('group', { name: 'Environment' })).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['Prod', 'Dev'])
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true')
  })

  it('says how to set up an environment that does not exist', () => {
    render(deployments([live]))

    expect(screen.getByText('formation-infra-dev')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Dev' })).not.toBeInTheDocument()
  })

  it('does not claim an environment is not set up when the read failed', () => {
    render(deployments([live], null))

    expect(screen.queryByText(/is not set up/)).not.toBeInTheDocument()
    expect(screen.getByText(/it is unknown whether it is set up/)).toBeInTheDocument()
  })

  it('has no approval controls for a blocked run, only a link and Cancel', () => {
    render(deployments([live, blocked]))

    expect(tile().getByText(/it is older than the live build/)).toBeInTheDocument()
    expect(tile().getByRole('link', { name: 'Open it' })).toHaveAttribute('href', blocked.url)
    expect(tile().getByRole('button', { name: 'Cancel it' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /approve|reject/i })).not.toBeInTheDocument()
  })

  it.each([
    ['Run deploy', [live], 'Run a deploy of main to Prod?', /keeps image tag4/, { kind: 'run', env: 'Prod' }, 'Deploy main to Prod'],
    ['Retry failed stage', [failed, live], 'Retry the failed stage of 2026.12.21.6?', /with the commit of this run/, { kind: 'retry', buildId: 6 }, 'Retry stage'],
    ['Cancel run', [applying, live], 'Cancel run 2026.12.21.7?', /partly applied/, { kind: 'cancel', buildId: 7 }, 'Cancel the run'],
    ['Cancel it', [live, blocked], 'Cancel run 2026.12.21.3?', /does not deploy/, { kind: 'cancel', buildId: 3 }, 'Cancel the run'],
  ] as const)('%s asks first and sends only after the confirmation', async (trigger, runs, title, body, sent, confirm) => {
    const user = userEvent.setup()
    render(deployments(runs))

    await user.click(tile().getByRole('button', { name: trigger }))
    let dialog = within(screen.getByRole('dialog', { name: title }))
    expect(dialog.getByText(body)).toBeInTheDocument()

    await user.click(dialog.getByRole('button', { name: 'Go back' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(action).not.toHaveBeenCalled()

    await user.click(tile().getByRole('button', { name: trigger }))
    dialog = within(screen.getByRole('dialog', { name: title }))
    await user.click(dialog.getByRole('button', { name: confirm }))

    expect(action).toHaveBeenCalledExactlyOnceWith({ data: sent })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('sends once for a double press and shows what Azure DevOps refused', async () => {
    const user = userEvent.setup()
    let answer: (value: { ok: boolean; error: string }) => void = () => {}
    action.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const { client } = render(deployments([live]))
    const invalidate = vi.spyOn(client, 'invalidateQueries')

    await user.click(tile().getByRole('button', { name: 'Run deploy' }))
    await user.dblClick(screen.getByRole('button', { name: 'Deploy main to Prod' }))
    expect(action).toHaveBeenCalledTimes(1)

    answer({ ok: false, error: 'TF401027: you need Queue builds.' })
    expect(await screen.findByRole('alert')).toHaveTextContent('TF401027')
    expect(screen.getByRole('button', { name: 'Deploy main to Prod' })).toBeEnabled()
    expect(invalidate).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Go back' }))
    expect(invalidate).toHaveBeenCalled()
  })

  it('closes a dialog, and never moves it to another run, when the next run changes', async () => {
    const user = userEvent.setup()
    const { poll } = render(deployments([applying, live]))
    await user.click(tile().getByRole('button', { name: 'Cancel run' }))
    expect(screen.getByRole('dialog', { name: 'Cancel run 2026.12.21.7?' })).toBeInTheDocument()

    poll(deployments([{ ...applying, id: 8, number: '2026.12.21.8' }, live]))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('stays open on Escape while it sends, and reads again after a success', async () => {
    const user = userEvent.setup()
    let answer: (value: { ok: boolean; error: string | null }) => void = () => {}
    action.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const { client } = render(deployments([live]))
    const invalidate = vi.spyOn(client, 'invalidateQueries')

    await user.click(tile().getByRole('button', { name: 'Run deploy' }))
    await user.click(screen.getByRole('button', { name: 'Deploy main to Prod' }))
    screen.getByRole('dialog').focus()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    answer({ ok: true, error: null })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['deploys'] })
  })

  it('sends a press at once when the browser is offline, and does not hold it', async () => {
    const user = userEvent.setup()
    onlineManager.setOnline(false)
    try {
      render(deployments([live]))
      await user.click(tile().getByRole('button', { name: 'Run deploy' }))
      await user.click(screen.getByRole('button', { name: 'Deploy main to Prod' }))
      expect(action).toHaveBeenCalledTimes(1)
    } finally {
      onlineManager.setOnline(true)
    }
  })

  it('keeps an age current with no new data', () => {
    vi.useFakeTimers({ now: Date.parse(live.finishedAt!) + 5 * 60_000 })
    render(deployments([live]))
    const text = () => tile().getByTitle(live.finishedAt!).textContent
    const before = text()

    act(() => void vi.advanceTimersByTime(60 * 60_000))

    expect(text()).not.toBe(before)
  })

  it('says the live build is unknown when the runs could not be read', () => {
    render(deployments([toRun(build(4), { records: null, logs: null }, null, 'Contoso', false)]))

    expect(tile().getByText('The live build is unknown.')).toBeInTheDocument()
  })

  it('offers no retry for a failed run that is not the newest', () => {
    render(deployments([{ ...failed, retryable: false }, live]))

    expect(screen.queryByRole('button', { name: 'Retry failed stage' })).not.toBeInTheDocument()
  })

  it('opens a row to the error and the steps', async () => {
    const user = userEvent.setup()
    render(deployments([failed, live]))
    const list = within(screen.getByRole('region', { name: 'Deploys' }))

    await user.click(list.getByRole('button', { name: /Break it/ }))

    expect(list.getByText(/Error: creating Extension/)).toBeInTheDocument()
    expect(list.getByText('Plan infra/azure')).toBeInTheDocument()
    expect(list.getByRole('button', { name: 'Retry failed stage' })).toBeInTheDocument()
  })
})
