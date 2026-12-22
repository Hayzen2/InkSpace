// Runs only when PLAYWRIGHT_BASE_URL points at a running Docker stack.
import { test, expect } from '@playwright/test'

test('the running stack is reachable and draws with the Rust / WASM brush', async ({
  page: p,
}) => {
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto('/')
  await p.getByRole('button', { name: 'Start drawing', exact: true }).click()
  await expect(p.locator('.status')).toContainText('Rust / WASM')
  await p.getByTitle('Studio menu', { exact: true }).click()
  await p
    .getByRole('dialog')
    .getByRole('button', { name: 'Mock cloud', exact: true })
    .click()
  await expect(p.getByRole('dialog').getByRole('status')).toHaveText(
    'Inkspace server reachable. Cloud saving in this build is still simulated.',
  )
  expect(errors).toEqual([])
})
