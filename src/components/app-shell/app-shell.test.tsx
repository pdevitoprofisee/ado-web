import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render as renderReact, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router'

import { AppShell } from './app-shell'
import { CommandProvider } from '@/commands/command-provider'
import { ProdPanel } from '@/components/deploys/prod-panel'
import { environmentsOf, toRun } from '@/lib/deploys'
import { INBOX_KEY } from '@/lib/inbox-cache'
import { deploysQuery } from '@/server/deploys-fn'
import { inboxQuery } from '@/server/inbox-fn'
import { notificationsQuery } from '@/server/notifications-fn'
import { KEY_VAULT_LOG, RECORDS, build } from '@/test/deploys-fixtures'

vi.mock('@/server/deploys-fn', () => ({ deploysQuery: vi.fn(), deployAction: vi.fn() }))
vi.mock('@/server/inbox-fn', () => ({ inboxQuery: vi.fn() }))
vi.mock('@/server/notifications-fn', () => ({ notificationsQuery: vi.fn() }))

const deploys = vi.mocked(deploysQuery)

const failed = toRun(build(6, { result: 'failed' }), { records: RECORDS, logs: KEY_VAULT_LOG }, 'Break it', 'Contoso', false)

const connected = () =>
  deploys.mockResolvedValue({
    connected: true,
    error: null,
    deployments: {
      environments: environmentsOf({ org: 'Contoso', runs: [failed], environments: null, commits: null, images: null }),
      runs: [failed],
      busy: false,
      warnings: [],
    },
  })

const inbox = {
  connected: true,
  error: null,
  rateLimit: null,
  inbox: {
    identity: { id: 'me', displayName: 'Ada Lovelace' },
    teams: [{ name: 'Engines' }],
    mine: [{ id: 1 }, { id: 2 }],
    assignedToMe: [{ id: 3 }],
  },
}

function render({ at = '/', cached = true } = {}) {
  const root = createRootRoute({
    component: () => (
      <AppShell>
        <Outlet />
      </AppShell>
    ),
  })
  const page = (path: string, component = () => <p>page {path}</p>) =>
    createRoute({ getParentRoute: () => root, path, component })
  const router = createRouter({
    routeTree: root.addChildren([
      page('/', () => <><ProdPanel /></>),
      page('/deploys'),
      page('/history'),
      page('/repos'),
      page('/org-repos'),
      page('/onboarding'),
      page('/pr/$projectId/$repositoryId/$prId'),
    ]),
    history: createMemoryHistory({ initialEntries: [at] }),
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  if (cached) client.setQueryData(INBOX_KEY, inbox)

  renderReact(
    <QueryClientProvider client={client}>
      <CommandProvider>
        <RouterProvider router={router} />
      </CommandProvider>
    </QueryClientProvider>,
  )

  return { router }
}

const sidebar = async () => within(await screen.findByRole('navigation', { name: 'Main' }))
const trigger = () => screen.getByRole('button', { name: 'Toggle the sidebar' })

const windowWidth = (width: number) =>
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: width <= Number(/max-width: (\d+)px/.exec(media)?.[1]),
    addEventListener: () => {},
    removeEventListener: () => {},
  }))

