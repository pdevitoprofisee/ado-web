import { describe, expect, it } from 'vitest'

import { loadAttachment } from './attachment'

import type { AdoBytes, AdoClient } from './ado-client'
import type { AttachmentRef } from '../lib/attachment'

const REF: AttachmentRef = {
  org: 'profisee',
  projectId: 'ad098ab8-fc30-4fe4-982d-460e6c9eb694',
  repositoryId: '4fc5f823-a461-470b-a0fe-5df66975d6b8',
  pullRequestId: 29526,
  fileName: 'my chat.png',
}

function fakeClient(answer: AdoBytes) {
  const paths: string[] = []
  const client: AdoClient = {
    org: 'Profisee',
    get: () => Promise.reject(new Error('bytes only')),
    write: () => Promise.reject(new Error('read-only')),
    getBytes: (path) => {
      paths.push(path)
      return Promise.resolve(answer)
    },
    fanOut: (items, task) => Promise.all(items.map(task)),
    rateLimit: () => {
      throw new Error('unused')
    },
  }

  return { client, paths }
}

describe('loadAttachment', () => {
  it('turns the attachment into a data URL the page can show', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    const { client, paths } = fakeClient({
      bytes: png,
      size: 4,
      contentType: 'image/png; api-version=7.1',
    })

    expect(await loadAttachment(client, REF)).toBe('data:image/png;base64,iVBORw==')
    expect(paths).toEqual([
      `${REF.projectId}/_apis/git/repositories/${REF.repositoryId}/pullRequests/29526/attachments/my%20chat.png`,
    ])
  })

  it('refuses anything that is not an image, or not in this organization', async () => {
    const html = fakeClient({ bytes: new Uint8Array([60]), size: 1, contentType: 'text/html' })
    await expect(loadAttachment(html.client, REF)).rejects.toThrow('did not answer with an image')

    const other = fakeClient({ bytes: new Uint8Array(), size: 0, contentType: 'image/png' })
    await expect(loadAttachment(other.client, { ...REF, org: 'contoso' })).rejects.toThrow(
      'contoso',
    )
    expect(other.paths).toEqual([])
  })
})
