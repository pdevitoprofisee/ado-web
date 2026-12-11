import { describe, expect, it } from 'vitest'

import { attachmentRef } from './attachment'

const PROJECT = 'ad098ab8-fc30-4fe4-982d-460e6c9eb694'
const REPO = '4fc5f823-a461-470b-a0fe-5df66975d6b8'
const PATH = `/${PROJECT}/_apis/git/repositories/${REPO}/pullRequests/29526/attachments`

describe('attachmentRef', () => {
  it('reads both host forms ADO writes into a description', () => {
    const expected = {
      projectId: PROJECT,
      repositoryId: REPO,
      pullRequestId: 29526,
      fileName: 'my chat.png',
    }

    expect(attachmentRef(`https://dev.azure.com/Profisee${PATH}/my%20chat.png`)).toEqual({
      org: 'Profisee',
      ...expected,
    })
    expect(attachmentRef(`https://profisee.visualstudio.com${PATH}/my%20chat.png`)).toEqual({
      org: 'profisee',
      ...expected,
    })
  })

  it('leaves every other image alone', () => {
    for (const src of [
      'https://img.shields.io/badge.svg',
      `http://dev.azure.com/Profisee${PATH}/a.png`,
      `https://dev.azure.com.evil.example/Profisee${PATH}/a.png`,
      `https://dev.azure.com/Profisee/Products/_apis/git/repositories/${REPO}/pullRequests/1/attachments/a.png`,
      `https://dev.azure.com/Profisee${PATH}/%2e%2e`,
      'not a url',
    ]) {
      expect(attachmentRef(src), src).toBeNull()
    }
  })
})
