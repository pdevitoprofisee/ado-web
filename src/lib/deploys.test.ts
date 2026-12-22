// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  STATUS_FILTERS,
  cancelConfirmation,
  canRetry,
  causeOf,
  deploysSearch,
  environmentsOf,
  filtersOf,
  isBusy,
  liveTagOf,
  parseDeployAction,
  readLog,
  recentRunsOf,
  retryConfirmation,
  runConfirmation,
  statusOf,
  stepSeconds,
  toRun,
} from './deploys'
import { KEY_VAULT_LOG, RECORDS, UNCHANGED_LOG, build, deployedLog, task } from '@/test/deploys-fixtures'

import type { Build, Facts, TimelineRecord } from './deploys'
import type { EnvName, Environment, Run, RunState, UpNext } from './deploys-contract'

const run = (
  id: number,
  logs: readonly string[] | null = deployedLog(`tag${id}`),
  over: Partial<Build> = {},
  records: readonly TimelineRecord[] | null = RECORDS,
): Run => toRun(build(id, over), { records, logs }, null, 'Contoso', false)

const pending = (id: number, records: readonly TimelineRecord[] | null, over: Partial<Build> = {}) =>
  run(id, [], { status: 'inProgress', result: undefined, finishTime: undefined, ...over }, records)

const approval: TimelineRecord = { type: 'Checkpoint.Approval', name: 'Checkpoint.Approval', state: 'inProgress' }
const blocked = (id: number, over: Partial<Build> = {}) => pending(id, [approval], over)
const running = (id: number) => pending(id, [task('Apply infra/azure', 3, { state: 'inProgress', result: null, finishTime: null })])
const queued = (id: number) => pending(id, [], { status: 'notStarted' })
const failed = (id: number) => run(id, KEY_VAULT_LOG, { result: 'failed' })

const commits = [9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => ({ sha: `sha${n}`, subject: `Commit ${n}` }))

const image = (id: number, over: Partial<Build> = {}) =>
  build(id, { buildNumber: `tag${id}`, sourceBranch: 'refs/heads/main', ...over })
const building = (id: number) => image(id, { status: 'inProgress', result: undefined })

const facts = (runs: readonly Run[], over: Partial<Facts> = {}): Facts => ({
  org: 'Contoso',
  runs,
  commits,
  images: [1, 2, 3, 4, 5, 6].map((n) => image(n)),
  environments: ['formation-infra-prod'],
  ...over,
})

const env = (input: Facts, name: EnvName = 'Prod'): Environment => environmentsOf(input).find((e) => e.name === name)!

