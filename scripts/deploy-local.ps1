# Builds ado-web and installs it as an always-on app that starts when you sign in.
# Run it again to deploy new changes. Dev keeps port 7331 and its own database.
$ErrorActionPreference = 'Stop'

$port = 7330
$taskName = 'ado-web'
$root = Join-Path $env:LOCALAPPDATA 'ado-web-installed'
$app = Join-Path $root 'app'
$data = Join-Path $root 'data'
$launcher = Join-Path $root 'launch.mjs'
$repo = Split-Path $PSScriptRoot -Parent

# Build first, so a broken build leaves the running app alone.
Push-Location $repo
try {
  pnpm build
  if ($LASTEXITCODE) { throw 'The build failed. The installed app did not change.' }
} finally {
  Pop-Location
}

# Stopping the task can leave node running, and node holds a lock on the
# keyring addon, so stop whatever listens on the port too.
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $taskName
}
# Wait for the exit too: until node is gone, its lock keeps robocopy from
# deleting the old addon.
Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object {
    Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
    Wait-Process -Id $_.OwningProcess -Timeout 30 -ErrorAction SilentlyContinue
  }

robocopy (Join-Path $repo '.output') $app /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying the build failed (robocopy exit $LASTEXITCODE)." }

# The build leaves the keyring addon external, so the install needs its own
# copy of the package and its Windows binary.
# Mirrored, not Copy-Item: Copy-Item nests a folder inside one that is already
# there, and Node then cannot find the package.
$napi = Join-Path $app 'node_modules\@napi-rs'
Get-ChildItem (Join-Path $repo 'node_modules\.pnpm') -Directory -Filter '@napi-rs+keyring*' |
  ForEach-Object { Get-ChildItem (Join-Path $_.FullName 'node_modules\@napi-rs') -Directory } |
  ForEach-Object {
    robocopy $_.FullName (Join-Path $napi $_.Name) /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copying $($_.Name) failed (robocopy exit $LASTEXITCODE)." }
  }

# A Scheduled Task cannot set environment variables, so the launcher does. The
# headless console shows nothing, so the launcher also sends output to a log.
$dataJson = ConvertTo-Json $data
$logJson = ConvertTo-Json (Join-Path $root 'ado-web.log')
Set-Content -Path $launcher -Encoding utf8 -Value @"
import { appendFileSync, createWriteStream } from 'node:fs'

const log = createWriteStream($logJson, { flags: 'w' })
for (const stream of [process.stdout, process.stderr]) {
  stream.write = (chunk, ...rest) => log.write(chunk, ...rest)
}
// Node prints a fatal error straight to the console, past the redirect above,
// and the process is gone before the stream would flush.
process.on('uncaughtException', (error) => {
  appendFileSync($logJson, String(error?.stack ?? error) + '\n')
  process.exit(1)
})
// srvx swallows a listen error such as a busy port, and node then exits 0
// without a word. Without this line that failure leaves an empty log.
process.on('exit', (code) => appendFileSync($logJson, 'ado-web exited with code ' + code + '\n'))

process.env.HOST = '127.0.0.1'
process.env.PORT = '$port'
process.env.ADO_WEB_DATA_DIR = $dataJson
await import('./app/server/index.mjs')
"@

# Runs as you so the keyring can read your PAT. conhost --headless keeps the
# console window hidden.
$user = "$env:USERDOMAIN\$env:USERNAME"
$node = (Get-Command node).Source
$action = New-ScheduledTaskAction -Execute "$env:WINDIR\System32\conhost.exe" `
  -Argument "--headless `"$node`" `"$launcher`"" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
# RestartCount covers only a failed launch, not node exiting later, for example
# when Windows resets the session. This trigger starts the app again within 5
# minutes. While the app runs, the default IgnoreNew makes the trigger do nothing.
$watchdog = New-ScheduledTaskTrigger -Once -At (Get-Date) `
  -RepetitionInterval (New-TimeSpan -Minutes 5)
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
# Priority 4 is normal. The default, 7, also lowers I/O and memory priority, so
# Windows pages an idle app out and every request after that crawls.
$settings = New-ScheduledTaskSettingsSet -Priority 4 -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger, $watchdog `
  -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName

for ($i = 0; $i -lt 30; $i++) {
  try {
    Invoke-WebRequest "http://127.0.0.1:$port/" -UseBasicParsing -TimeoutSec 2 | Out-Null
    Write-Host "ado-web is running at http://adoweb.localhost:$port"
    exit 0
  } catch {
    # A start can still find the port held after the old node is gone, and
    # then exits at once (see the launcher). Start it again rather than leave
    # the app down until the watchdog.
    if ((Get-ScheduledTask -TaskName $taskName).State -eq 'Ready') {
      Start-ScheduledTask -TaskName $taskName
    }
    Start-Sleep -Seconds 1
  }
}
throw "ado-web did not answer on port $port. Read $(Join-Path $root 'ado-web.log')."
