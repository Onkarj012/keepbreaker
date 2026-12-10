import { chromium, type BrowserContext, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8787'
const out = 'test-results/e2e'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ headless: true })
const contexts: BrowserContext[] = []
const makePhone = async (): Promise<Page> => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  contexts.push(context)
  return context.newPage()
}
const a = await makePhone(), b = await makePhone(), c = await makePhone()
const assert: (condition: unknown, message: string) => void = (condition, message) => { if (!condition) throw new Error(message) }
const snapshot = async (page: Page, name: string): Promise<void> => { await page.screenshot({ path: `${out}/${name}.png` }) }
const canvasTap = async (page: Page, x: number, y: number): Promise<void> => {
  await page.locator('#board').evaluate((canvas, point) => {
    const rect = canvas.getBoundingClientRect()
    canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: rect.left + rect.width * point.x, clientY: rect.top + rect.height * point.y }))
  }, { x, y })
}

try {
  await a.goto(base)
  await a.locator('#nickname').fill('Ash')
  await a.locator('#create').click()
  await a.waitForURL(/\/r\/[A-Z0-9]{4}/)
  const code = new URL(a.url()).pathname.split('/').at(-1)!
  await a.locator('#connection').filter({ hasText: 'Ash' }).waitFor()
  await snapshot(a, 'lobby')

  await b.goto(`${base}/r/${code}?fast=1`)
  await b.locator('#nickname').fill('Briar')
  await b.locator('#join').click()
  await c.goto(`${base}/r/${code}?fast=1`)
  await c.locator('#nickname').fill('Cinder')
  await c.locator('#join').click()
  await Promise.all([a.locator('#connection').waitFor(), b.locator('#connection').waitFor(), c.locator('#connection').waitFor()])
  await a.waitForFunction(() => document.querySelector('#lobby')?.textContent?.includes('You are playing') ?? false, null, { timeout: 15000 })
  await a.locator('.card[data-card="Squire"]').click()
  await canvasTap(a, .21, .82)
  await b.locator('.card[data-card="Squire"]').click()
  await canvasTap(b, .21, .82)
  await a.waitForTimeout(1500)
  await snapshot(a, 'mid-match-player')
  await snapshot(c, 'mid-match-spectator')

  let nextDeploy = 0
  let resultSeen = false
  const deadline = Date.now() + 100_000
  while (Date.now() < deadline) {
    const hudA = await a.locator('#hud').innerText()
    if (hudA.includes('wins!') || hudA.includes('Draw')) { resultSeen = true; break }
    for (const page of [a, b]) {
      const cards = page.locator('.card')
      const fireball = page.locator('.card[data-card="Fireball"]')
      if (await fireball.count()) {
        await fireball.click()
        await canvasTap(page, .19, page === a ? .2 : .8)
      } else if (await cards.count()) {
        await cards.nth(nextDeploy++ % await cards.count()).click()
        await canvasTap(page, .21, .82)
      }
    }
    await a.waitForTimeout(125)
  }
  assert(resultSeen, 'No match result appeared before the deadline')
  await snapshot(a, 'result')
  const winnerText = await a.locator('#hud').innerText()
  const winnerName = winnerText.includes('Briar wins!') ? 'Briar' : 'Ash'
  const winnerPage = winnerName === 'Briar' ? b : a
  await c.waitForFunction(() => document.querySelector('#lobby')?.textContent?.includes('You are playing') && /[12]:\d{2}/.test(document.querySelector('#hud')?.textContent ?? ''), null, { timeout: 25_000 })
  await b.waitForFunction(() => document.querySelector('#lobby')?.textContent?.includes('Spectating live match'), null, { timeout: 10_000 })
  await winnerPage.waitForFunction((name) => document.querySelector('#lobby')?.textContent?.includes(name) && /[12]:\d{2}/.test(document.querySelector('#hud')?.textContent ?? ''), winnerName, { timeout: 10_000 })
  await snapshot(winnerPage, 'next-match')
  await c.locator('#connection').filter({ hasText: 'Cinder' }).waitFor()
  console.log(`E2E passed, ${winnerText.includes('Draw') ? 'draw' : `${winnerName} won`}, next match started with Cinder in queue`)
} finally {
  await Promise.all(contexts.map((context) => context.close()))
  await browser.close()
}
