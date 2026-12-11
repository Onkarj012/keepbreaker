import { chromium, type BrowserContext, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8787'
const out = 'test-results/e2e'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ headless: true })
const contexts: BrowserContext[] = []
const pageErrors: string[] = []
const makePhone = async (width = 390, height = 844): Promise<Page> => {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  contexts.push(context)
  const page = await context.newPage()
  page.on('pageerror', (error) => pageErrors.push(error.message))
  return page
}
const a = await makePhone(), b = await makePhone(), c = await makePhone(), d = await makePhone(360, 640)
const assert: (condition: unknown, message: string) => void = (condition, message) => { if (!condition) throw new Error(message) }
const snapshot = async (page: Page, name: string): Promise<void> => { await page.screenshot({ path: `${out}/${name}.png` }) }
const renderFrame = async (page: Page): Promise<number> => page.evaluate(() => (window as Window & { __keepbreakerRender?: { frames: number } }).__keepbreakerRender?.frames ?? 0)
const settleCanvas = async (page: Page): Promise<void> => {
  await page.waitForFunction(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('#board')
    const rect = canvas?.getBoundingClientRect()
    const ratio = window.devicePixelRatio || 1
    return Boolean(canvas && rect && canvas.width === Math.round(rect.width * ratio) && canvas.height === Math.round(rect.height * ratio))
  })
  const frame = await renderFrame(page)
  await page.waitForFunction((previous) => ((window as Window & { __keepbreakerRender?: { frames: number } }).__keepbreakerRender?.frames ?? 0) > previous, frame)
}
const assertRendered = async (page: Page, label: string, afterFrame = 0): Promise<void> => {
  await page.waitForFunction(() => {
    const rendered = (window as Window & { __keepbreakerRender?: { towers: number; units: number; frames: number; tileScaleX: number; tileScaleY: number } }).__keepbreakerRender
    return Boolean(rendered && rendered.frames > 0 && rendered.towers >= 4 && rendered.units > 0)
  }, null, { timeout: 10000 })
  await page.waitForFunction((frame) => ((window as Window & { __keepbreakerRender?: { frames: number } }).__keepbreakerRender?.frames ?? 0) > frame, afterFrame, { timeout: 10000 })
  const box = await page.locator('.arena').boundingBox()
  assert(box && box.width >= page.viewportSize()!.width * .85, `${label}: arena should use at least 85% of the viewport width`)
  const ratio = await page.evaluate(() => {
    const { tileScaleX, tileScaleY } = (window as Window & { __keepbreakerRender?: { tileScaleX: number; tileScaleY: number } }).__keepbreakerRender!
    return (18 * tileScaleX) / (32 * tileScaleY)
  })
  assert(Math.abs(ratio - 18 / 32) < 0.000001, `${label}: drawn board should keep an 18:32 ratio`)
}
const canvasTap = async (page: Page, x: number, y: number): Promise<void> => {
  await page.locator('#board').evaluate((canvas, point) => {
    const rect = canvas.getBoundingClientRect()
    canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: rect.left + rect.width * point.x, clientY: rect.top + rect.height * point.y }))
  }, { x, y })
}
const clickCard = async (page: Page, card: string): Promise<void> => {
  await page.evaluate((name) => document.querySelector<HTMLButtonElement>(`.card[data-card="${name}"]`)?.click(), card)
}