describe('the state of a run', () => {
  it('reads the tag, the plan and the VM replacement from the logs', () => {
    const logs = ['  # azurerm_linux_virtual_machine.formation must be replaced', ...deployedLog('tag5')]

    expect(run(5, logs)).toMatchObject({
      state: { kind: 'deployed' },
      tag: 'tag5',
      plan: '3 to add, 0 to change, 3 to destroy',
      replacesVm: true,
    })
  })

  it('sees that a tainted VM is replaced', () => {
    expect(readLog(['  # azurerm_linux_virtual_machine.x is tainted, so it must be replaced']).replacesVm).toBe(true)
  })

  it('reads the new tag from a plan that only shows the change', () => {
    expect(readLog(['  ~ image_tag                     = "tag1" -> "tag2"']).tag).toBe('tag2')
  })

  it('says no change when the script skipped the deploy', () => {
    expect(run(5, UNCHANGED_LOG).state).toEqual({ kind: 'unchanged' })
  })

  it('does not claim a deploy when a log or the timeline could not be read', () => {
    expect(run(5, null)).toMatchObject({ state: { kind: 'unverified' }, logUnread: true })
    expect(run(5, null, {}, null)).toMatchObject({ state: { kind: 'unverified' }, steps: null })
  })

  it('needs a finished apply or an empty plan as proof of a deploy', () => {
    const skipped = [task('Plan infra/azure', 2), task('Apply infra/azure', 3, { result: 'skipped' })]

    expect(run(5, [], {}, skipped).state).toEqual({ kind: 'unverified' })
    expect(run(5, ['No changes. Your infrastructure matches the configuration.'], {}, skipped).state).toEqual({ kind: 'deployed' })
    expect(run(5, UNCHANGED_LOG, {}, skipped).state).toEqual({ kind: 'unchanged' })
  })

  it('is canceling until Azure DevOps stops it', () => {
    expect(pending(5, RECORDS, { status: 'cancelling' }).state).toEqual({ kind: 'canceling' })
  })

  it('is blocked while a resource waits for a permission', () => {
    expect(pending(5, [{ ...approval, type: 'Checkpoint.Authorization' }]).state).toEqual({ kind: 'blocked' })
  })

  it('is blocked while the timeline holds a pending approval', () => {
    expect(blocked(5).state).toEqual({ kind: 'blocked' })
  })

  it('is queued until a job or a task runs', () => {
    expect(queued(5).state).toEqual({ kind: 'queued' })
    expect(running(5)).toMatchObject({ state: { kind: 'running' }, applying: true })
  })

  it('lists a step that has not started after the ones that have', () => {
    const waiting = task('Apply infra/azure', 3, { state: 'pending', result: null, startTime: null, finishTime: null })

    expect(pending(5, [waiting, task('Plan infra/azure', 2)]).steps?.map((s) => s.name)).toEqual(['Plan infra/azure', 'Apply infra/azure'])
  })

  it('measures the steps and not the wait between them', () => {
    const steps = run(5, [], {}, [task('Plan infra/azure', 1), task('Apply infra/azure', 8)]).steps!

    expect(stepSeconds(steps, 0)).toBe(60)
  })
})

describe('the cause of a failure', () => {
  it('is the refusal of a run that never started, which leaves the live build certain', () => {
    const over = { result: 'failed', validationResults: [{ result: 'error', message: 'The secure file does not exist.' }] }
    const refused = run(5, [], over, [])

    expect(refused.state).toMatchObject({ failure: { cause: 'The secure file does not exist.' } })
    expect(env(facts([refused, run(4)])).keptImage).toBe('tag4')
    expect(canRetry(build(5, over), [build(5, over)])).toBe(false)
  })

  it('leaves out the raw API response', () => {
    expect(readLog(['Error: creating VM', 'Message: "No quota."', '---', 'API Response:', '{']).errorLines).toEqual([
      'Error: creating VM',
      'Message: "No quota."',
    ])
  })

  it('takes the last error of the KeyVaultForLinux message', () => {
    expect(failed(5).state).toMatchObject({
      kind: 'failed',
      failure: {
        cause:
          "Refreshing 'https://kv.vault.azure.net/secrets/cert' failed with exception: InitFromPEM: Mismatched X509 and private key.: error:05800074:x509 certificate routines::key values mismatch",
      },
    })
    const { errorLines } = readLog(KEY_VAULT_LOG)
    expect(errorLines[0]).toMatch(/^Error: creating Extension/)
    expect(errorLines.length).toBeLessThanOrEqual(12)
  })

  it('falls back to the message, then the error line, then the timeline issue', () => {
    expect(causeOf(['Error: creating VM', 'Message: "No quota."'], 'x')).toBe('No quota.')
    expect(causeOf(['Error: a resource already exists'], 'x')).toBe('a resource already exists')
    expect(causeOf([], 'Script failed with exit code: 1')).toBe('Script failed with exit code: 1')
  })

  it('names the failing step and keeps the issue when the log is unread', () => {
    const records = [
      task('Apply infra/azure', 3, { result: 'failed', issues: [{ type: 'error', message: 'Script failed.' }] }),
    ]

    expect(run(5, null, { result: 'failed' }, records).state).toEqual({
      kind: 'failed',
      failure: { cause: 'Script failed.', step: 'Apply infra/azure', lines: ['Script failed.'] },
    })
  })
})

