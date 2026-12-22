import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { Dialog, Modal, ModalOverlay } from 'react-aria-components'
import { HugeiconsIcon } from '@hugeicons/react'
import { ArrowRight01Icon, SidebarLeftIcon } from '@hugeicons/core-free-icons'

import { AppSidebar } from './app-sidebar'
import { crumbsOf } from './crumbs'
import { useCommand } from '@/commands/command-provider'
import { isTextEntry } from '@/commands/text-entry'
import { useDeploys } from '@/components/deploys/use-deploys'
import { Notifications } from '@/components/notifications/notifications'
import { useNotifications } from '@/components/notifications/use-notifications'
import { useRememberedFlag } from '@/lib/remembered-flag'
import { cn } from '@/lib/utils'

import type { ReactNode } from 'react'

const OPEN_KEY = 'ado-web.sidebar.open'
// A window that is not wide keeps its own choice: the open sidebar leaves the inbox rows no room for a title.
const MEDIUM_OPEN_KEY = 'ado-web.sidebar.open.medium'
const NARROW = '(max-width: 767px)'
const MEDIUM = '(max-width: 1023px)'

function useMediaQuery(media: string): boolean {
  const [watch, matches] = useMemo(
    () => [
      (changed: () => void) => {
        const query = window.matchMedia?.(media)
        query?.addEventListener('change', changed)
        return () => query?.removeEventListener('change', changed)
      },
      () => window.matchMedia?.(media).matches ?? false,
    ],
    [media],
  )
  return useSyncExternalStore(watch, matches)
}

// Ctrl+B in a text field on a Mac moves the cursor back.
const editsText = (event: KeyboardEvent) =>
  !event.metaKey && navigator.platform.startsWith('Mac') && isTextEntry(event.target)

/** Takes Escape while the sheet is up, so that it does not also go back a page. */
function CloseOnEscape({ onClose }: { onClose: () => void }) {
  useCommand('nav.back', onClose)
  return null
}

/** Must render on the client only: it reads the window and storage as it starts. */
export function AppShell({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (state) => state.location.pathname })
  const narrow = useMediaQuery(NARROW)
  const medium = useMediaQuery(MEDIUM)
  const wideChoice = useRememberedFlag(OPEN_KEY, true)
  const mediumChoice = useRememberedFlag(MEDIUM_OPEN_KEY, false)
  const [open, setOpen] = medium ? mediumChoice : wideChoice
  const [sheet, setSheet] = useState(false)
  const [notifications, setNotifications] = useState(false)
  const unread = useNotifications().data?.unread ?? 0
  useDeploys('poller')

  // A sheet left open would block a wide window, where it has no trigger.
  if (sheet && !narrow) setSheet(false)
  useEffect(() => setSheet(false), [path])

  const toggle = () => (narrow ? setSheet(!sheet) : setOpen(!open))

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'b' || !(event.ctrlKey || event.metaKey)) return
      if (event.altKey || event.shiftKey || event.repeat || event.defaultPrevented || editsText(event)) return
      event.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const openNotifications = () => {
    setSheet(false)
    setNotifications(true)
  }
  const { section, to, leaf } = crumbsOf(path)

  return (
    <div className="flex min-h-svh">
      {narrow ? null : (
        <aside
          className={cn(
            'bg-sidebar border-sidebar-border sticky top-0 z-30 h-svh shrink-0 self-start border-r motion-safe:transition-[width] motion-safe:duration-200',
            open ? 'w-64' : 'w-12',
          )}
        >
          <AppSidebar open={open} path={path} onOpenNotifications={openNotifications} />
          {/* For the pointer only: the keyboard has the trigger and Ctrl+B. */}
          <button
            type="button"
            tabIndex={-1}
            aria-label="Sidebar edge"
            title="Toggle the sidebar"
            onClick={toggle}
            className="hover:after:bg-line-strong absolute inset-y-0 -right-2 w-4 cursor-ew-resize after:absolute after:inset-y-0 after:left-1/2 after:w-0.5"
          />
        </aside>
      )}

      <ModalOverlay isDismissable isOpen={narrow && sheet} onOpenChange={setSheet} className="fixed inset-0 z-50 bg-black/50">
        <Modal className="bg-sidebar border-sidebar-border fixed inset-y-0 left-0 w-72 max-w-[85vw] border-r">
          <Dialog aria-label="Navigation" className="h-full outline-none">
            <CloseOnEscape onClose={() => setSheet(false)} />
            {/* A link to the current page changes no path, so the click closes the sheet too. */}
            <div className="h-full" onClick={(event) => (event.target as Element).closest('a') && setSheet(false)}>
              <AppSidebar open path={path} onOpenNotifications={openNotifications} />
            </div>
          </Dialog>
        </Modal>
      </ModalOverlay>

      <div className="min-w-0 flex-1">
        <div className="flex h-12 items-center gap-2 px-3 text-sm">
          <button
            type="button"
            aria-label={narrow && unread ? `Toggle the sidebar, ${unread} unread notifications` : 'Toggle the sidebar'}
            aria-expanded={narrow ? sheet : open}
            title="Toggle the sidebar (Ctrl+B)"
            onClick={toggle}
            className="hover:bg-accent relative grid size-7 shrink-0 place-items-center rounded-sm"
          >
            <HugeiconsIcon icon={SidebarLeftIcon} size={16} aria-hidden />
            {narrow && unread ? <span aria-hidden className="bg-pen-red absolute top-0.5 right-0.5 size-2 rounded-full" /> : null}
          </button>
          <span className="bg-line-soft h-4 w-px" aria-hidden />
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
            {leaf ? (
              <>
                <Link to={to} activeOptions={{ exact: true }} className="text-muted-foreground hover:text-ink shrink-0">
                  {section}
                </Link>
                <HugeiconsIcon icon={ArrowRight01Icon} size={12} aria-hidden className="text-muted-foreground shrink-0" />
                <span aria-current="page" className="truncate">{leaf}</span>
              </>
            ) : (
              <span>{section}</span>
            )}
          </nav>
        </div>
        {children}
      </div>

      <Notifications isOpen={notifications} onOpenChange={setNotifications} />
    </div>
  )
}
