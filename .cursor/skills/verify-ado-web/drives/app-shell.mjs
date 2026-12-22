import { existsSync, readFileSync } from 'node:fs'

export default async ({ page, url, run, shot, note, expect }) => {
  const problems = []
  page.on('console', (m) => (m.type() === 'error' || /hydrat/i.test(m.text())) && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(e.message))

  const main = page.getByRole('navigation', { name: 'Main' })
  const panel = page.getByRole('region', { name: 'Prod deploys' })
  const trigger = page.getByRole('button', { name: 'Toggle the sidebar' })
  const loaded = async () => {
    await page.getByRole('navigation', { name: 'Breadcrumb' }).waitFor({ timeout: 90_000 })
    await page.waitForFunction(() => !/Loading|Reading/.test(document.body.innerText), null, { timeout: 120_000 })
  }
  const sizes = [[1440, 900], [800, 900], [390, 844]]
  const everySize = async (name) => {
    const open = (await trigger.getAttribute('aria-expanded')) === 'true'
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      // A window that is not wide keeps its own choice.
      if (width === 800 && ((await trigger.getAttribute('aria-expanded')) === 'true') !== open) await trigger.click()
      // The sidebar animates its width.
      await page.waitForTimeout(350)
      await shot(`${name}-${width}`)
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      note(`${name} at ${width}: page is ${over}px wider than the window`)
    }
    await page.setViewportSize({ width: 1440, height: 900 })
  }

  await page.goto(url)
  await loaded()
  await panel.waitFor()
  await main.getByRole('link', { name: /Prod/ }).waitFor()
  expect(true, 'the sidebar and the panel show the state of Prod')
  note(`panel:\n${await panel.innerText()}`)
  await everySize('inbox-open')

  await panel.getByRole('button', { name: 'Collapse the Prod panel' }).click()
  await trigger.click()
  await everySize('inbox-collapsed')
  await page.reload()
  await loaded()
  await panel.waitFor()
  expect((await trigger.getAttribute('aria-expanded')) === 'false', 'the sidebar stays collapsed after a reload')
  expect((await panel.getByRole('button', { name: 'Expand the Prod panel' }).count()) === 1, 'the panel stays collapsed after a reload')

  await page.mouse.move(700, 400)
  await main.getByRole('link', { name: 'History' }).hover()
  await page.getByRole('tooltip').waitFor()
  await shot('tooltip')
  await page.keyboard.press('Control+b')
  expect((await trigger.getAttribute('aria-expanded')) === 'true', 'Ctrl+B expands the sidebar')
  await page.getByRole('button', { name: 'Sidebar edge' }).click()
  expect((await trigger.getAttribute('aria-expanded')) === 'false', 'the edge collapses it')
  await trigger.click()
  await panel.getByRole('button', { name: 'Expand the Prod panel' }).click()

  await main.getByRole('link', { name: 'History' }).focus()
  await page.keyboard.press('Enter')
  await page.waitForURL('**/history')
  await main.getByRole('link', { name: /^Inbox/ }).focus()
  await page.keyboard.press('Enter')
  await panel.waitFor()
  expect(new URL(page.url()).pathname === '/', 'Enter follows the sidebar links')

  await page.keyboard.press('b')
  const bell = page.getByRole('dialog', { name: 'Notifications' })
  await bell.waitFor()
  await page.keyboard.press('Escape')
  await bell.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: /^Notifications/ }).click()
  await bell.waitFor()
  await shot('notifications')
  await page.getByRole('button', { name: 'Close notifications' }).click()
  await bell.waitFor({ state: 'detached' })
  expect(new URL(page.url()).pathname === '/', 'b, Escape and the sidebar item open and close the panel')

  await page.getByRole('button', { name: /^Account menu/ }).click()
  await page.getByRole('menu').waitFor()
  await shot('account-menu')
  await page.getByRole('menuitem', { name: /Keyboard shortcuts/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await sheet.waitFor()
  await shot('shortcuts')
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'detached' })
  expect(true, 'the account menu opens the shortcut sheet')

  await page.evaluate(() => window.scrollTo(0, 0))
  const first = page.locator('[data-pr-id] a').first()
  const pullRequest = (await first.count()) > 0 ? await first.getAttribute('href') : null

  const pages = [
    ['Deploys', 'deploys'],
    ['History', 'history'],
  ]
  for (const [name, slug] of pages) {
    await main.getByRole('link', { name, exact: true }).click()
    await page.waitForURL(`${url}/${slug}`)
    await loaded()
    expect((await main.getByRole('link', { name, exact: true }).getAttribute('aria-current')) === 'page', `${name} is current`)
    await everySize(`${slug}-open`)
    await trigger.click()
    await everySize(`${slug}-collapsed`)
    await trigger.click()
  }

  if (pullRequest) {
    await page.goto(url + pullRequest)
    await loaded()
    await page.getByRole('tab', { name: /^Combined/ }).click()
    const files = page.getByRole('list', { name: 'Changed files' })
    await files.waitFor({ timeout: 90_000 })
    await page.getByRole('button', { name: 'Toggle the sidebar' }).waitFor()
    await everySize('pr-open')
    await files.scrollIntoViewIfNeeded()
    await page.mouse.move(900, 500)
    await page.mouse.wheel(0, 900)
    await page.waitForTimeout(1000)
    await everySize('pr-diff-open')
    await trigger.click()
    await everySize('pr-diff-collapsed')
    expect(await files.isVisible(), 'the diff stays open through each size')
    await trigger.click()
  } else note('SKIPPED pull request: the inbox has no row')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url)
  await loaded()
  await trigger.click()
  const drawer = page.getByRole('dialog', { name: 'Navigation' })
  await drawer.waitFor()
  await shot('sheet-390')
  await drawer.getByRole('link', { name: 'History' }).click()
  await drawer.waitFor({ state: 'detached' })
  expect(page.url() === `${url}/history`, 'the sheet closes after a navigation')
  await trigger.click()
  await drawer.getByRole('button', { name: /^Notifications/ }).click()
  await bell.waitFor()
  await shot('sheet-to-notifications-390')
  await page.keyboard.press('Escape')
  await bell.waitFor({ state: 'detached' })
  await trigger.click()
  await drawer.waitFor()
  await page.keyboard.press('Escape')
  await drawer.waitFor({ state: 'detached' })
  expect(page.url() === `${url}/history`, 'Escape closes the sheet and does not go back')

  for (const problem of problems) note(`console: ${problem}`)
  expect(!problems.some((p) => /hydrat/i.test(p)), 'no hydration warning')

  const writes = existsSync(run.writeLedger) ? readFileSync(run.writeLedger, 'utf8') : ''
  expect(!/"(POST|PATCH|PUT|DELETE)"/.test(writes), 'writes.jsonl holds no write')
}
