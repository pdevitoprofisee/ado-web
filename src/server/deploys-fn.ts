import { createServerFn } from '@tanstack/react-start'

import { NotConnectedError, adoClient } from './ado'
import { cancelRun, loadDeployments, retryRun, runDeploy } from './deploys'
import { parseDeployAction } from '../lib/deploys'

import type { Deployments } from '../lib/deploys-contract'

export interface DeploysResult {
  readonly deployments: Deployments | null
  readonly error: string | null
  readonly connected: boolean
}

export interface DeployActionResult {
  readonly ok: boolean
  readonly error: string | null
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export const deploysQuery = createServerFn({ method: 'GET' }).handler(async (): Promise<DeploysResult> => {
  try {
    return { deployments: await loadDeployments(adoClient()), error: null, connected: true }
  } catch (error) {
    return { deployments: null, error: message(error), connected: !(error instanceof NotConnectedError) }
  }
})

export const deployAction = createServerFn({ method: 'POST' })
  .validator(parseDeployAction)
  .handler(async ({ data }): Promise<DeployActionResult> => {
    try {
      const client = adoClient()
      if (data.kind === 'run') await runDeploy(client, data.env)
      else await (data.kind === 'cancel' ? cancelRun : retryRun)(client, data.buildId)
      return { ok: true, error: null }
    } catch (error) {
      return { ok: false, error: message(error) }
    }
  })
