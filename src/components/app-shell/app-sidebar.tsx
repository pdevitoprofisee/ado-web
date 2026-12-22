import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Button, Focusable, Menu, MenuItem, MenuTrigger, Popover, Tooltip, TooltipTrigger } from 'react-aria-components'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  BoardMathIcon,
  Building03Icon,
  Clock01Icon,
  FolderGitTwoIcon,
  InboxIcon,
  Notification03Icon,
  PlugSocketIcon,
  Rocket01Icon,
  UnfoldMoreIcon,
} from '@hugeicons/core-free-icons'

import { useShowShortcuts } from '@/commands/command-provider'
import { Dot, ToneMark, toneText } from '@/components/deploys/tone'
import { useDeploys } from '@/components/deploys/use-deploys'
import { useNotifications } from '@/components/notifications/use-notifications'
import { Kbd } from '@/components/ui/kbd'
import { liveTagOf, statusOf } from '@/lib/deploys'
import { INBOX_KEY } from '@/lib/inbox-cache'
import { cn } from '@/lib/utils'
import { inboxQuery } from '@/server/inbox-fn'

import type { ReactElement, ReactNode } from 'react'

type Icon = typeof InboxIcon

const row = (open: boolean, active = false) =>
  cn(
    'hover:bg-sidebar-accent flex h-8 shrink-0 items-center gap-2 rounded-sm text-sm outline-none',
    open ? 'w-full px-2' : 'w-8 justify-center',
    active && 'bg-sidebar-accent text-sidebar-accent-foreground font-semibold',
  )

const TIP = 'bg-popover text-popover-foreground border-line-soft shadow-popover z-50 rounded-sm border px-2 py-1 text-xs'

/** Names an item that shows only its icon. */
function Tip({ label, open, children }: { label: string; open: boolean; children: ReactElement }) {
  return (
    <TooltipTrigger delay={0} closeDelay={0} isDisabled={open}>
      {children}
      <Tooltip placement="right" offset={8} className={TIP}>
        {label}
      </Tooltip>
    </TooltipTrigger>
  )
}

function Inside({ icon, open, mark, children }: { icon: Icon; open: boolean; mark?: ReactNode; children?: ReactNode }) {
  return (
    <>
      <span className="relative shrink-0">
        <HugeiconsIcon icon={icon} size={16} aria-hidden />
        {!open && mark ? <span className="absolute -top-1.5 -right-2 flex">{mark}</span> : null}
      </span>
      {open ? children : null}
    </>
  )
}

interface ItemProps {
  to: '/' | '/deploys' | '/history' | '/repos' | '/org-repos' | '/onboarding'
  icon: Icon
  label: string
  /** The name when only the icon shows, where it has to say more than the label. */
  name?: string
  open: boolean
  active: boolean
  mark?: ReactNode
  extra?: ReactNode
}

function Item({ to, icon, label, name = label, open, active, mark, extra }: ItemProps) {
  return (
    <Tip label={name} open={open}>
      <Focusable>
        <Link
          to={to}
          aria-label={open ? undefined : name}
          aria-current={active ? 'page' : undefined}
          activeOptions={{ exact: true, includeSearch: false }}
          className={row(open, active)}
        >
          <Inside icon={icon} open={open} mark={mark}>
            <span className="truncate">{label}</span>
            {extra}
          </Inside>
        </Link>
      </Focusable>
    </Tip>
  )
}

function Group({ label, open, children }: { label: string; open: boolean; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1 p-2">
      {open ? (
        <span aria-hidden className="annotation flex h-8 items-center px-2">
          {label}
        </span>
      ) : null}
      {children}
    </div>
  )
}

function DeploysItem({ open, active }: { open: boolean; active: boolean }) {
  const { deployments, disconnected, error } = useDeploys()
  const env = disconnected ? undefined : deployments?.environments.find((e) => e.name === 'Prod')
  const last = env && deployments ? statusOf(env, deployments.runs) : null
  const status = last && error ? ({ ...last, tone: 'idle', label: 'Last read failed', detail: error } as const) : last
  const unread = error ? 'State unknown' : 'Reading…'

  return (
    <>
      <Item
        to="/deploys"
        icon={Rocket01Icon}
        label="Deploys"
        name={env && status ? `Deploys, Prod: ${status.label}, ${liveTagOf(env)}` : 'Deploys'}
        open={open}
        active={active}
        mark={status ? <ToneMark tone={status.tone} /> : null}
      />
      {open && !disconnected ? (
        <div className="border-sidebar-border ml-4 border-l pl-2">
          {env && status ? (
            <Link to="/deploys" title={status.detail ?? undefined} className="hover:bg-sidebar-accent flex flex-col rounded-sm px-2 py-1 text-xs">
              <span className="flex items-center gap-2">
                <Dot tone={status.tone} />
                <span className="font-semibold">Prod</span>
                <span className={cn('ml-auto truncate', toneText(status.tone))}>{status.label}</span>
              </span>
              <span className="text-muted-foreground truncate pl-4 font-mono">{liveTagOf(env)}</span>
            </Link>
          ) : (
            <span className="text-muted-foreground block px-2 py-1 text-xs">{unread}</span>
          )}
        </div>
      ) : null}
    </>
  )
}

