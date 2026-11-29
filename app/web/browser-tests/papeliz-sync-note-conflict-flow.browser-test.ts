import { expect, test, type Page } from '@playwright/test'

// The conflict flow on the development fake engine, opened by Review:
// - the list (Resolve Conflict): each note by its name with its extension, how many devices changed it and the newest,
//   with Review; Not Now and Keep Newest for All; no icon beside the title on any screen;
// - each note: "1 of 3" at the right, its name highlighted in the line, a version per device with its icon, the newest
//   chosen first with its Newest chip, where each differs in the code face; a plain Back to the list, Next on every
//   note but the last, which says Keep;
// - Note Conflicts Resolved: each note with the device whose version it kept and Version History, which opens the
//   note's Version History titled alone; Done closes the flow, and the notice and the bell's count go;
// - on a phone, one note in conflict still shows the list, and Version History sits under the note's name.

// Fixed mid-afternoon local time so an hour-old version stays on the same calendar day ("· 1 hr ago")
// even when the suite runs between midnight and 01:00 local time.
const papelizConflictFlowFixedLocalTime = new Date(2026, 10, 28, 14, 30, 0)

async function openConflictVault(page: Page, fakeEngineScenario: 'to-settle' | 'to-settle-three') {
  await page.clock.setFixedTime(papelizConflictFlowFixedLocalTime)
  await page.goto(`/?papeliz-sync-fake-engine=${fakeEngineScenario}`)
  await page.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^New Vault/ }).click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  await newVaultForm.getByRole('radio', { name: /^Browser Storage/ }).check()
  await newVaultForm.getByLabel('Vault Name').fill('Field Notes')
  await newVaultForm.getByRole('button', { name: 'Create Vault' }).click()
  await expect(page.locator('[data-papeliz-staying-notice]')).toBeVisible({ timeout: 20_000 })
}

test('Review opens the list, each note’s versions, then what was resolved and its Version History', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openConflictVault(page, 'to-settle-three')
  const bellButton = page.locator('header').getByRole('button', { name: 'Notifications, 3 waiting on you' })
  await bellButton.click()
  await page.getByRole('dialog', { name: 'Notifications' }).getByRole('button', { name: 'Review: Multiple Notes Need Review' }).click()

  // The list.
  const conflictFlow = page.getByRole('dialog', { name: 'Resolve Conflict' })
  await expect(conflictFlow).toBeVisible()
  await expect(conflictFlow.locator('h2')).toHaveText('Resolve Conflict')
  await expect(conflictFlow.locator('.rounded-full.bg-papeliz-blue-soft')).toHaveCount(0)
  await expect(conflictFlow).toContainText(
    'Your vault kept changes to different lines automatically, but some lines were changed on multiple devices, so you need to choose which version to keep for each note.',
  )
  const noteRows = conflictFlow.getByRole('list', { name: 'Notes in conflict' }).getByRole('listitem')
  await expect(noteRows).toHaveCount(3)
  await expect(noteRows.nth(0)).toContainText('Welcome.md')
  await expect(noteRows.nth(0)).toContainText(/Changed on 3 devices · Newest on Phone, \d+ min ago/)
  await expect(noteRows.nth(1)).toContainText('Launch Plan.md')
  await expect(conflictFlow.getByRole('button', { name: 'Not Now' })).toBeVisible()
  await expect(conflictFlow.getByRole('button', { name: 'Keep Newest for All' })).toBeVisible()

  // A note: its number, its name highlighted, its versions, and Back.
  await conflictFlow.getByRole('button', { name: 'Review Launch Plan.md' }).click()
  await expect(conflictFlow).toContainText('2 of 3')
  await expect(conflictFlow.locator('.papeliz-name-highlight')).toHaveText('Launch Plan.md')
  await conflictFlow.getByRole('button', { name: 'Back' }).click()
  await expect(noteRows).toHaveCount(3)
  await conflictFlow.getByRole('button', { name: 'Review Welcome.md' }).click()
  await expect(conflictFlow).toContainText('1 of 3')
  await expect(conflictFlow).toContainText(
    'Welcome.md was changed on 3 devices, and your vault kept changes to different lines, so choose which version to keep where the same lines were changed.',
  )
  const versionRadios = conflictFlow.getByRole('radiogroup', { name: 'Versions of Welcome.md' }).getByRole('radio')
  await expect(versionRadios).toHaveCount(3)
  await expect(versionRadios.nth(0)).toBeChecked()
  const versionRows = conflictFlow.getByRole('radiogroup', { name: 'Versions of Welcome.md' }).locator('label')
  await expect(versionRows.nth(0)).toContainText('Phone')
  await expect(versionRows.nth(0)).toContainText('Newest')
  await expect(versionRows.nth(0)).toContainText(/· \d+ min ago/)
  await expect(versionRows.nth(2)).toContainText(/· \d+ hr ago/)
  await expect(versionRows.nth(1)).toContainText('This Device')
  await expect(versionRows.nth(1).locator('svg.lucide-globe')).toHaveCount(1)
  await expect(versionRows.nth(2)).toContainText('Work Laptop')
  await expect(versionRows.nth(2).locator('svg.lucide-laptop')).toHaveCount(1)
  await expect(versionRows.nth(0).locator('.font-mono')).toHaveText(/^Line \d+: Launch the beta in the second week\.$/)
  await expect(conflictFlow).toContainText('Versions you don’t keep will remain available in this note’s Version History.')
  await expect(conflictFlow.getByRole('button', { name: 'Keep All' })).toHaveCount(0)

  // Work Laptop's version for Welcome, then Next, Next, and Keep on the last.
  await versionRows.nth(2).click()
  await expect(versionRadios.nth(2)).toBeChecked()
  await conflictFlow.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(conflictFlow).toContainText('2 of 3')
  await expect(conflictFlow.getByText(/^Line \d+:/).first()).toBeVisible()
  await conflictFlow.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(conflictFlow).toContainText('3 of 3')
  await expect(conflictFlow.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0)
  await expect(conflictFlow.getByText(/^Line \d+:/).first()).toBeVisible()
  await conflictFlow.getByRole('button', { name: 'Keep', exact: true }).click()

  // Resolved, each with the device whose version it kept.
  const resolvedFlow = page.getByRole('dialog', { name: 'Note Conflicts Resolved' })
  await expect(resolvedFlow).toBeVisible()
  await expect(resolvedFlow).toContainText('Each note now uses your selected version, while the other versions remain available in Version History.')
  const resolvedRows = resolvedFlow.getByRole('list', { name: 'Notes resolved' }).getByRole('listitem')
  await expect(resolvedRows).toHaveCount(3)
  await expect(resolvedRows.nth(0)).toContainText('Welcome.mdWork Laptop')
  await expect(resolvedRows.nth(1)).toContainText('Launch Plan.mdPhone')
  await expect(resolvedFlow.getByRole('button', { name: 'Not Now' })).toHaveCount(0)

  // Version History, titled alone with no icon, over the resolved screen.
  await resolvedFlow.getByRole('button', { name: 'Version History of Welcome.md' }).click()
  const versionHistory = page.getByRole('dialog', { name: 'Version History', exact: true })
  await expect(versionHistory).toBeVisible()
  await expect(versionHistory.locator('.rounded-full.bg-papeliz-blue-soft')).toHaveCount(0)
  await expect(versionHistory.getByText(/^On .+ · \d/).first()).toBeVisible()
  await versionHistory.getByRole('button', { name: 'Close' }).click()
  await expect(versionHistory).toHaveCount(0)
  await resolvedFlow.getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(page.locator('[data-papeliz-staying-notice]')).toHaveCount(0)
  await expect(page.locator('header').getByRole('button', { name: 'Notifications', exact: true })).toBeVisible()
})

