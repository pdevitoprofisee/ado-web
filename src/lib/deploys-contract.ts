export const ENVIRONMENTS = ['Prod', 'Dev'] as const

export type EnvName = (typeof ENVIRONMENTS)[number]

export interface Step {
  readonly name: string
  readonly state: 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped' | 'canceled'
  readonly startedAt: string | null
  readonly finishedAt: string | null
}

export interface Failure {
  readonly cause: string
  readonly step: string | null
  readonly lines: readonly string[]
}

export type RunState =
  | { readonly kind: 'queued' }
  | { readonly kind: 'running' }
  | { readonly kind: 'canceling' }
  | { readonly kind: 'blocked' }
  | { readonly kind: 'deployed' }
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'unverified' }
  | { readonly kind: 'failed'; readonly failure: Failure }
  | { readonly kind: 'canceled' }

export interface Run {
  readonly id: number
  readonly number: string
  readonly env: EnvName
  readonly state: RunState
  readonly commit: string
  readonly subject: string | null
  readonly by: string
  readonly manual: boolean
  readonly queuedAt: string
  readonly finishedAt: string | null
  readonly tag: string | null
  readonly plan: string | null
  readonly replacesVm: boolean
  readonly applying: boolean | null
  readonly retried: boolean
  readonly retryable: boolean
  readonly steps: readonly Step[] | null
  readonly logUnread: boolean
  readonly url: string
}

export interface LiveBuild {
  readonly tag: string
  /** The commit of the image, which for a manual run is not the commit of the run. */
  readonly commit: string | null
  readonly subject: string | null
  readonly runId: number
  readonly at: string
  readonly by: string
  readonly url: string
}

export type UpNext =
  | { readonly kind: 'run'; readonly runId: number }
  | { readonly kind: 'failed'; readonly runId: number }
  | { readonly kind: 'building'; readonly commit: string; readonly subject: string | null; readonly image: string }
  | {
      readonly kind: 'imageFailed'
      readonly commit: string
      readonly subject: string | null
      readonly image: string
      readonly url: string
    }
  | { readonly kind: 'level' }
  | { readonly kind: 'behind'; readonly by: number }
  | { readonly kind: 'unknown' }

export interface Environment {
  readonly name: EnvName
  readonly setup: 'ready' | 'missing' | 'unknown'
  readonly live: LiveBuild | null
  readonly liveUncertain: boolean
  /** The image that a manual run keeps, or `null` when that is not certain. */
  readonly keptImage: string | null
  readonly upNext: UpNext
  readonly waiting: readonly { readonly runId: number; readonly stale: boolean }[]
}

export interface Deployments {
  readonly environments: readonly Environment[]
  readonly runs: readonly Run[]
  readonly busy: boolean
  readonly warnings: readonly string[]
}

export type DeployAction =
  | { readonly kind: 'retry'; readonly buildId: number }
  | { readonly kind: 'cancel'; readonly buildId: number }
  | { readonly kind: 'run'; readonly env: EnvName }