describe('the live build', () => {
  it('is the newest run that deployed, never the tag of a run that changed nothing', () => {
    const live = env(facts([run(5, UNCHANGED_LOG), run(4)])).live

    expect(live).toMatchObject({ tag: 'tag4', commit: 'sha4', subject: 'Commit 4', runId: 4 })
  })

  it('takes the commit of the image for a manual run, not the commit of the run', () => {
    const manual = run(8, deployedLog('tag4'), { reason: 'manual', triggerInfo: {} })

    expect(env(facts([manual])).live).toMatchObject({ tag: 'tag4', commit: 'sha4' })
    expect(env(facts([manual], { images: null })).live).toMatchObject({ tag: 'tag4', commit: null })
  })

  it('says it is uncertain when a later run could not be read', () => {
    const prod = env(facts([run(5, null), run(4)]))

    expect(prod.live?.tag).toBe('tag4')
    expect(prod.liveUncertain).toBe(true)
    expect(env(facts([run(5), run(4, null)])).liveUncertain).toBe(false)
  })

  it('is uncertain after a run that stopped once its apply started, and not before', () => {
    const stopped = (result: string, apply: Partial<TimelineRecord>) =>
      env(facts([run(5, [], { result }, [task('Plan infra/azure', 2), task('Apply infra/azure', 3, apply)]), run(4)]))

    expect(stopped('failed', { result: 'failed' }).liveUncertain).toBe(true)
    expect(stopped('canceled', { result: 'canceled' }).liveUncertain).toBe(true)
    expect(stopped('failed', { result: 'skipped' }).liveUncertain).toBe(false)
    expect(stopped('canceled', { result: 'canceled', startTime: null }).liveUncertain).toBe(false)
  })

  it('stays uncertain when a retry after an apply did not deploy', () => {
    const again = [task('Plan infra/azure', 2, { previousAttempts: [{}] }), task('Apply infra/azure', 3, { result: 'skipped' })]

    expect(env(facts([run(5, [], { result: 'failed' }, again), run(4)])).liveUncertain).toBe(true)
    expect(env(facts([run(5, UNCHANGED_LOG, {}, again), run(4)])).liveUncertain).toBe(true)
    expect(env(facts([pending(5, again, { status: 'notStarted' }), run(4)])).liveUncertain).toBe(true)
  })

  it('is kept apart for each environment', () => {
    const dev = run(5, deployedLog('tag5'), { templateParameters: { environment: 'Dev' } })

    expect(env(facts([dev, run(4)]), 'Dev').live?.tag).toBe('tag5')
    expect(env(facts([dev, run(4)])).live?.tag).toBe('tag4')
  })
})