test('on a phone one note still shows the list, Keep Newest for All resolves it, and Version History sits under its name', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await openConflictVault(page, 'to-settle')
  await page.evaluate(async () => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    usePapelizWorkspaceStore.getState().setExplorerPanelOpen(false)
  })
  await page.locator('[data-papeliz-staying-notice]').getByRole('button', { name: 'More Info' }).click()
  await page.getByRole('dialog', { name: 'Note Needs Review' }).getByRole('button', { name: 'Review', exact: true }).click()
  const conflictFlow = page.getByRole('dialog', { name: 'Resolve Conflict' })
  await expect(conflictFlow.getByRole('list', { name: 'Notes in conflict' }).getByRole('listitem')).toHaveCount(1)
  await conflictFlow.getByRole('button', { name: 'Review Welcome.md' }).click()
  await expect(conflictFlow).toContainText('1 of 1')
  await expect(conflictFlow.getByRole('button', { name: 'Keep', exact: true })).toBeVisible()
  await conflictFlow.getByRole('button', { name: 'Back' }).click()
  await conflictFlow.getByRole('button', { name: 'Keep Newest for All' }).click()

  const resolvedFlow = page.getByRole('dialog', { name: 'Note Conflicts Resolved' })
  const resolvedRow = resolvedFlow.getByRole('listitem')
  await expect(resolvedRow).toHaveCount(1)
  await expect(resolvedRow).toContainText('Welcome.mdPhone')
  const [noteNameBox, versionHistoryBox] = await Promise.all([resolvedRow.getByText('Welcome.md').boundingBox(), resolvedRow.getByRole('button', { name: 'Version History of Welcome.md' }).boundingBox()])
  expect(versionHistoryBox!.y).toBeGreaterThan(noteNameBox!.y + noteNameBox!.height)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await resolvedFlow.getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('[data-papeliz-staying-notice]')).toHaveCount(0)
})
