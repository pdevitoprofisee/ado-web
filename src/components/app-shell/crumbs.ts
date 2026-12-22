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

export function crumbsOf(pathname: string): Crumbs {
  const [first = '', second, , fourth] = pathname.split('/').filter(Boolean)
  const found = Object.hasOwn(SECTIONS, first) ? SECTIONS[first as keyof typeof SECTIONS] : SECTIONS['']
  const leaf = first === 'pr' && fourth ? `#${fourth}` : first === 'repos' && second ? decodeURIComponent(second) : null

  return { ...found, leaf }
}
