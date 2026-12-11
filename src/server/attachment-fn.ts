import { createServerFn } from '@tanstack/react-start'

import { attachmentRef } from '../lib/attachment'
import { adoClient } from './ado'
import { loadAttachment } from './attachment'

import type { AttachmentRef } from '../lib/attachment'

export interface AttachmentResult {
  readonly dataUrl: string | null
  /** `null` when the image loaded. */
  readonly error: string | null
}

export function attachmentRequest(input: unknown): AttachmentRef {
  const url = (input as { url?: unknown } | null)?.url
  const ref = typeof url === 'string' ? attachmentRef(url) : null
  if (ref === null) throw new Error('url must be an Azure DevOps pull request attachment.')

  return ref
}

export const attachmentQuery = createServerFn({ method: 'GET' })
  .validator(attachmentRequest)
  .handler(async ({ data }): Promise<AttachmentResult> => {
    try {
      return { dataUrl: await loadAttachment(adoClient(), data), error: null }
    } catch (error) {
      return { dataUrl: null, error: error instanceof Error ? error.message : String(error) }
    }
  })