try {
  await a.goto(`${base}?fast=1`)
  await a.locator('#nickname').fill('Ash')
  await a.locator('#code').fill('ABC')
  await a.locator('#code').press('Enter')
  assert(await a.locator('#toast').innerText().then((text) => text.includes('four-character')), 'Invalid room code should show an inline error')
  await a.locator('#code').fill('')
  await a.locator('#nickname').press('Enter')
  await a.waitForURL(/\/r\/[A-Z0-9]{4}/)
  const code = new URL(a.url()).pathname.split('/').at(-1)!
  await a.locator('#connection').filter({ hasText: 'Ash' }).waitFor()
  await snapshot(a, 'lobby-390')
  await a.setViewportSize({ width: 360, height: 640 })
  await snapshot(a, 'lobby-360x640')
  await a.setViewportSize({ width: 390, height: 844 })
  await b.goto(`${base}?fast=1`)
  await b.locator('#nickname').fill('Briar')
  await b.locator('#code').fill(code)
  await b.locator('#code').press('Enter')
  await b.waitForURL(new RegExp(`/r/${code}`))
  await c.goto(`${base}/r/${code}?fast=1`)
  assert(await c.locator('h1').innerText().then((text) => text === `Joining room ${code}`), 'Invite link must show a focused room join screen')
  await snapshot(c, 'invite-join-390')
  await c.locator('#nickname').fill('Cinder')
  await c.locator('#join').click()
  await d.goto(`${base}/r/${code}?fast=1`)
  await d.locator('#nickname').fill('Dove')
  await d.locator('#join').click()
  await Promise.all([a.locator('#connection').waitFor(), b.locator('#connection').waitFor(), c.locator('#connection').waitFor(), d.locator('#connection').waitFor()])
  await a.waitForFunction(() => Boolean(document.querySelector('.countdown')) || document.querySelector('#lobby')?.textContent?.includes('You are playing'), null, { timeout: 10000 })
  if (await a.locator('.countdown').count()) {
    await snapshot(a, 'countdown-390')
    await snapshot(d, 'countdown-360x640')
  }
  await a.waitForFunction(() => document.querySelector('#lobby')?.textContent?.includes('You are playing') ?? false, null, { timeout: 15000 })
  await b.waitForFunction(() => document.querySelector('#lobby')?.textContent?.includes('You are playing') ?? false, null, { timeout: 10000 })
  await clickCard(b, 'Squire')
  await canvasTap(b, .21, .82)
  await a.waitForTimeout(1500)
  await snapshot(a, 'mid-match-player-390')
  await snapshot(b, 'mid-match-top-player-390')
  await snapshot(c, 'mid-match-spectator-390')
  await assertRendered(a, 'bottom player')
  await assertRendered(b, 'top player')
  await assertRendered(c, 'spectator')
  assert(await c.locator('#cards .card').first().isDisabled(), 'Spectator hand should be visibly disabled')
  const lobbyFrame390 = await renderFrame(c)
  await c.locator('#lobby').click()
  await c.locator('#lobby').waitFor({ state: 'visible' })
  await c.waitForFunction(() => document.querySelector('#lobby')?.classList.contains('expanded'))
  await settleCanvas(c)
  await assertRendered(c, 'expanded lobby at 390x844', lobbyFrame390)
  assert(await c.locator('#lobby ol li').count() === 4, 'Expanded lobby should show all four players')
  assert(await c.locator('#lobby').evaluate((node) => node.scrollHeight <= node.clientHeight), 'Expanded lobby should show every row without clipping')
  await snapshot(c, 'lobby-expanded-390')
  await c.locator('#lobby').click()
  const eventScreenshot = async (page: Page, kind: string, name: string): Promise<boolean> => page.waitForFunction((eventName) => {
    const rendered = (window as Window & { __keepbreakerRender?: { events: string[] } }).__keepbreakerRender
    return rendered?.events.includes(eventName) ?? false
  }, kind, { timeout: 90000 }).then(async () => { await snapshot(page, name); return true }).catch(() => false)
  const towerFallShot = eventScreenshot(a, 'towerFell', 'tower-fall-moment-390')
  const fireballShot = eventScreenshot(b, 'spell', 'fireball-moment-390')
  for (const page of [a, b, c]) await page.setViewportSize({ width: 360, height: 640 })
  await snapshot(a, 'mid-match-player-360x640')
  await snapshot(b, 'mid-match-top-player-360x640')
  await snapshot(c, 'mid-match-spectator-360x640')
  await snapshot(d, 'mid-match-spectator-fourth-360x640')
  const lobbyFrame360 = await renderFrame(c)
  await c.locator('#lobby').click()
  await c.waitForFunction(() => document.querySelector('#lobby')?.classList.contains('expanded'))
  await settleCanvas(c)
  await assertRendered(c, 'expanded lobby at 360x640', lobbyFrame360)
  assert(await c.locator('#lobby').evaluate((node) => node.scrollHeight <= node.clientHeight), 'Expanded lobby should show every row without clipping at 360x640')
  await snapshot(c, 'lobby-expanded-360x640')
  await c.locator('#lobby').click()
  for (const page of [a, b, c]) await page.setViewportSize({ width: 390, height: 844 })
  const backFrame = await renderFrame(a)
  await a.goBack()
  await a.waitForURL(new RegExp(`${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/?(?:\\?fast=1)?$`))
  await a.locator('#nickname').waitFor()
  await a.goForward()
  await a.waitForURL(new RegExp(`/r/${code}`))
  await a.waitForFunction(() => document.querySelector('#connection')?.textContent?.includes('Ash') ?? false)
  await assertRendered(a, 'Back then re-enter', backFrame)
  const reconnectFrame = await renderFrame(a)
  await a.evaluate(() => (window as Window & { __keepbreakerDisconnect?: () => void }).__keepbreakerDisconnect?.())
  await a.waitForFunction(() => document.querySelector('#connection')?.textContent?.includes('Reconnecting') ?? false)
  await a.waitForFunction(() => document.querySelector('#connection')?.textContent?.includes('Ash') ?? false, null, { timeout: 10000 })
  await assertRendered(a, 'reconnected player', reconnectFrame)
  await snapshot(a, 'reconnected-player-390')
  const mobInHand = await b.locator('.card[data-card="Goblin Mob"]').count()
  if (mobInHand) {
    const cardBox = await b.locator('.card[data-card="Goblin Mob"]').boundingBox()
    const arenaBox = await b.locator('#board').boundingBox()
    if (cardBox && arenaBox) {
      await b.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2)
      await b.mouse.down()
      await b.mouse.move(arenaBox.x + arenaBox.width * .19, arenaBox.y + arenaBox.height * .82, { steps: 6 })
      await snapshot(b, 'drag-deploy-ghost-390')
      await b.mouse.up()
      await snapshot(b, 'drag-deploy-390')
    }
  }
  await snapshot(d, 'mid-match-spectator-360x640')
  let resultSeen = false
  const deadline = Date.now() + 100_000
  while (Date.now() < deadline) {
    const resultText = await a.locator('#overlay').innerText()
    if (resultText.includes('VICTORY') || resultText.includes('DEFEAT') || resultText.includes('DRAW')) { resultSeen = true; break }
    const energy = Number((await b.locator('#energylabel').innerText()).split('/')[0])
    const ready = await b.locator('.card').evaluateAll((buttons) => buttons.map((button) => ({ card: (button as HTMLButtonElement).dataset.card ?? '', cost: Number(button.querySelector('.cost')?.textContent) })))
    const affordable = ready.find((item) => energy >= item.cost)
    if (affordable) {
      await clickCard(b, affordable.card)
      const spell = affordable.card === 'Fireball' || affordable.card === 'Frost Nova'
      await canvasTap(b, spell ? .19 : .21, spell ? .2 : .82)
      if (affordable.card === 'Fireball') {
        await b.waitForTimeout(250)
        await snapshot(b, 'fireball-moment-390')
      }
    }
    await a.waitForTimeout(125)
  }
  assert(resultSeen, 'No match result appeared before the deadline')
  await snapshot(a, 'result-390')
  await snapshot(b, 'result-win-390')
  await a.setViewportSize({ width: 360, height: 640 })
  await snapshot(a, 'result-360x640')
  await a.setViewportSize({ width: 390, height: 844 })
  const [capturedTowerFall, capturedFireball] = await Promise.all([towerFallShot, fireballShot])
  assert(capturedTowerFall || capturedFireball, 'No tower fall or spell event appeared for its moment screenshot')
  const winnerText = await a.locator('#overlay').innerText()
  assert(winnerText.includes('DEFEAT'), 'Challenger Briar must win to verify queue rotation')
  const winnerName = 'Briar'
  const winnerPage = winnerName === 'Briar' ? b : a
  await c.waitForFunction(() => document.querySelector('#lobby')?.textContent?.includes('You are playing') && /[12]:\d{2}/.test(document.querySelector('#hud')?.textContent ?? ''), null, { timeout: 25_000 })
  await b.waitForFunction(() => document.querySelector('#lobby')?.textContent?.includes('You are playing'), null, { timeout: 10_000 })
  await winnerPage.waitForFunction((name) => document.querySelector('#lobby')?.textContent?.includes(name) && /[12]:\d{2}/.test(document.querySelector('#hud')?.textContent ?? ''), winnerName, { timeout: 10_000 })
  await snapshot(winnerPage, 'next-match-390')
  await snapshot(c, 'next-match-360x640')
  await c.locator('#connection').filter({ hasText: 'Cinder' }).waitFor()
  await c.locator('#lobby').click()
  const nextQueue = await c.locator('#lobby ol').textContent()
  assert(nextQueue?.includes('1. Briar') && nextQueue.includes('2. Cinder'), `Queue must rotate winner Briar before third player Cinder. Got: ${nextQueue}`)
  assert(pageErrors.length === 0, `Browser errors: ${pageErrors.join('; ')}`)
  console.log(`E2E passed, challenger ${winnerName} won and Cinder entered the next match`)
} finally {
  await Promise.all(contexts.map((context) => context.close()))
  await browser.close()
}
