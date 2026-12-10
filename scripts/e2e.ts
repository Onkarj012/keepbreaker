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
  await a.goto(base)
  await a.locator('#nickname').fill('Ash')
  await a.locator('#create').click()
  await a.waitForURL(/\/r\/[A-Z0-9]{4}/)
  const code = new URL(a.url()).pathname.split('/').at(-1)!
  await a.locator('#connection').filter({ hasText: 'Ash' }).waitFor()
  await snapshot(a, 'lobby-390')
  await b.goto(`${base}/r/${code}?fast=1`)
  assert(await b.locator('h1').innerText().then((text) => text === `Joining room ${code}`), 'Invite link must show a focused room join screen')
  await snapshot(b, 'invite-join-390')
  await b.locator('#nickname').fill('Briar')
  await b.locator('#join').click()
  await c.goto(`${base}/r/${code}?fast=1`)
  await c.locator('#nickname').fill('Cinder')
  await c.locator('#join').click()
  await d.goto(`${base}/r/${code}?fast=1`)
  await d.locator('#nickname').fill('Dove')
  await d.locator('#join').click()
  await Promise.all([a.locator('#connection').waitFor(), b.locator('#connection').waitFor(), c.locator('#connection').waitFor(), d.locator('#connection').waitFor()])
  await snapshot(d, 'lobby-360x640')
  await a.locator('.countdown').waitFor({ timeout: 10000 })
  await snapshot(a, 'countdown-390')
  await snapshot(d, 'countdown-360x640')
  await a.waitForFunction(() => document.querySelector('#lobby')?.textContent?.includes('You are playing') ?? false, null, { timeout: 15000 })
  await b.waitForFunction(() => document.querySelector('#lobby')?.textContent?.includes('You are playing') ?? false, null, { timeout: 10000 })
  await clickCard(b, 'Squire')
  await canvasTap(b, .21, .82)
  await a.waitForTimeout(1500)
  await snapshot(a, 'mid-match-player-390')
  await snapshot(b, 'mid-match-top-player-390')
  await snapshot(c, 'mid-match-spectator-390')
  await snapshot(d, 'mid-match-spectator-360x640')
  for (const page of [a, b, c]) await page.setViewportSize({ width: 360, height: 640 })
  await snapshot(a, 'mid-match-player-360x640')
  await snapshot(b, 'mid-match-top-player-360x640')
  await snapshot(c, 'mid-match-spectator-360x640')
  for (const page of [a, b, c]) await page.setViewportSize({ width: 390, height: 844 })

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
    }
    await a.waitForTimeout(125)
  }
  assert(resultSeen, 'No match result appeared before the deadline')
  await snapshot(a, 'result-390')
  await a.setViewportSize({ width: 360, height: 640 })
  await snapshot(a, 'result-360x640')
  await a.setViewportSize({ width: 390, height: 844 })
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
  assert(await c.locator('#lobby').innerText().then((text) => text.includes('1. Briar') && text.includes('2. Cinder')), 'Queue must rotate winner Briar before third player Cinder')
  assert(pageErrors.length === 0, `Browser errors: ${pageErrors.join('; ')}`)
  console.log(`E2E passed, challenger ${winnerName} won and Cinder entered the next match`)
} finally {
  await Promise.all(contexts.map((context) => context.close()))
  await browser.close()
}