describe('up next', () => {
  it('puts a running deploy before a queued one, and both before a failure', () => {
    expect(env(facts([queued(8), running(7), failed(6), run(4)])).upNext).toEqual({ kind: 'run', runId: 7 })
    expect(env(facts([failed(9), queued(8), run(4)])).upNext).toEqual({ kind: 'run', runId: 8 })
  })

  it('puts the newest failure before an image build', () => {
    const input = facts([failed(6), run(4)], { images: [building(7), image(4)] })

    expect(env(input).upNext).toEqual({ kind: 'failed', runId: 6 })
  })

  it('forgets a failure that a later run replaced', () => {
    expect(env(facts([run(9), failed(6)], { images: [image(9)] })).upNext).toEqual({ kind: 'level' })
  })

  it('shows an image build for a commit newer than live, on Prod only', () => {
    const input = facts([run(4)], { images: [building(7), image(4)] })

    expect(env(input).upNext).toEqual({ kind: 'building', commit: 'sha7', subject: 'Commit 7', image: 'tag7' })
    expect(env(input, 'Dev').upNext.kind).not.toBe('building')
    expect(env(facts([run(4)], { images: [building(3), image(4)] })).upNext).toEqual({ kind: 'behind', by: 5 })
  })

  it('forgets an image build once it has a deploy run', () => {
    const canceled = run(7, [], { result: 'canceled' }, [])

    expect(env(facts([canceled, run(4)], { images: [building(7), image(4)] })).upNext).toEqual({ kind: 'behind', by: 5 })
  })

  it('shows a failed image build that nothing replaced', () => {
    const broken = image(7, { result: 'failed' })

    expect(env(facts([run(4)], { images: [broken, image(4)] })).upNext).toMatchObject({ kind: 'imageFailed', image: 'tag7' })
    expect(env(facts([run(4)], { images: [building(8), broken] })).upNext).toMatchObject({ kind: 'building', image: 'tag8' })
    expect(env(facts([run(8)], { images: [broken] })).upNext).toEqual({ kind: 'behind', by: 1 })
  })

  it('forgets a failed or older image build once a newer one succeeded', () => {
    const canceled = run(8, [], { result: 'canceled' }, [])

    for (const old of [image(7, { result: 'failed' }), building(7)]) {
      expect(env(facts([canceled, run(6)], { images: [image(8), old] })).upNext).toEqual({ kind: 'behind', by: 3 })
    }
  })

  it('shows the oldest queued run, because the lock lets it go first', () => {
    expect(env(facts([queued(8), queued(7), run(4)])).upNext).toEqual({ kind: 'run', runId: 7 })
  })

  it('keeps a failure on the tile when a later run did nothing', () => {
    const input = facts([run(8, UNCHANGED_LOG), run(7, [], { result: 'canceled' }, []), failed(6), run(4)])

    expect(env(input).upNext).toEqual({ kind: 'failed', runId: 6 })
  })

  it('counts the commits that main is ahead, and says unknown when unread', () => {
    expect(env(facts([run(6)])).upNext).toEqual({ kind: 'behind', by: 3 })
    expect(env(facts([run(6)], { commits: null })).upNext).toEqual({ kind: 'unknown' })
  })

  it('gives a blocked run newer than live the up next place', () => {
    const prod = env(facts([blocked(7), run(6)]))

    expect(prod.upNext).toEqual({ kind: 'run', runId: 7 })
    expect(prod.waiting).toEqual([])
  })

  it('keeps a blocked run older than live to one line, and never up next', () => {
    const prod = env(facts([run(6), blocked(3)]))

    expect(prod.upNext).toEqual({ kind: 'behind', by: 3 })
    expect(prod.waiting).toEqual([{ runId: 3, stale: true }])
  })

  it('still lists a newer blocked run when another run is active', () => {
    const prod = env(facts([queued(9), blocked(8), run(6)]))

    expect(prod.upNext).toEqual({ kind: 'run', runId: 9 })
    expect(prod.waiting).toEqual([{ runId: 8, stale: false }])
  })
})

describe('retry', () => {
  it('is only for the newest run of its environment, and only when it failed', () => {
    const old = build(4, { result: 'failed' })

    expect(canRetry(old, [old, build(3)])).toBe(true)
    expect(canRetry(old, [build(5), old])).toBe(false)
    expect(canRetry(old, [build(5, { templateParameters: { environment: 'Dev' } }), old])).toBe(true)
    expect(canRetry(build(4), [build(4)])).toBe(false)
  })
})

describe('environments and polling', () => {
  it('says unknown, not missing, when the environments could not be read', () => {
    expect(env(facts([]), 'Dev').setup).toBe('missing')
    expect(env(facts([], { environments: null }), 'Dev').setup).toBe('unknown')
  })

  it('is busy for a moving run or an image build, not for a run that waits for a person', () => {
    expect(isBusy(facts([running(5)]))).toBe(true)
    expect(isBusy(facts([], { images: [building(7)] }))).toBe(true)
    expect(isBusy(facts([blocked(5), run(4)]))).toBe(false)
  })
})

