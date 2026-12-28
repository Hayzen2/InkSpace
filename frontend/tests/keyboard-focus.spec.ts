import { expect, test, type Locator } from '@playwright/test'
import { button, draw } from './test-support/studio-actions'

// Not every browser focuses a button that is clicked.
async function clickAndFocus(control: Locator) {
  await control.click()
  await control.focus()
}

test.describe('after a click on a button, Shift+Tab goes back', () => {
  test('through the pages', async ({ page: p }) => {
    await p.goto('/')
    await clickAndFocus(button(p, 'Library'))
    await p.keyboard.press('Shift+Tab')
    await expect(button(p, 'Home')).toBeFocused()
    await p.keyboard.press('Shift+Tab')
    await expect(p.locator('button.brand')).toBeFocused()
    await p.keyboard.press('Tab')
    await expect(button(p, 'Home')).toBeFocused()
  })

  test('through the filters of the library', async ({ page: p }) => {
    await p.goto('/')
    await button(p, 'Library').click()
    const filters = p.getByRole('navigation', { name: 'Library filters' })
    await clickAndFocus(button(filters, 'Samples'))
    await p.keyboard.press('Shift+Tab')
    await expect(filters.locator('button').nth(-2)).toBeFocused()
  })

  test('in a dialog, and closing it returns the focus', async ({ page: p }) => {
    await p.goto('/')
    const opener = button(p, 'New canvas')
    // Pressing a key opens the dialog, so every browser knows where to return.
    await opener.focus()
    await p.keyboard.press('Enter')
    const dialog = p.getByRole('dialog')
    const landscape = button(dialog, 'Landscape')
    await clickAndFocus(landscape)
    await p.keyboard.press('Shift+Tab')
    await expect(landscape).not.toBeFocused()
    await expect(dialog.locator(':focus')).toHaveCount(1)
    await p.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(opener).toBeFocused()
  })

  test('from a button that its click disabled', async ({ page: p }) => {
    await p.goto('/')
    await button(p, 'New canvas').click()
    await button(p, 'Create canvas').click()
    await draw(p)
    const undo = p.getByTitle('Undo', { exact: true })
    await undo.click()
    await expect(undo).toBeDisabled()
    await p.keyboard.press('Shift+Tab')
    await expect(p.getByTitle('New canvas', { exact: true })).toBeFocused()
  })

  test('through the document tabs', async ({ page: p }) => {
    await p.goto('/')
    await button(p, 'New canvas').click()
    await button(p, 'Create canvas').click()
    const tabs = p.getByRole('navigation', { name: 'Open documents' })
    const title = tabs.locator('.tab-title')
    await clickAndFocus(title)
    await p.keyboard.press('Tab')
    await expect(tabs.locator('.tab-close')).toBeFocused()
    await p.keyboard.press('Shift+Tab')
    await expect(title).toBeFocused()
    await clickAndFocus(title)
    await p.keyboard.press('Shift+Tab')
    await expect(p.locator(':focus')).toHaveCount(1)
    await expect(tabs.locator(':focus')).toHaveCount(0)
  })
})