beforeEach(() => {
  deploys.mockReset()
  connected()
  vi.mocked(inboxQuery).mockReset()
  vi.mocked(notificationsQuery).mockResolvedValue({ items: [], unread: 2, updates: [] })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the sidebar', () => {
  it('collapses and expands, and remembers that', async () => {
    render()
    await sidebar()
    expect(trigger()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Work')).toBeInTheDocument()

    await userEvent.click(trigger())

    expect(trigger()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Work')).not.toBeInTheDocument()
    expect(localStorage.getItem('ado-web.sidebar.open')).toBe('false')
  })

  it('starts collapsed when that was the last choice, with a name on each item', async () => {
    localStorage.setItem('ado-web.sidebar.open', 'false')
    render()
    const nav = await sidebar()

    await waitFor(() =>
      expect(nav.getByRole('link', { name: 'Deploys, Prod: Deploy failed, live build unknown' })).toBeInTheDocument(),
    )
    for (const name of ['Inbox, 3 open pull requests', 'History', 'Your repositories', 'Org repositories']) {
      expect(nav.getByRole('link', { name })).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: 'Notifications, 2 unread' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Connections' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Account menu for Ada Lovelace' })).toBeInTheDocument()

    await userEvent.tab()
    await userEvent.tab()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Inbox, 3 open pull requests')
  })

  it('starts as icons in a window that is not wide, and keeps that choice apart', async () => {
    windowWidth(800)
    render()
    await sidebar()
    expect(trigger()).toHaveAttribute('aria-expanded', 'false')

    await userEvent.click(trigger())

    expect(trigger()).toHaveAttribute('aria-expanded', 'true')
    expect(localStorage.getItem('ado-web.sidebar.open.medium')).toBe('true')
    expect(localStorage.getItem('ado-web.sidebar.open')).toBeNull()
  })

  it('toggles on Ctrl+B and Cmd+B, and leaves a plain b to the notifications', async () => {
    render()
    await sidebar()

    await userEvent.keyboard('{Control>}b{/Control}')
    expect(trigger()).toHaveAttribute('aria-expanded', 'false')
    await userEvent.keyboard('{Meta>}b{/Meta}')
    expect(trigger()).toHaveAttribute('aria-expanded', 'true')

    await userEvent.keyboard('b')
    expect(await screen.findByRole('dialog', { name: 'Notifications' })).toBeInTheDocument()
  })

  it('marks the link of the current section', async () => {
    render({ at: '/history' })
    const nav = await sidebar()

    expect(nav.getByRole('link', { name: 'History' })).toHaveAttribute('aria-current', 'page')
    expect(nav.getByRole('link', { name: /^Inbox/ })).not.toHaveAttribute('aria-current')

    await userEvent.click(nav.getByRole('link', { name: /^Inbox/ }))

    await waitFor(() => expect(nav.getByRole('link', { name: /^Inbox/ })).toHaveAttribute('aria-current', 'page'))
    expect(nav.getByRole('link', { name: 'History' })).not.toHaveAttribute('aria-current')
  })

  it('keeps the inbox current on a pull request, and names it in the breadcrumb', async () => {
    render({ at: '/pr/p/r/42' })
    const nav = await sidebar()

    expect(nav.getByRole('link', { name: /^Inbox/ })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('Inbox#42')
  })

  it('shows the state of Prod', async () => {
    render()
    const nav = await sidebar()

    expect(await nav.findByRole('link', { name: /Prod.*Deploy failed/ })).toHaveAttribute('href', '/deploys')
  })

  it('shows no state and no error without a connection', async () => {
    deploys.mockResolvedValue({ connected: false, error: 'no token', deployments: null })
    render({ cached: false })
    const nav = await sidebar()

    await waitFor(() => expect(nav.queryByText('Reading…')).not.toBeInTheDocument())
    expect(nav.queryByText('Prod')).not.toBeInTheDocument()
    expect(screen.queryByText(/no token|unknown/i)).not.toBeInTheDocument()
  })

  it('does not fetch the inbox', async () => {
    render({ cached: false })
    await sidebar()

    expect(screen.getByRole('button', { name: 'Account menu for Account' })).toBeInTheDocument()
    expect(inboxQuery).not.toHaveBeenCalled()
  })

  it('opens the notifications and the shortcut sheet', async () => {
    render()
    await sidebar()

    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }))
    expect(await screen.findByRole('dialog', { name: 'Notifications' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Close notifications' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: 'Account menu for Ada Lovelace' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /Keyboard shortcuts/ }))
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument()
  })

  it('is a sheet on a narrow window, which closes after a navigation and on Escape', async () => {
    windowWidth(390)
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    const { router } = render()
    await screen.findByRole('navigation', { name: 'Breadcrumb' })
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()

    await userEvent.click(trigger())
    const sheet = within(await screen.findByRole('dialog', { name: 'Navigation' }))
    await userEvent.click(sheet.getByRole('link', { name: 'History' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(router.state.location.pathname).toBe('/history')

    await userEvent.click(trigger())
    await screen.findByRole('dialog', { name: 'Navigation' })
    await userEvent.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(back).not.toHaveBeenCalled()
    back.mockRestore()
  })

  it('has one deploy poll, and a change of page reads nothing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render()
    const nav = await sidebar()
    await screen.findByRole('region', { name: 'Prod deploys' })

    await act(() => vi.advanceTimersByTimeAsync(30_000))
    await user.click(nav.getByRole('link', { name: 'History' }))
    await user.click(nav.getByRole('link', { name: /^Inbox/ }))
    await screen.findByRole('region', { name: 'Prod deploys' })
    expect(deploys).toHaveBeenCalledTimes(1)

    await act(() => vi.advanceTimersByTimeAsync(31_000))
    expect(deploys).toHaveBeenCalledTimes(2)

    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(deploys).toHaveBeenCalledTimes(3)
  })
})