describe('filters', () => {
  it('defaults to Prod with all statuses, and leaves the defaults out of the URL', () => {
    expect(filtersOf(deploysSearch({}))).toEqual({ env: 'Prod', status: 'all' })
    expect(deploysSearch({ env: 'Prod', status: 'all' })).toEqual({ env: undefined, status: undefined })
    expect(filtersOf(deploysSearch({ env: 'All', status: 'nonsense' }))).toEqual({ env: 'Prod', status: 'all' })
    expect(deploysSearch({ env: 'Dev', status: 'failed' })).toEqual({ env: 'Dev', status: 'failed' })
  })

  it('counts a blocked run as active and a run that changed nothing as deployed', () => {
    expect(STATUS_FILTERS.active.has(blocked(5))).toBe(true)
    expect(STATUS_FILTERS.deployed.has(run(5, UNCHANGED_LOG))).toBe(true)
  })
})

describe('the action boundary', () => {
  it('accepts the three actions', () => {
    expect(parseDeployAction({ kind: 'run', env: 'Dev', extra: 1 })).toEqual({ kind: 'run', env: 'Dev' })
    expect(parseDeployAction({ kind: 'cancel', buildId: 5 })).toEqual({ kind: 'cancel', buildId: 5 })
    expect(parseDeployAction({ kind: 'retry', buildId: 5 })).toEqual({ kind: 'retry', buildId: 5 })
  })

  it.each([
    [null],
    [{ kind: 'delete', buildId: 1 }],
    [{ kind: 'run', env: 'All' }],
    [{ kind: 'run', env: 'prod' }],
    [{ kind: 'retry', buildId: '1' }],
    [{ kind: 'cancel', buildId: 1.5 }],
    [{ kind: 'cancel', buildId: -1 }],
  ])('refuses %j', (input) => {
    expect(() => parseDeployAction(input)).toThrow()
  })
})

describe('confirmations', () => {
  it('names the kept image only when it is certain', () => {
    const body = (runs: readonly Run[], name?: EnvName) => runConfirmation(env(facts(runs), name)).body

    expect(body([run(4)])).toContain('It keeps image tag4.')
    expect(body([run(6), blocked(3)])).toContain('It keeps image tag6.')
    expect(body([failed(5), run(4)])).toContain('can be different from tag4')
    expect(body([queued(5), run(4)])).toContain('can be different from tag4')
    expect(body([], 'Dev')).toContain('The first apply takes the image from the variables file')
  })

  it('does not promise a safe cancel when the apply can be running', () => {
    expect(cancelConfirmation(pending(5, null)).body).toContain('could not be read')
    expect(cancelConfirmation(pending(5, [task('Plan infra/azure', 2, { state: 'inProgress' })])).body).toContain('If its apply step starts')
  })

  it('warns about a partly applied infrastructure only while the apply runs', () => {
    expect(cancelConfirmation(running(5)).body).toContain('partly applied')
    expect(cancelConfirmation(queued(5)).body).not.toContain('partly applied')
  })

  it('names the run, the environment and the image of a retry', () => {
    const confirmation = retryConfirmation(failed(5))

    expect(confirmation.title).toContain('2026.12.21.5')
    expect(confirmation.body).toContain('against Prod')
    expect(confirmation.body).toContain('image tag5')
    expect(confirmation.body).toContain('changes nothing when main has a newer image')
    expect(retryConfirmation({ ...failed(5), manual: true }).body).not.toContain('changes nothing')
  })
})

