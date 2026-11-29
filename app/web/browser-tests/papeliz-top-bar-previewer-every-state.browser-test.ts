import { expect, test, type Locator, type Page } from '@playwright/test'

// Every state the top bar's previewer lists (development builds only), held in turn through its menu, from the start
// screen: each one's group shows as held, and the whole run logs no console error, no page error and no failed or
// refused request. Sync's stand-in engine is left out: it's a switch that loads the page again, not a held state.
// It runs on the web app, on the desktop app's build, which lists the desktop app's own states as well, and on the
// phone layout's build, which lists the phone layout's own.

const findPreviewStatesButton = (page: Page) => page.getByRole('button', { name: 'Preview States', exact: true })
const findPreviewStatesMenu = (page: Page) => page.getByRole('menu', { name: 'Preview States' })

// A state's window (a question, the clash window, the gear) can stand over the eye: Escape closes it first, and a tap
// on the phone's backdrop closes its menu or sheet.
async function openThePreviewStatesMenu(page: Page): Promise<Locator> {
  const previewStatesMenu = findPreviewStatesMenu(page)
  await expect(async () => {
    if (!(await previewStatesMenu.isVisible())) {
      try {
        await findPreviewStatesButton(page).click({ timeout: 1_500 })
      } catch (eyeClickError) {
        await page.keyboard.press('Escape')
        // The phone's own menus and sheets close with a tap on their backdrop, as on the phone itself.
        const phoneBackdrop = page.locator('.papeliz-mobile-menu-backdrop, .papeliz-mobile-sheet-backdrop').first()
        if (await phoneBackdrop.isVisible()) await phoneBackdrop.click({ position: { x: 4, y: 4 } })
        throw eyeClickError
      }
    }
    await expect(previewStatesMenu).toBeVisible({ timeout: 1_500 })
  }).toPass({ timeout: 20_000 })
  return previewStatesMenu
}

async function goBackToPreviewStatesSections(previewStatesMenu: Locator) {
  const backRow = previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true })
  while (await backRow.isVisible()) await backRow.click()
  await expect(previewStatesMenu.getByRole('menuitemradio', { name: 'Live' })).toBeVisible()
}

// The heading over the rows shown now (a section's or a group's).
const readShownPreviewStatesHeading = (previewStatesMenu: Locator) =>
  previewStatesMenu.evaluate((menuElement) => [...menuElement.children].find((menuRowElement) => menuRowElement.getAttribute('role') === 'presentation')?.textContent ?? '')

// A row's name without its count: "Workspace 29" is Workspace.
const readMenuRowNames = (menuRows: Locator) =>
  menuRows.evaluateAll((menuRowElements) => menuRowElements.map((menuRowElement) => menuRowElement.querySelector(':scope > span')?.textContent ?? ''))

interface PapelizListedPreviewState {
  previewSectionName: string
  previewGroupName: string | null
  previewGroupHeading: string
  previewStateLabel: string
}

// Walks the menu once: every section, every group in it, every state in that group.
async function listEveryPreviewState(page: Page): Promise<PapelizListedPreviewState[]> {
  const previewStatesMenu = await openThePreviewStatesMenu(page)
  await goBackToPreviewStatesSections(previewStatesMenu)
  const sectionNames = (await readMenuRowNames(previewStatesMenu.getByRole('menuitem'))).filter((sectionName) => sectionName !== 'Stand-in Sync')
  const listedPreviewStates: PapelizListedPreviewState[] = []
  const readShownStates = async (previewSectionName: string, previewGroupName: string | null) => {
    const previewGroupHeading = await readShownPreviewStatesHeading(previewStatesMenu)
    for (const previewStateLabel of await readMenuRowNames(previewStatesMenu.getByRole('menuitemradio'))) {
      listedPreviewStates.push({ previewSectionName, previewGroupName, previewGroupHeading, previewStateLabel })
    }
  }
  for (const sectionName of sectionNames) {
    await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${sectionName} \\d`) }).click()
    // A section with several groups lists them under its own name; one with a single group shows its states.
    if ((await readShownPreviewStatesHeading(previewStatesMenu)) === sectionName) {
      const groupNames = (await readMenuRowNames(previewStatesMenu.getByRole('menuitem'))).filter((groupName) => groupName !== 'Back')
      for (const groupName of groupNames) {
        await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${groupName} \\d`) }).click()
        await readShownStates(sectionName, groupName)
        await previewStatesMenu.getByRole('menuitem', { name: 'Back', exact: true }).click()
      }
    } else {
      await readShownStates(sectionName, null)
    }
    await goBackToPreviewStatesSections(previewStatesMenu)
  }
  await page.keyboard.press('Escape')
  await expect(previewStatesMenu).toHaveCount(0)
  return listedPreviewStates
}

test('every previewer state holds in turn, with no console error and no failed request @papeliz-desktop-app', async ({ page }) => {
  test.setTimeout(3_600_000)
  // The phone layout's project keeps its phone's size; the others hold every state at 1280 × 800.
  if (test.info().project.name !== 'msedge-phone-layout') await page.setViewportSize({ width: 1280, height: 800 })
  const pageProblems: string[] = []
  page.on('console', (consoleMessage) => {
    if (consoleMessage.type() === 'error') pageProblems.push(`console: ${consoleMessage.text()}`)
  })
  page.on('pageerror', (pageError) => pageProblems.push(`page error: ${pageError.message}`))
  page.on('requestfailed', (failedRequest) => pageProblems.push(`request failed: ${failedRequest.url()} ${failedRequest.failure()?.errorText ?? ''}`))
  page.on('response', (pageResponse) => {
    if (pageResponse.status() >= 400) pageProblems.push(`request refused: ${pageResponse.url()} ${pageResponse.status()}`)
  })

  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  const everyPreviewState = await listEveryPreviewState(page)
  expect(everyPreviewState.length).toBeGreaterThan(100)

  const previewStatesButton = findPreviewStatesButton(page)
  for (const listedPreviewState of everyPreviewState) {
    const previewStateName = `${listedPreviewState.previewGroupHeading} › ${listedPreviewState.previewStateLabel}`
    const previewStatesMenu = await openThePreviewStatesMenu(page)
    await goBackToPreviewStatesSections(previewStatesMenu)
    await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${listedPreviewState.previewSectionName} \\d`) }).click({ timeout: 15_000 })
    if (listedPreviewState.previewGroupName !== null) await previewStatesMenu.getByRole('menuitem', { name: new RegExp(`^${listedPreviewState.previewGroupName} \\d`) }).click({ timeout: 15_000 })
    await previewStatesMenu.getByRole('menuitemradio', { name: listedPreviewState.previewStateLabel, exact: true }).click({ timeout: 15_000 })
    await expect(previewStatesMenu, previewStateName).toHaveCount(0)
    await expect(previewStatesButton, previewStateName).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', listedPreviewState.previewGroupHeading)
    // A state that sets itself up in steps (a vault opening, a part loading, a press of its own) is done once the eye
    // isn't busy.
    await expect(previewStatesButton, previewStateName).not.toHaveAttribute('aria-busy', 'true', { timeout: 30_000 })
    expect(pageProblems, previewStateName).toEqual([])
  }

  // Live puts everything back: the start screen, nothing held.
  const previewStatesMenu = await openThePreviewStatesMenu(page)
  await goBackToPreviewStatesSections(previewStatesMenu)
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Live' }).click()
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
  await expect(previewStatesButton).toHaveAttribute('data-papeliz-top-bar-previewer-held-group', 'live')
  expect(pageProblems).toEqual([])
})
