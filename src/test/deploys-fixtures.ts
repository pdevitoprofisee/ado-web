import type { Build, TimelineRecord } from '@/lib/deploys'

export const build = (id: number, over: Partial<Build> = {}): Build => ({
  id,
  buildNumber: `2026.12.21.${id}`,
  status: 'completed',
  result: 'succeeded',
  reason: 'resourceTrigger',
  sourceVersion: `sha${id}`,
  queueTime: `2026-12-21T1${id % 10}:00:00Z`,
  finishTime: `2026-12-21T1${id % 10}:30:00Z`,
  requestedFor: { displayName: 'Build Service' },
  templateParameters: { environment: 'Prod' },
  triggerInfo: { version: `tag${id}` },
  ...over,
})

export const task = (name: string, logId: number, over: Partial<TimelineRecord> = {}): TimelineRecord => ({
  type: 'Task',
  name,
  state: 'completed',
  result: 'succeeded',
  startTime: `2026-12-21T10:0${logId}:00Z`,
  finishTime: `2026-12-21T10:0${logId}:30Z`,
  log: { id: logId },
  ...over,
})

export const RECORDS: readonly TimelineRecord[] = [
  task('Checkout formation@main to s', 1),
  task('Plan infra/azure', 2),
  task('Apply infra/azure', 3),
]

export const deployedLog = (tag: string) => [
  'Plan: 3 to add, 0 to change, 3 to destroy.',
  'Apply complete! Resources: 3 added, 0 changed, 3 destroyed.',
  `image_tag = "${tag}"`,
]

export const UNCHANGED_LOG = [
  'The newer commit 1234abcd on main starts its own image run and deploy, so this run of 9876fedc changes nothing.',
]

export const KEY_VAULT_LOG = [
  'azurerm_virtual_machine_extension.keyvault[0]: Still creating... [14m20s elapsed]',
  '\u001b[31m╷\u001b[0m\u001b[0m',
  '\u001b[31m│\u001b[0m \u001b[0m\u001b[1m\u001b[31mError: \u001b[0m\u001b[0m\u001b[1mcreating Extension (Subscription: "00000000-0000-0000-0000-000000000000"',
  '\u001b[31m│\u001b[0m \u001b[0mResource Group Name: "rg-example"',
  '\u001b[31m│\u001b[0m \u001b[0mVirtual Machine Name: "vm-example"',
  '\u001b[31m│\u001b[0m \u001b[0mExtension Name: "KeyVaultForLinux"): polling after CreateOrUpdate: polling failed: the Azure API returned the following error:',
  '\u001b[31m│\u001b[0m \u001b[0m',
  '\u001b[31m│\u001b[0m \u001b[0mStatus: "VMExtensionProvisioningError"',
  '\u001b[31m│\u001b[0m \u001b[0mCode: ""',
  `\u001b[31m│\u001b[0m \u001b[0mMessage: "VM has reported a failure when processing extension 'KeyVaultForLinux' (publisher 'Microsoft.Azure.KeyVault' and type 'KeyVaultForLinux'). Error message: 'Failed to download one or more certificates and retries exhausted. The last error was: Refreshing 'https://kv.vault.azure.net/secrets/cert' failed with exception: InitFromPEM: Mismatched X509 and private key.: error:05800074:x509 certificate routines::key values mismatch'. More information on troubleshooting is available at https://aka.ms/vmextensionlinuxtroubleshoot"`,
  '\u001b[31m│\u001b[0m \u001b[0mActivity Id: ""',
  '\u001b[31m╵\u001b[0m\u001b[0m',
  '##[error]Script failed with exit code: 1',
]