describe('the status of an environment', () => {
  const base = run(5)
  const prod = (upNext: UpNext, liveUncertain = false): Environment => ({
    name: 'Prod',
    setup: 'ready',
    live: { tag: 'tag4', commit: 'sha4', subject: 'Ship it', runId: 4, at: '2026-12-21T10:00:00Z', by: 'Build Service', url: '' },
    liveUncertain,
    keptImage: null,
    upNext,
    waiting: [],
  })
  const described = (state: RunState, step?: string): Run => ({
    ...base,
    subject: 'Change it',
    state,
    steps: step ? [{ name: step, state: 'running', startedAt: null, finishedAt: null }] : [],
  })
  const of = (state: RunState, step?: string) => statusOf(prod({ kind: 'run', runId: 5 }), [described(state, step)])

  it.each([
    ['queued', 'busy', 'Queued'],
    ['running', 'busy', 'Deploying'],
    ['canceling', 'busy', 'Canceling'],
    ['blocked', 'wait', 'Waits for approval'],
  ] as const)('describes a %s run', (kind, tone, label) => {
    expect(of({ kind })).toMatchObject({ tone, label, detail: 'Change it', run: { id: 5 } })
  })

  it('names the step that runs', () => {
    expect(of({ kind: 'running' }, 'Apply').label).toBe('Deploying · Apply')
  })

  it('gives the cause of a failed run', () => {
    const state: RunState = { kind: 'failed', failure: { cause: 'The quota is full.', step: null, lines: [] } }

    expect(statusOf(prod({ kind: 'failed', runId: 5 }), [described(state)])).toMatchObject({
      tone: 'bad',
      label: 'Deploy failed',
      detail: 'The quota is full.',
    })
  })

  it('does not guess about a run that it does not have', () => {
    expect(statusOf(prod({ kind: 'run', runId: 9 }), [base])).toMatchObject({ tone: 'idle', label: 'Unknown', run: null })
  })

  it('describes an image build and a failed one', () => {
    const image = { commit: 'abcdef123456', subject: null, image: '7' }

    expect(statusOf(prod({ kind: 'building', ...image }), [])).toMatchObject({ tone: 'busy', label: 'Building image', detail: 'abcdef12' })
    expect(statusOf(prod({ kind: 'imageFailed', ...image, subject: 'Break it', url: '' }), [])).toMatchObject({
      tone: 'bad',
      label: 'Image build failed',
      detail: 'Break it',
    })
  })

  it('says how far live is from main', () => {
    expect(statusOf(prod({ kind: 'level' }), [])).toMatchObject({ tone: 'ok', label: 'Level with main' })
    expect(statusOf(prod({ kind: 'behind', by: 3 }), [])).toMatchObject({ tone: 'idle', label: '3 behind main' })
    expect(statusOf(prod({ kind: 'unknown' }), []).label).toBe('Distance to main unknown')
    expect(statusOf({ ...prod({ kind: 'unknown' }), live: null }, []).label).toBe('Nothing queued')
  })

  it.each([{ kind: 'level' }, { kind: 'behind', by: 3 }, { kind: 'unknown' }] as const)(
    'claims nothing from an uncertain live build when up next is $kind',
    (upNext) => {
      expect(statusOf(prod(upNext, true), [])).toMatchObject({ tone: 'idle', label: 'Live build uncertain' })
    },
  )

  it('marks the tag of an uncertain live build', () => {
    expect(liveTagOf(prod({ kind: 'level' }))).toBe('tag4')
    expect(liveTagOf(prod({ kind: 'level' }, true))).toBe('tag4 (uncertain)')
    expect(liveTagOf({ ...prod({ kind: 'level' }), live: null })).toBe('no recent deploy')
    expect(liveTagOf({ ...prod({ kind: 'level' }, true), live: null })).toBe('live build unknown')
  })

  it('lists three recent runs, without the live run and the run it already describes', () => {
    const env = prod({ kind: 'run', runId: 8 })
    const dev: Run = { ...run(9), env: 'Dev' }
    const runs = [dev, run(8), run(7), run(6), run(4), run(3), run(2)]

    expect(recentRunsOf(env, runs, statusOf(env, runs)).map((r) => r.id)).toEqual([7, 6, 3])
  })
})
