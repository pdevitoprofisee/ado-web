import type { AdoClient } from './ado-client'
import type { AttachmentRef } from '../lib/attachment'

/** A policy cap. The result travels to the browser as base64 inside JSON. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024

/** The image as a `data:` URL, which the page's CSP allows and an `<img>` can show. */
export async function loadAttachment(client: AdoClient, ref: AttachmentRef): Promise<string> {
  if (ref.org.toLowerCase() !== client.org.toLowerCase()) {
    throw new Error(`This image is in the ${ref.org} organization, not ${client.org}.`)
  }

  const { bytes, size, contentType } = await client.getBytes(
    `${ref.projectId}/_apis/git/repositories/${ref.repositoryId}/pullRequests/${ref.pullRequestId}/attachments/${encodeURIComponent(ref.fileName)}`,
    {},
    { maxBytes: MAX_ATTACHMENT_BYTES },
  )
  // ADO sends no `Content-Length` on large chunked bodies, so `maxBytes` alone
  // does not catch them. See `fetchSide` in `blob.ts`.
  if (bytes === null || bytes.length > MAX_ATTACHMENT_BYTES) {
    throw new Error(`This image is ${size ?? bytes?.length} bytes, over the 10 MiB limit.`)
  }

  const type = contentType?.split(';')[0].trim().toLowerCase() ?? ''
  if (!type.startsWith('image/')) {
    throw new Error('Azure DevOps did not answer with an image.')
  }

  return `data:${type};base64,${Buffer.from(bytes).toString('base64')}`
}
