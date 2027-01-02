/// <reference lib="dom" />
import { expect, test } from '@playwright/test'

test('follows the system theme until the user chooses a mode', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const root = page.locator('html')
  await expect(root).toHaveCSS('color-scheme', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(root).toHaveCSS('color-scheme', 'dark')
  await page.getByRole('button', { name: 'Switch to light mode' }).click()
  await expect(root).toHaveCSS('color-scheme', 'light')
  await page.reload()
  await expect(root).toHaveCSS('color-scheme', 'light')
  await page.getByRole('button', { name: 'Switch to dark mode' }).click()
  await expect(root).toHaveCSS('color-scheme', 'dark')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('inspects old and new versions, replays with the keyboard and survives a rebuild', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'LichessDB' })).toBeVisible()
  await page.getByRole('textbox', { name: 'SQL statement' }).fill('SELECT name, age FROM users WHERE id = 1')
  await page.getByRole('button', { name: 'Run query' }).click()
  await page.getByRole('button', { name: '22', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Page 2 moves' })).toBeVisible()
  await page.getByLabel('Version', { exact: true }).selectOption('1')
  await expect(page.getByRole('heading', { name: 'Page 1 moves' })).toBeVisible()
  await expect(page.getByText('Row 1 · Version 1 · age = 21')).toBeVisible()
  const target = page.getByRole('button', { name: /^Ply 119,/ })
  await expect(target).toHaveClass('hit')
  await expect(page.getByRole('button', { name: /^Ply 88,/ })).not.toHaveClass('hit')
  const position = page.getByTestId('position')
  const before = await position.getAttribute('data-fen')
  await page.getByRole('region', { name: 'Board replay' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(target).toHaveAttribute('aria-current', 'step')
  await expect(position).not.toHaveAttribute('data-fen', before!)
  await expect(page.getByRole('region', { name: 'Bit contributions' })).toContainText('age')
  await page.getByRole('button', { name: 'Rebuild', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Rebuild', exact: true })).toBeEnabled()
  await expect(target).toHaveClass('hit')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('heading', { name: 'Move inspector' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('keeps the latest selection when an earlier trace request is still pending', async ({ page }) => {
  let release!: () => void
  let observed!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  const intercepted = new Promise<void>((resolve) => { observed = resolve })
  await page.route(/\/records\/42\/1\/trace\?/, async (route) => {
    observed()
    await pending
    await route.continue().catch(() => {})
  })
  await page.goto('/')
  await page.getByRole('textbox', { name: 'SQL statement' }).fill('SELECT name, id FROM users')
  await page.getByRole('button', { name: 'Run query' }).click()
  try {
    await page.getByRole('button', { name: 'Ritovan', exact: true }).click()
    await intercepted
    await page.getByRole('button', { name: '3', exact: true }).click()
    await expect(page.getByText('Row 3 · Version 1 · id = 3')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Page 1 moves' })).toBeVisible()
  } finally {
    release()
  }
  await expect(page.getByRole('heading', { name: 'Page 1 moves' })).toBeVisible()
})

test('restores a selected historical value from the URL and browser history', async ({ page }) => {
  await page.goto('/?table=42&row=1&version=1&chunk=0&column=age')
  await expect(page.getByText('Row 1 · Version 1 · age = 21')).toBeVisible()
  await page.getByLabel('Version', { exact: true }).selectOption('2')
  await expect(page.getByText('Row 1 · Version 2 · age = 22')).toBeVisible()
  await page.goBack()
  await expect(page.getByText('Row 1 · Version 1 · age = 21')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Row 1 · Version 1 · age = 21')).toBeVisible()
})

test('opens SQL samples and switches replay details with the keyboard', async ({ page }) => {
  await page.goto('/?table=42&page=1')
  const samples = page.getByRole('button', { name: 'Sample SQL' })
  await samples.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'Filter users' }).click()
  await expect(page.getByRole('textbox', { name: 'SQL statement' })).toHaveValue('SELECT name, age FROM users WHERE age = 21;')
  const bits = page.getByRole('tab', { name: 'Bits', exact: true })
  await bits.focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Frame bytes' })).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tabpanel', { name: 'PGN' })).toContainText('1. b3 f5')
})
