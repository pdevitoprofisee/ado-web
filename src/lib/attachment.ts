// An image pasted into a pull request in Azure DevOps is stored as a PR
// attachment, and its URL answers 302 to the sign-in page without a credential.
// The browser has none for ADO here, so these are fetched by the server instead.
//
// Both forms are live in `Profisee` descriptions: `dev.azure.com/{org}/…` and
// `{org}.visualstudio.com/…`, each with a project GUID and a repository GUID.

/** One pull request attachment, as its URL names it. */
export interface AttachmentRef {
  readonly org: string
  readonly projectId: string
  readonly repositoryId: string
  readonly pullRequestId: number
  readonly fileName: string
}

const GUID = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'
const ATTACHMENT_PATH = new RegExp(
  `^/(${GUID})/_apis/git/repositories/(${GUID})/pullRequests/(\\d+)/attachments/([^/]+)$`,
  'i',
)
const LEGACY_HOST = '.visualstudio.com'

function splitOrg(url: URL): { org: string; path: string } | null {
  const host = url.hostname.toLowerCase()

  if (host === 'dev.azure.com') {
    const slash = url.pathname.indexOf('/', 1)
    if (slash < 0) return null

    return { org: url.pathname.slice(1, slash), path: url.pathname.slice(slash) }
  }

  if (host.endsWith(LEGACY_HOST)) {
    return { org: host.slice(0, -LEGACY_HOST.length), path: url.pathname }
  }

  return null
}

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

/** The attachment `src` points at, or `null` when it is any other image. */
export function attachmentRef(src: string): AttachmentRef | null {
  if (!URL.canParse(src)) return null

  const url = new URL(src)
  if (url.protocol !== 'https:') return null

  const split = splitOrg(url)
  if (split === null || !/^[\w-]+$/.test(split.org)) return null

  const match = ATTACHMENT_PATH.exec(split.path)
  if (match === null) return null

  const fileName = decode(match[4])
  if (fileName === null || fileName === '.' || fileName === '..') return null

  return {
    org: split.org,
    projectId: match[1],
    repositoryId: match[2],
    pullRequestId: Number(match[3]),
    fileName,
  }
}
