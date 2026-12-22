import { ENVIRONMENTS } from './deploys-contract'

import type {
  DeployAction,
  Environment,
  EnvName,
  Failure,
  LiveBuild,
  Run,
  RunState,
  Step,
  UpNext,
} from './deploys-contract'

export interface Build {
  readonly id: number
  readonly buildNumber: string
  readonly status: string
  readonly result?: string
  readonly reason: string
  readonly sourceVersion: string
  readonly sourceBranch?: string
  readonly queueTime: string
  readonly finishTime?: string
  readonly requestedFor?: { readonly displayName: string }
  readonly templateParameters?: { readonly environment?: string }
  readonly triggerInfo?: { readonly version?: string }
  readonly validationResults?: readonly { readonly result: string; readonly message: string }[]
}

export interface TimelineRecord {
  readonly type: string
  readonly name: string
  readonly identifier?: string | null
  readonly state: string
  readonly result?: string | null
  readonly startTime?: string | null
  readonly finishTime?: string | null
  readonly log?: { readonly id: number } | null
  readonly previousAttempts?: readonly unknown[] | null
  readonly issues?: readonly { readonly type: string; readonly message: string }[] | null
}

export interface Commit {
  readonly sha: string
  readonly subject: string
}

const STEP_NAME = /^(Plan|Apply|Check the|Checkout)/
const LOGGED_STEP = /^(Plan|Apply) /

const millis = (at: string | null | undefined) => (at ? Date.parse(at) : Number.MAX_SAFE_INTEGER)

const byStart = (x: TimelineRecord, y: TimelineRecord) => millis(x.startTime) - millis(y.startTime)

export const stepRecords = (records: readonly TimelineRecord[]): TimelineRecord[] =>
  records.filter((r) => r.type === 'Task' && STEP_NAME.test(r.name)).sort(byStart)

export const logIds = (records: readonly TimelineRecord[]): number[] =>
  stepRecords(records).flatMap((r) =>
    LOGGED_STEP.test(r.name) && r.state !== 'pending' && r.result !== 'skipped' && r.log ? [r.log.id] : [],
  )

const isApply = (step: { readonly name: string }) => step.name.startsWith('Apply ')

function stepState(r: TimelineRecord): Step['state'] {
  if (r.state === 'pending') return 'pending'
  if (r.state === 'inProgress') return 'running'
  if (r.result === 'failed') return 'failed'
  if (r.result === 'skipped') return 'skipped'
  if (r.result === 'canceled' || r.result === 'abandoned') return 'canceled'
  return 'succeeded'
}

const toStep = (r: TimelineRecord): Step => ({
  name: r.name.replace(/ \S+@.*/, ''),
  state: stepState(r),
  startedAt: r.startTime ?? null,
  finishedAt: r.finishTime ?? null,
})

