// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { AdoError } from './ado-client'
import { cancelRun, loadDeployments, retryRun, runDeploy } from './deploys'
import { RECORDS, build, deployedLog } from '@/test/deploys-fixtures'

import type { AdoClient, QueryValue } from './ado-client'

interface Write {
  readonly method: string
  readonly path: string
  readonly body: unknown
}

interface Fixture {
  readonly deploys?: unknown[]
  readonly one?: Record<string, unknown>
  readonly records?: unknown[]
  readonly broken?: readonly string[]
}

function fakeClient({ deploys = [build(4)], one, records = [...RECORDS], broken = [] }: Fixture = {}) {
  const reads: string[] = []
  const writes: Write[] = []
  const fail = (path: string) => {
    if (broken.some((b) => path.includes(b))) throw new AdoError(403, 'Azure DevOps answered 403.')
  }

  const client: AdoClient = {
    org: 'Contoso',
    async get<T>(path: string, params: Record<string, QueryValue> = {}): Promise<T> {
      reads.push(path)
      fail(path)
      if (path.endsWith('/timeline')) return { records } as T
      if (path.endsWith('/build/builds')) return { value: params.definitions === 760 ? deploys : [] } as T
      if (/\/build\/builds\/\d+$/.test(path)) return one as T
      if (path.endsWith('/commits')) return { value: [{ commitId: 'sha4', comment: 'Ship it\n\nbody' }] } as T
      if (path.endsWith('/environments')) return { value: [{ name: 'formation-infra-prod' }] } as T
      throw new Error(`unexpected read of ${path}`)
    },
    async getBytes(path: string) {
      reads.push(path)
      fail(path)
      const value = deployedLog('tag4').map((l) => `2026-12-21T10:00:00.1234567Z ${l}`)

      return { bytes: new TextEncoder().encode(JSON.stringify({ value })), size: null, contentType: 'application/json' }
    },
    async write<T>(method: string, path: string, body?: unknown): Promise<T | null> {
      writes.push({ method, path, body })
      return null
    },
    fanOut: async (items, task) => Promise.all(items.map((item) => task(item))),
    rateLimit: () => {
      throw new Error('unused')
    },
  }

  return { client, reads, writes }
}

const prodAndDev = async (fixture: Fixture) => {
  const result = await loadDeployments(fakeClient(fixture).client)

  return { ...result, prod: result.environments[0]!, dev: result.environments[1]! }
}

