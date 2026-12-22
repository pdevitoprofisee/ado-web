import { decodeLog, retryBuild, retryStage } from './checks'
import { canRetry, envOf, environmentsOf, isBusy, logIds, refusalOf, toRun } from '../lib/deploys'

import type { AdoClient } from './ado-client'
import type { Build, Commit, Detail, TimelineRecord } from '../lib/deploys'
import { ENVIRONMENTS } from '../lib/deploys-contract'

import type { Deployments, EnvName } from '../lib/deploys-contract'

const PROJECT = 'Products'
const API = `${PROJECT}/_apis`
const DEPLOY_DEFINITION = 760
const IMAGES_DEFINITION = 772
const LISTED_RUNS = 200
const RUNS_PER_ENVIRONMENT = 30
const MAX_LOG_BYTES = 1_000_000
const MAX_CACHED = 200

// A retry keeps the build id, so the finish time is part of the key.
const caches = new WeakMap<AdoClient, Map<string, Detail>>()

const listBuilds = (client: AdoClient, definitions: number, top: number) =>
  client
    .get<{ value: Build[] }>(`${API}/build/builds`, { definitions, $top: top, queryOrder: 'queueTimeDescending' })
    .then((r) => r.value)

async function readTimeline(client: AdoClient, id: number): Promise<readonly TimelineRecord[]> {
  const timeline = await client.get<{ records: TimelineRecord[] | null }>(`${API}/build/builds/${id}/timeline`)
  return timeline.records ?? []
}

async function readLines(client: AdoClient, buildId: number, logId: number): Promise<string[]> {
  const { bytes, contentType } = await client.getBytes(
    `${API}/build/builds/${buildId}/logs/${logId}`,
    {},
    { maxBytes: MAX_LOG_BYTES },
  )
  if (bytes === null) throw new Error('The log is too large to read.')
  return decodeLog(bytes, contentType)
}

async function readDetail(client: AdoClient, build: Build): Promise<Detail> {
  if (refusalOf(build) !== null) return { records: [], logs: [] }
  let cache = caches.get(client)
  if (!cache) caches.set(client, (cache = new Map()))
  const key = `${build.id}:${build.finishTime}`
  const done = build.status === 'completed'
  const kept = done ? cache.get(key) : undefined
  if (kept) return kept

  const records = await readTimeline(client, build.id).catch(() => null)
  const logs =
    records === null
      ? null
      : await Promise.all(logIds(records).map((id) => readLines(client, build.id, id))).then(
          (all) => all.flat(),
          () => null,
        )
  const detail = { records, logs }

  if (done && logs !== null) {
    cache.set(key, detail)
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!)
  }
  return detail
}

export async function loadDeployments(client: AdoClient): Promise<Deployments> {
  const warnings: string[] = []
  const optional = <T>(what: string, read: Promise<T>): Promise<T | null> =>
    read.catch((error: unknown) => {
      warnings.push(`Could not read ${what}. ${error instanceof Error ? error.message : String(error)}`)
      return null
    })

  const [listed, images, commits, environments] = await Promise.all([
    listBuilds(client, DEPLOY_DEFINITION, LISTED_RUNS),
    optional('the image builds', listBuilds(client, IMAGES_DEFINITION, 40)),
    optional(
      'the commits of main',
      client
        .get<{ value: { commitId: string; comment: string }[] }>(`${API}/git/repositories/formation/commits`, {
          'searchCriteria.itemVersion.version': 'main',
          'searchCriteria.$top': 100,
        })
        .then((r) => r.value.map((c): Commit => ({ sha: c.commitId, subject: c.comment.split('\n')[0]! }))),
    ),
    optional(
      'the Azure DevOps environments',
      client
        .get<{ value: { name: string }[] }>(`${API}/distributedtask/environments`, {
          $top: 1000,
          'api-version': '7.1-preview.1',
        })
        .then((r) => r.value.map((e) => e.name)),
    ),
  ])

  const deploys = ENVIRONMENTS.flatMap((env) => listed.filter((b) => envOf(b) === env).slice(0, RUNS_PER_ENVIRONMENT))
  const subjects = new Map(commits?.map((c) => [c.sha, c.subject]))
  const runs = await client.fanOut(deploys, async (build) =>
    toRun(
      build,
      await readDetail(client, build),
      subjects.get(build.sourceVersion) ?? null,
      client.org,
      canRetry(build, listed),
    ),
  )
  const unread = runs.filter((r) => r.steps === null || r.logUnread).length
  if (unread > 0) warnings.push(`Could not read the details of ${unread} deploy ${unread === 1 ? 'run' : 'runs'}.`)
  const facts = { org: client.org, runs, commits, images, environments }

  return { environments: environmentsOf(facts), runs, busy: isBusy(facts), warnings }
}

async function deployBuild(client: AdoClient, buildId: number): Promise<Build> {
  const build = await client.get<Build & { definition?: { id: number } }>(`${API}/build/builds/${buildId}`)
  if (build.definition?.id !== DEPLOY_DEFINITION) throw new Error(`Build ${buildId} is not a formation-deploy run.`)
  return build
}

export async function cancelRun(client: AdoClient, buildId: number): Promise<void> {
  const build = await deployBuild(client, buildId)
  if (build.status === 'completed') throw new Error('That run already finished.')
  await client.write('PATCH', `${API}/build/builds/${buildId}`, { status: 'cancelling' })
}

export async function retryRun(client: AdoClient, buildId: number): Promise<void> {
  const build = await deployBuild(client, buildId)
  if (build.status !== 'completed' || build.result !== 'failed') throw new Error('Only a failed run can be retried.')
  if (!canRetry(build, await listBuilds(client, DEPLOY_DEFINITION, LISTED_RUNS))) {
    throw new Error('Only the newest run of an environment can be retried, and only when it started.')
  }

  const stage = (await readTimeline(client, buildId)).find((r) => r.type === 'Stage' && r.result === 'failed')
  if (stage?.identifier) {
    await retryStage(client, { projectId: PROJECT, buildId, stageRefName: stage.identifier, forceRetryAllJobs: false })
  } else {
    await retryBuild(client, { projectId: PROJECT, buildId })
  }
}

export async function runDeploy(client: AdoClient, env: EnvName): Promise<void> {
  await client.write('POST', `${API}/pipelines/${DEPLOY_DEFINITION}/runs`, {
    resources: { repositories: { self: { refName: 'refs/heads/main' } } },
    templateParameters: { environment: env },
  })
}
