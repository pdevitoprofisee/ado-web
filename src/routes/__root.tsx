import {
  HeadContent,
  Scripts,
  createRootRouteWithContext,
} from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'

import TanStackQueryDevtools from '../integrations/tanstack-query/devtools'
import { CommandProvider } from '../commands/command-provider'
import { Notifications } from '../components/notifications/notifications'

import appCss from '../styles.css?url'

import type { QueryClient } from '@tanstack/react-query'

interface MyRouterContext {
  queryClient: QueryClient
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
  // SSR off for app routes. Inherited by every child route; the shell below is
  // prerendered once at build time and everything else renders on the client.
  ssr: false,
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'ado-web',
      },
    ],
    links: [
      {
        rel: 'stylesheet',
        href: appCss,
      },
      // Served from `public/` at the root, so this path is literal rather than a
      // bundler import: the file carries hand-written CSS for its own dark
      // variant, and putting it through the asset pipeline would only add a
      // hash to a URL nothing links to twice.
      {
        rel: 'icon',
        type: 'image/svg+xml',
        href: import.meta.env.DEV ? '/favicon-dev.svg' : '/favicon.svg',
      },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      {/* The grain overlay is fixed and covers the viewport, so it belongs
          once here rather than per-panel — one continuous sheet. */}
      <body className="paper-grain">
        {/* The app's one keydown listener, and the `?` sheet it renders. */}
        <CommandProvider>
          {children}
          {/* A sibling of the page rather than something inside it: the bell and
              its panel belong to the app, not to a route, and they need to be
              under the provider to claim `b` and Escape. Not wrapped — a div
              around `{children}` would put a block between `<body>` and every
              page's own layout. */}
          <Notifications />
        </CommandProvider>
        <TanStackDevtools
          config={{
            position: 'bottom-right',
          }}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
            TanStackQueryDevtools,
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}