const ANSI = /\x1b\[[0-9;]*m/g

export interface LogFacts {
  readonly tag: string | null
  readonly plan: string | null
  readonly replacesVm: boolean
  readonly changesNothing: boolean
  readonly alreadyApplied: boolean
  readonly errorLines: readonly string[]
}

const ERROR_LINES = 12

export function readLog(raw: readonly string[]): LogFacts {
  const lines = raw.map((l) => l.replace(ANSI, ''))
  const last = (pattern: RegExp) =>
    lines.reduce<string | null>((found, line) => pattern.exec(line)?.[1] ?? found, null)
  // OpenTofu draws a box around each error.
  const bare = lines.map((l) => l.replace(/^[│╷╵]\s?/, ''))
  const at = bare.findIndex((l) => /^\s*Error:/.test(l))
  // The raw API response comes after this rule, and it repeats the message.
  const rule = bare.findIndex((l, i) => i > at && /^\s*-{3}\s*$/.test(l))

  return {
    // The apply prints the output as it is. A plan alone prints only the change to it.
    tag: last(/^\s*image_tag\s*=\s*"([^"]+)"/) ?? last(/^\s*[+~]\s*image_tag\s*=.*"([^"]+)"\s*$/),
    plan: last(/^Plan: (.*?)\.?$/),
    replacesVm: lines.some((l) => /azurerm_linux_virtual_machine\S* .*must be replaced/.test(l)),
    alreadyApplied: lines.some((l) => /^No changes\./.test(l)),
    changesNothing: lines.some((l) => /so this run of \S+ changes nothing/.test(l)),
    errorLines: at < 0 ? [] : bare.slice(at, rule < 0 ? undefined : rule).filter((l) => l.trim()).slice(0, ERROR_LINES),
  }
}

export function causeOf(errorLines: readonly string[], issue: string | null): string {
  const text = errorLines.join('\n')
  const specific =
    /last error was:\s*(.*?)'?\.?\s*More information/i.exec(text)?.[1] ?? /Message: "(.*)"/.exec(text)?.[1]

  return specific ?? errorLines[0]?.replace(/^\s*Error:\s*/, '') ?? issue ?? 'The log has no error text.'
}

export interface Detail {
  readonly records: readonly TimelineRecord[] | null
  readonly logs: readonly string[] | null
}

const isDone = (build: Build) => build.status === 'completed'

/** Why Azure DevOps refused to start the run, or `null`. Such a run has no timeline. */
export const refusalOf = (build: Build): string | null =>
  build.validationResults?.find((v) => v.result === 'error')?.message ?? null

function failureOf(build: Build, records: readonly TimelineRecord[], facts: LogFacts | null): Failure {
  const refusal = refusalOf(build)
  if (refusal) return { cause: refusal, step: null, lines: [refusal] }
  const steps = stepRecords(records)
  const failed = steps.find((r) => r.result === 'failed')
  const issue = [...(failed ? [failed] : []), ...records]
    .flatMap((r) => r.issues ?? [])
    .find((i) => i.type === 'error')?.message
  const lines = facts?.errorLines ?? []

  return {
    cause: causeOf(lines, issue ?? null),
    step: failed ? toStep(failed).name : null,
    lines: lines.length > 0 ? lines : issue ? [issue] : [],
  }
}

const WAITS_FOR_A_PERSON = new Set(['Checkpoint.Approval', 'Checkpoint.Authorization'])

function stateOf(build: Build, records: readonly TimelineRecord[] | null, facts: LogFacts | null): RunState {
  if (!isDone(build)) {
    if (build.status === 'cancelling') return { kind: 'canceling' }
    if (records === null) return { kind: build.status === 'inProgress' ? 'running' : 'queued' }
    if (records.some((r) => WAITS_FOR_A_PERSON.has(r.type) && r.state === 'inProgress')) return { kind: 'blocked' }
    const working = records.some((r) => (r.type === 'Task' || r.type === 'Job') && r.state === 'inProgress')
    return { kind: working ? 'running' : 'queued' }
  }
  if (build.result === 'failed') return { kind: 'failed', failure: failureOf(build, records ?? [], facts) }
  if (build.result !== 'succeeded' && build.result !== 'partiallySucceeded') return { kind: 'canceled' }
  if (records === null || facts === null) return { kind: 'unverified' }
  if (facts.changesNothing) return { kind: 'unchanged' }
  const applied = stepRecords(records).some((r) => isApply(r) && stepState(r) === 'succeeded')
  return { kind: applied || facts.alreadyApplied ? 'deployed' : 'unverified' }
}

export const envOf = (build: Build): EnvName => (build.templateParameters?.environment === 'Dev' ? 'Dev' : 'Prod')

export const canRetry = (build: Build, builds: readonly Build[]): boolean =>
  isDone(build) &&
  build.result === 'failed' &&
  refusalOf(build) === null &&
  builds.every((b) => envOf(b) !== envOf(build) || b.id <= build.id)

const buildUrl = (org: string, id: number) => `https://dev.azure.com/${org}/Products/_build/results?buildId=${id}`

export function toRun(build: Build, detail: Detail, subject: string | null, org: string, retryable: boolean): Run {
  const { records, logs } = detail
  const facts = logs === null ? null : readLog(logs)
  const state = stateOf(build, records, facts)
  const trigger = build.triggerInfo?.version ?? null
  const tag = state.kind === 'unchanged' || state.kind === 'unverified' ? trigger : (facts?.tag ?? trigger)

  return {
    id: build.id,
    number: build.buildNumber,
    env: envOf(build),
    state,
    commit: build.sourceVersion,
    subject,
    by: build.requestedFor?.displayName ?? '',
    manual: build.reason === 'manual',
    queuedAt: build.queueTime,
    finishedAt: build.finishTime ?? null,
    tag,
    plan: facts?.plan ?? null,
    replacesVm: facts?.replacesVm ?? false,
    applying: isDone(build)
      ? false
      : records && records.some((r) => r.type === 'Task' && isApply(r) && r.state === 'inProgress'),
    retried: (records ?? []).some((r) => (r.previousAttempts?.length ?? 0) > 0),
    retryable,
    steps: records === null ? null : stepRecords(records).map(toStep),
    logUnread: logs === null && records !== null,
    url: buildUrl(org, build.id),
  }
}

export const isActive = (run: Run): boolean =>
  run.state.kind === 'queued' || run.state.kind === 'running' || run.state.kind === 'canceling' || run.state.kind === 'blocked'

const isMoving = (run: Run): boolean => isActive(run) && run.state.kind !== 'blocked'

export interface Facts {
  readonly org: string
  readonly runs: readonly Run[]
  readonly commits: readonly Commit[] | null
  readonly images: readonly Build[] | null
  readonly environments: readonly string[] | null
}

function leavesDoubt(run: Run): boolean {
  if (run.state.kind === 'unverified') return true
  // The timeline holds only the newest attempt, and an earlier one can have applied.
  if (run.retried && run.state.kind !== 'deployed') return true
  if (run.state.kind !== 'failed' && run.state.kind !== 'canceled') return false
  return (
    run.steps === null ||
    run.steps.some((s) => isApply(s) && s.startedAt !== null && s.state !== 'skipped')
  )
}

function liveOf(env: EnvName, facts: Facts): { live: LiveBuild | null; uncertain: boolean } {
  const newestFirst = facts.runs
    .filter((r) => r.env === env)
    .sort((x, y) => millis(y.finishedAt) - millis(x.finishedAt))
  const at = newestFirst.findIndex((r) => r.state.kind === 'deployed' && r.tag !== null)
  const newer = at < 0 ? newestFirst : newestFirst.slice(0, at)
  const uncertain = newer.some(leavesDoubt)
  const run = newestFirst[at]
  if (!run?.tag) return { live: null, uncertain }

  const image = facts.images?.find((b) => b.buildNumber === run.tag)?.sourceVersion
  // The pipeline refuses an automatic run whose commit is not the commit of its image.
  const commit = image ?? (!run.manual && run.commit ? run.commit : null)

  return {
    live: {
      tag: run.tag,
      commit,
      subject: facts.commits?.find((c) => c.sha === commit)?.subject ?? null,
      runId: run.id,
      at: run.finishedAt!,
      by: run.by,
      url: run.url,
    },
    uncertain,
  }
}

const position = (facts: Facts, sha: string | null): number => facts.commits?.findIndex((c) => c.sha === sha) ?? -1

function isStale(run: Run, live: LiveBuild | null, facts: Facts): boolean {
  if (!live) return false
  const liveAt = position(facts, live.commit)
  const at = position(facts, run.commit)
  if (liveAt >= 0 && at >= 0 && at !== liveAt) return at > liveAt
  return run.id < live.runId
}

function upNextOf(env: EnvName, live: LiveBuild | null, facts: Facts): UpNext {
  const runs = facts.runs.filter((r) => r.env === env)
  const active =
    runs.find((r) => r.state.kind === 'running') ??
    runs.find((r) => r.state.kind === 'canceling') ??
    // The lock of the environment lets the oldest run go first.
    runs.filter((r) => r.state.kind === 'queued').at(-1) ??
    runs.find((r) => r.state.kind === 'blocked' && !isStale(r, live, facts))
  if (active) return { kind: 'run', runId: active.id }

  const newest = runs.find(
    (r) => r.state.kind !== 'blocked' && r.state.kind !== 'unchanged' && (r.state.kind !== 'canceled' || leavesDoubt(r)),
  )
  if (newest?.state.kind === 'failed') return { kind: 'failed', runId: newest.id }

  const liveAt = position(facts, live?.commit ?? null)
  const subjectOf = (sha: string) => facts.commits?.find((c) => c.sha === sha)?.subject ?? null
  // The deploy starts before the image run ends, so an image that has a deploy run is no longer next.
  const newestImage = facts.images?.find((b) => b.sourceBranch === 'refs/heads/main')
  const imageAt = position(facts, newestImage?.sourceVersion ?? null)
  const image =
    runs.some((r) => r.tag === newestImage?.buildNumber) || (liveAt >= 0 && imageAt >= liveAt) ? undefined : newestImage
  // Each image of main deploys to Prod by itself.
  if (image && !isDone(image) && env === 'Prod') {
    return {
      kind: 'building',
      commit: image.sourceVersion,
      subject: subjectOf(image.sourceVersion),
      image: image.buildNumber,
    }
  }
  if (image?.result === 'failed' && env === 'Prod') {
    return {
      kind: 'imageFailed',
      commit: image.sourceVersion,
      subject: subjectOf(image.sourceVersion),
      image: image.buildNumber,
      url: buildUrl(facts.org, image.id),
    }
  }

  if (liveAt < 0) return { kind: 'unknown' }
  return liveAt === 0 ? { kind: 'level' } : { kind: 'behind', by: liveAt }
}

function environmentOf(env: EnvName, facts: Facts): Environment {
  const { live, uncertain } = liveOf(env, facts)
  const deployAhead = facts.runs.some(
    (r) => r.env === env && isActive(r) && !(r.state.kind === 'blocked' && isStale(r, live, facts)),
  )
  const upNext = upNextOf(env, live, facts)
  const shown = upNext.kind === 'run' ? upNext.runId : null

  return {
    name: env,
    setup:
      facts.environments === null
        ? 'unknown'
        : facts.environments.includes(environmentName(env))
          ? 'ready'
          : 'missing',
    live,
    liveUncertain: uncertain,
    keptImage: live && !uncertain && !deployAhead ? live.tag : null,
    upNext,
    waiting: facts.runs
      .filter((r) => r.env === env && r.state.kind === 'blocked' && r.id !== shown)
      .map((r) => ({ runId: r.id, stale: isStale(r, live, facts) })),
  }
}

export const environmentName = (env: EnvName): string => `formation-infra-${env.toLowerCase()}`

export const environmentsOf = (facts: Facts): Environment[] => ENVIRONMENTS.map((env) => environmentOf(env, facts))

export const isBusy = (facts: Facts): boolean =>
  facts.runs.some(isMoving) ||
  (facts.images ?? []).some((b) => b.status !== 'completed' && b.sourceBranch === 'refs/heads/main')

export const STATUS_FILTERS = {
  all: { label: 'All', has: () => true },
  active: { label: 'Active', has: isActive },
  deployed: {
    label: 'Deployed',
    has: (r: Run) => r.state.kind === 'deployed' || r.state.kind === 'unchanged' || r.state.kind === 'unverified',
  },
  failed: { label: 'Failed', has: (r: Run) => r.state.kind === 'failed' },
  canceled: { label: 'Canceled', has: (r: Run) => r.state.kind === 'canceled' },
} as const

export type StatusFilter = keyof typeof STATUS_FILTERS

export interface DeploysSearch {
  readonly env?: 'Dev'
  readonly status?: Exclude<StatusFilter, 'all'>
}

export function deploysSearch(search: Record<string, unknown>): DeploysSearch {
  const status = search.status
  return {
    env: search.env === 'Dev' ? 'Dev' : undefined,
    status:
      typeof status === 'string' && status !== 'all' && Object.hasOwn(STATUS_FILTERS, status)
        ? (status as DeploysSearch['status'])
        : undefined,
  }
}

export interface Filters {
  readonly env: EnvName
  readonly status: StatusFilter
}

export const filtersOf = (search: DeploysSearch): Filters => ({
  env: search.env ?? 'Prod',
  status: search.status ?? 'all',
})

export function stepSeconds(steps: readonly Step[], now: number): number | null {
  const ran = steps.filter((s) => s.startedAt !== null && s.state !== 'skipped')
  if (ran.length === 0) return null
  const ms = ran.reduce((sum, s) => sum + Math.max(0, (s.finishedAt ? Date.parse(s.finishedAt) : now) - Date.parse(s.startedAt!)), 0)
  return Math.round(ms / 1000)
}

export function formatSeconds(s: number): string {
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`
}

export interface Confirmation {
  readonly trigger: string
  readonly title: string
  readonly body: string
  readonly confirm: string
}

export function retryConfirmation(run: Run): Confirmation {
  return {
    trigger: 'Retry failed stage',
    title: `Retry the failed stage of ${run.number}?`,
    body: `Azure DevOps runs the failed stage again against ${run.env}, with the commit of this run${run.tag ? ` and image ${run.tag}` : ''}. It can change the infrastructure.${run.manual ? '' : ' It changes nothing when main has a newer image.'} A change that replaces the server VM takes ${run.env} down while it runs.`,
    confirm: 'Retry stage',
  }
}

function cancelEffect(run: Run): string {
  if (run.applying) {
    return `The apply step is running against ${run.env}. Canceling it can leave the infrastructure partly applied.`
  }
  if (run.applying === null) {
    return `The steps of this run could not be read. If its apply step is running, canceling can leave ${run.env} partly applied.`
  }
  if (run.state.kind === 'running') {
    return `The run stops. If its apply step starts before that, canceling can leave ${run.env} partly applied.`
  }
  return `The run stops, and it does not deploy${run.tag ? ` image ${run.tag}` : ''} to ${run.env}.`
}

export function cancelConfirmation(run: Run, trigger = 'Cancel run'): Confirmation {
  return {
    trigger,
    title: `Cancel run ${run.number}?`,
    body: cancelEffect(run),
    confirm: 'Cancel the run',
  }
}

export function runConfirmation({ name: env, live, keptImage }: Environment): Confirmation {
  const image = keptImage
    ? `It keeps image ${keptImage}.`
    : live
      ? `It uses the image of the last apply that started, which can be different from ${live.tag}.`
      : 'It uses the image of the last apply. The first apply takes the image from the variables file.'
  return {
    trigger: 'Run deploy',
    title: `Run a deploy of main to ${env}?`,
    body: `It applies the infrastructure of main. ${image} A change that replaces the server VM takes ${env} down while it runs.`,
    confirm: `Deploy main to ${env}`,
  }
}

export function parseDeployAction(input: unknown): DeployAction {
  const raw = (input ?? {}) as Record<string, unknown>

  if (raw.kind === 'run') {
    const env = ENVIRONMENTS.find((e) => e === raw.env)
    if (!env) throw new Error('env must be Prod or Dev.')
    return { kind: 'run', env }
  }
  if (raw.kind === 'retry' || raw.kind === 'cancel') {
    if (!Number.isSafeInteger(raw.buildId) || (raw.buildId as number) <= 0) {
      throw new Error('buildId must be a positive number.')
    }
    return { kind: raw.kind, buildId: raw.buildId as number }
  }
  throw new Error('kind must be retry, cancel or run.')
}

export const short = (sha: string) => sha.slice(0, 8)

export type Tone = 'ok' | 'busy' | 'bad' | 'wait' | 'idle'

export interface DeployStatus {
  readonly tone: Tone
  readonly label: string
  readonly detail: string | null
  /** The run that the status describes. */
  readonly run: Run | null
}

const status = (tone: Tone, label: string, detail: string | null = null, run: Run | null = null): DeployStatus => ({
  tone,
  label,
  detail,
  run,
})

const UNCERTAIN = 'Live build uncertain'

function runStatus(run: Run): DeployStatus {
  const step = run.steps?.find((s) => s.state === 'running')?.name
  const moving = (label: string) => status('busy', step ? `${label} · ${step}` : label, run.subject, run)

  switch (run.state.kind) {
    case 'queued':
      return moving('Queued')
    case 'running':
      return moving('Deploying')
    case 'canceling':
      return moving('Canceling')
    case 'blocked':
      return status('wait', 'Waits for approval', run.subject, run)
    case 'failed':
      return status('bad', 'Deploy failed', run.state.failure.cause, run)
    // A finished run is never up next.
    case 'deployed':
    case 'unchanged':
    case 'unverified':
    case 'canceled':
      return status('idle', 'Unknown', run.subject, run)
  }
}

export function statusOf(env: Environment, runs: readonly Run[]): DeployStatus {
  const next = env.upNext
  switch (next.kind) {
    case 'run':
    case 'failed': {
      const run = runs.find((r) => r.id === next.runId)
      return run ? runStatus(run) : status('idle', 'Unknown')
    }
    case 'building':
      return status('busy', 'Building image', next.subject ?? short(next.commit))
    case 'imageFailed':
      return status('bad', 'Image build failed', next.subject ?? short(next.commit))
    // The distance to main is measured from the live build, so doubt about that build is doubt about the distance.
    case 'level':
      return env.liveUncertain ? status('idle', UNCERTAIN) : status('ok', 'Level with main')
    case 'behind':
      return env.liveUncertain ? status('idle', UNCERTAIN) : status('idle', `${next.by} behind main`)
    case 'unknown':
      if (env.liveUncertain) return status('idle', UNCERTAIN)
      return status('idle', env.live ? 'Distance to main unknown' : 'Nothing queued')
  }
}

export function liveTagOf({ live, liveUncertain }: Environment): string {
  if (!live) return liveUncertain ? 'live build unknown' : 'no recent deploy'
  return liveUncertain ? `${live.tag} (uncertain)` : live.tag
}

/** The newest runs that the live build and the status do not already show. */
export const recentRunsOf = (env: Environment, runs: readonly Run[], { run }: DeployStatus): Run[] =>
  runs.filter((r) => r.env === env.name && r.id !== env.live?.runId && r.id !== run?.id).slice(0, 3)