describe('loadDeployments', () => {
  it('builds the live build from the timestamped logs', async () => {
    const { prod, dev, runs, warnings } = await prodAndDev({})

    expect(prod).toMatchObject({ setup: 'ready', live: { tag: 'tag4', subject: 'Ship it' } })
    expect(dev.setup).toBe('missing')
    expect(runs[0]?.url).toContain('/Contoso/Products/_build/results?buildId=4')
    expect(warnings).toEqual([])
  })

  it('keeps the page and states the unknown when the environments do not read', async () => {
    const { prod, dev, warnings } = await prodAndDev({ broken: ['/environments'] })

    expect([prod.setup, dev.setup]).toEqual(['unknown', 'unknown'])
    expect(warnings[0]).toContain('environments')
  })

  it('does not treat a run as live when its log does not read', async () => {
    const { prod, runs, warnings } = await prodAndDev({ broken: ['/logs/3'] })

    expect(prod.live).toBeNull()
    expect(prod.liveUncertain).toBe(true)
    expect(warnings).toEqual(['Could not read the details of 1 deploy run.'])
    expect(runs[0]).toMatchObject({ state: { kind: 'unverified' }, logUnread: true })
  })

  it('keeps the other facts when a timeline or the commits do not read', async () => {
    const { runs, warnings } = await prodAndDev({ broken: ['/timeline', '/commits'] })

    expect(runs[0]).toMatchObject({ steps: null, subject: null })
    expect(warnings).toEqual([expect.stringContaining('the commits of main'), 'Could not read the details of 1 deploy run.'])
  })

  it('does not read the timeline of a run that Azure DevOps refused to start', async () => {
    const refused = build(5, { result: 'failed', validationResults: [{ result: 'error', message: 'No file.' }] })
    const { client, reads } = fakeClient({ deploys: [refused] })

    expect((await loadDeployments(client)).warnings).toEqual([])
    expect(reads.some((r) => r.endsWith('/timeline'))).toBe(false)
  })

  it('keeps an old Dev deploy when many Prod runs are newer', async () => {
    const dev = build(1, { templateParameters: { environment: 'Dev' } })
    const prod = Array.from({ length: 40 }, (_, i) => build(100 - i))
    const result = await prodAndDev({ deploys: [...prod, dev] })

    expect(result.dev.live?.runId).toBe(1)
    expect(result.runs).toHaveLength(31)
  })

  it('fails when the deploy runs do not read', async () => {
    await expect(loadDeployments(fakeClient({ broken: ['/build/builds'] }).client)).rejects.toThrow('403')
  })

  it('reads a completed run once, and again after a retry finishes it anew', async () => {
    const deploys = [build(4)]
    const { client, reads } = fakeClient({ deploys })
    const timelines = () => reads.filter((r) => r.endsWith('/timeline')).length

    await loadDeployments(client)
    await loadDeployments(client)
    expect(timelines()).toBe(1)

    deploys[0] = build(4, { finishTime: '2026-12-22T00:00:00Z' })
    await loadDeployments(client)
    expect(timelines()).toBe(2)
  })

  it('does not remember a log that failed to read', async () => {
    const broken = ['/logs/3']
    const { client } = fakeClient({ broken })

    await loadDeployments(client)
    broken.length = 0
    expect((await loadDeployments(client)).runs[0]?.state.kind).toBe('deployed')
  })
})

const deployRun = (over: Record<string, unknown> = {}) => ({ ...build(4), definition: { id: 760 }, ...over })
const running = { status: 'inProgress', result: undefined }

describe('the writes', () => {
  it('cancels a run of formation-deploy', async () => {
    const { client, writes } = fakeClient({ one: deployRun(running) })

    await cancelRun(client, 4)

    expect(writes).toEqual([{ method: 'PATCH', path: 'Products/_apis/build/builds/4', body: { status: 'cancelling' } }])
  })

  it('retries the failed stage', async () => {
    const { client, writes } = fakeClient({
      one: deployRun({ result: 'failed' }),
      records: [
        { type: 'Stage', name: 'Before', identifier: 'Before', state: 'completed', result: 'succeeded' },
        { type: 'Stage', name: 'Deploy', identifier: 'Deploy', state: 'completed', result: 'failed' },
      ],
    })

    await retryRun(client, 4)

    expect(writes[0]).toMatchObject({ path: 'Products/_apis/build/builds/4/stages/Deploy', body: { state: 'retry' } })
  })

  it('will not retry a run that a newer run followed', async () => {
    const { client, writes } = fakeClient({ deploys: [build(5), build(4)], one: deployRun({ result: 'failed' }) })

    await expect(retryRun(client, 4)).rejects.toThrow('Only the newest run')
    expect(writes).toEqual([])
  })

  it.each([
    ['cancel a build of another definition', cancelRun, deployRun({ ...running, definition: { id: 772 } })],
    ['retry a build of another definition', retryRun, deployRun({ result: 'failed', definition: { id: 1 } })],
    ['cancel a finished run', cancelRun, deployRun()],
    ['retry a run that did not fail', retryRun, deployRun()],
  ])('will not %s', async (_, action, one) => {
    const { client, writes } = fakeClient({ one })

    await expect(action(client, 4)).rejects.toThrow()
    expect(writes).toEqual([])
  })

  it('runs main with the environment as the template parameter', async () => {
    const { client, writes } = fakeClient()

    await runDeploy(client, 'Dev')

    expect(writes).toEqual([
      {
        method: 'POST',
        path: 'Products/_apis/pipelines/760/runs',
        body: { resources: { repositories: { self: { refName: 'refs/heads/main' } } }, templateParameters: { environment: 'Dev' } },
      },
    ])
  })
})
