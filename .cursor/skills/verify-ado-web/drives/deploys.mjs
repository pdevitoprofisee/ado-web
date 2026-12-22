import { existsSync, readFileSync } from 'node:fs'

export default async ({ page, url, run, shot, note, expect }) => {
  await page.goto(url)
  const entry = page.getByRole('link', { name: 'deploys', exact: true })
  await entry.waitFor({ timeout: 60_000 })
  await shot('inbox-header')
  await entry.click()
  const prod = page.getByRole('region', { name: 'Prod' })
  const list = page.getByRole('region', { name: 'Deploys', exact: true })
  await prod.waitFor({ timeout: 90_000 })
  await list.locator('[data-run-id]').first().waitFor()
  note(`Prod tile:\n${await prod.innerText()}`)

  const environments = list.getByRole('group', { name: 'Environment' }).getByRole('button')
  expect((await environments.allInnerTexts()).join() === 'Prod,Dev', 'the environment filter is Prod and Dev only')
  expect((await environments.first().getAttribute('aria-pressed')) === 'true', 'Prod is the default')
  expect(!page.url().includes('?'), 'the defaults are not in the URL')
  expect((await page.getByRole('button', { name: /^(approve|reject)\b/i }).count()) === 0, 'no approval control')

  const dark = () => page.evaluate(() => document.documentElement.classList.contains('dark'))
  for (const [width, height] of [[1440, 900], [800, 900]]) {
    await page.setViewportSize({ width, height })
    for (const theme of ['light', 'dark']) {
      if ((await dark()) !== (theme === 'dark')) await page.getByRole('heading', { name: 'Deploys', level: 1 }).press('t')
      // The theme fades in. The dev tools keep one animation running for ever.
      await page.waitForFunction(() =>
        document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
      )
      await shot(`${theme}-${width}`)
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  if (await dark()) await page.locator('body').press('t')

  const confirmations = async (scope, name, label) => {
    const button = scope.getByRole('button', { name, exact: true }).first()
    if ((await button.count()) === 0) return note(`SKIPPED ${label}: no "${name}" button in the live data`)
    await button.click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    note(`${label}:\n${await dialog.innerText()}`)
    await shot(`confirm-${label}`)
    await dialog.getByRole('button', { name: 'Go back' }).click()
    await dialog.waitFor({ state: 'detached' })
    expect(true, `${label} opened and closed without a write`)
  }
  await confirmations(prod, 'Run deploy', 'run-deploy')
  await confirmations(prod, 'Cancel run', 'cancel-run')
  await confirmations(prod, 'Cancel it', 'cancel-blocked')

  const status = list.getByRole('group', { name: 'Status' })
  await status.getByRole('button', { name: /^Failed/ }).click()
  await page.waitForURL(/status=failed/)
  if ((await list.locator('[data-run-id] > button').count()) > 0) {
    await list.locator('[data-run-id] > button').first().click()
    await shot('failed-row-open')
    note(`failed row:\n${await list.locator('[data-run-id]').first().innerText()}`)
    await confirmations(list, 'Retry failed stage', 'retry')
  } else note('SKIPPED failed row: no failed run in the live data')

  await status.getByRole('button', { name: /^Active/ }).click()
  await page.waitForURL(/status=active/)
  if ((await list.locator('[data-run-id] > button').count()) > 0) {
    await list.locator('[data-run-id] > button').last().click()
    await shot('active-row-open')
  }

  await status.getByRole('button', { name: /^All/ }).click()
  await environments.nth(1).click()
  await page.waitForURL(/env=Dev/)
  await shot('dev-filter')
  await page.reload()
  await list.waitFor({ timeout: 60_000 })
  expect((await environments.nth(1).getAttribute('aria-pressed')) === 'true', 'the Dev filter survives a reload')
  await environments.first().click()
  await page.waitForURL(`${url}/deploys`)
  expect(true, 'back on Prod the URL is bare again')

  const writes = existsSync(run.writeLedger) ? readFileSync(run.writeLedger, 'utf8') : ''
  expect(!/"(POST|PATCH|PUT|DELETE)"/.test(writes), 'writes.jsonl holds no write')
}