/** Reads what the inbox page has fetched, and never fetches. */
function useCachedInbox() {
  return useQuery({
    queryKey: INBOX_KEY,
    queryFn: () => inboxQuery({ data: { fresh: false } }),
    enabled: false,
  }).data?.inbox
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((word) => word[0])
    .slice(0, 2)
    .join('')

export function AppSidebar({ open, path, onOpenNotifications }: { open: boolean; path: string; onOpenNotifications: () => void }) {
  const inbox = useCachedInbox()
  const unread = useNotifications().data?.unread ?? 0
  const showShortcuts = useShowShortcuts()
  const count = inbox ? inbox.mine.length + inbox.assignedToMe.length : null
  const name = inbox?.identity.displayName ?? 'Account'
  const teams = inbox?.teams.map((team) => team.name).join(', ')
  const bell = unread ? `Notifications, ${unread} unread` : 'Notifications'
  const badge = unread ? (
    <span aria-hidden className="prof-badge prof-badge--red text-2xs ml-auto px-1.5 py-0.5 leading-none">
      {unread > 99 ? '99+' : unread}
    </span>
  ) : null
  const within = (section: string) => path === section || path.startsWith(`${section}/`)

  return (
    <div className="flex h-full flex-col">
      <div className="p-2">
        <Link
          to="/"
          aria-label="ado-web home"
          className={cn('flex items-center gap-2 rounded-sm', open ? 'hover:bg-sidebar-accent h-12 px-2' : 'size-8 justify-center')}
        >
          <span className="bg-teal-100 grid size-8 shrink-0 place-items-center rounded-sm">
            {/* The app's mark. `public/favicon.svg` and `favicon-dev.svg` are hand copies of it. */}
            <HugeiconsIcon icon={BoardMathIcon} size={18} className="text-pen-green" aria-hidden />
          </span>
          {open ? (
            <span className="flex flex-col leading-tight">
              <span className="text-sm font-semibold">ado-web</span>
              <span className="text-muted-foreground text-xs">Azure DevOps</span>
            </span>
          ) : null}
        </Link>
      </div>

      <nav aria-label="Main" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <Group label="Work" open={open}>
          <Item
            to="/"
            icon={InboxIcon}
            label="Inbox"
            name={count === null ? 'Inbox' : `Inbox, ${count} open pull requests`}
            open={open}
            active={path === '/' || within('/pr')}
            extra={
              count === null ? null : (
                <span className="text-muted-foreground ml-auto font-mono text-xs tabular-nums">
                  {count}
                  <span className="sr-only"> open pull requests</span>
                </span>
              )
            }
          />
          <DeploysItem open={open} active={within('/deploys')} />
          <Item to="/history" icon={Clock01Icon} label="History" open={open} active={within('/history')} />
        </Group>
        <Group label="Code" open={open}>
          <Item to="/repos" icon={FolderGitTwoIcon} label="Your repositories" open={open} active={within('/repos')} />
          <Item to="/org-repos" icon={Building03Icon} label="Org repositories" open={open} active={within('/org-repos')} />
        </Group>
      </nav>

      <div className="border-sidebar-border flex flex-col gap-1 border-t p-2">
        <Tip label={bell} open={open}>
          <Button aria-label={bell} onPress={onOpenNotifications} className={row(open)}>
            <Inside icon={Notification03Icon} open={open} mark={badge}>
              <span className="truncate">Notifications</span>
              {badge}
            </Inside>
          </Button>
        </Tip>
        <Item to="/onboarding" icon={PlugSocketIcon} label="Connections" open={open} active={within('/onboarding')} />
        <MenuTrigger>
          <Tip label={name} open={open}>
            <Button
              aria-label={`Account menu for ${name}`}
              className={cn('hover:bg-sidebar-accent flex items-center gap-2 rounded-sm text-left outline-none', open ? 'h-12 w-full px-2' : 'size-8 justify-center')}
            >
              <span aria-hidden className="bg-paper-3 grid size-8 shrink-0 place-items-center rounded-sm text-xs font-semibold">
                {initials(name)}
              </span>
              {open ? (
                <>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className="truncate text-sm font-semibold">{name}</span>
                    {teams ? <span className="text-muted-foreground truncate text-xs">{teams}</span> : null}
                  </span>
                  <HugeiconsIcon icon={UnfoldMoreIcon} size={14} aria-hidden className="ml-auto shrink-0" />
                </>
              ) : null}
            </Button>
          </Tip>
          <Popover placement="right bottom" className="bg-popover text-popover-foreground border-line-soft shadow-popover min-w-52 rounded-sm border p-1">
            <Menu className="outline-none">
              <MenuItem
                textValue="Keyboard shortcuts"
                onAction={showShortcuts}
                className="focus:bg-accent flex cursor-default items-center justify-between gap-4 rounded-sm px-2 py-1.5 text-sm outline-none"
              >
                Keyboard shortcuts <Kbd>?</Kbd>
              </MenuItem>
            </Menu>
          </Popover>
        </MenuTrigger>
      </div>
    </div>
  )
}
