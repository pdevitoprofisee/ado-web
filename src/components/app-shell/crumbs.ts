export interface Crumbs {
  readonly section: string
  readonly to: '/' | '/history' | '/deploys' | '/repos' | '/org-repos' | '/onboarding'
  /** The thing inside the section that the page shows. */
  readonly leaf: string | null
}

const SECTIONS = {
  '': { section: 'Inbox', to: '/' },
  pr: { section: 'Inbox', to: '/' },
  history: { section: 'History', to: '/history' },
  deploys: { section: 'Deploys', to: '/deploys' },
  repos: { section: 'Your repositories', to: '/repos' },
  'org-repos': { section: 'Org repositories', to: '/org-repos' },
  onboarding: { section: 'Connections', to: '/onboarding' },
} as const

const NOT_FOUND = { section: 'Not found', to: '/' } as const

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

export function crumbsOf(pathname: string): Crumbs {
  const [first = '', second, , fourth] = pathname.split('/').filter(Boolean)
  const found = Object.hasOwn(SECTIONS, first) ? SECTIONS[first as keyof typeof SECTIONS] : NOT_FOUND
  const leaf = first === 'pr' && fourth ? `#${fourth}` : first === 'repos' && second ? decoded(second) : null

  return { ...found, leaf }
}
