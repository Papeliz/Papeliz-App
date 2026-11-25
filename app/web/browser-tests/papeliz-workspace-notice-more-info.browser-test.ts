import { expect, test, type Page } from '@playwright/test'

// A workspace notice in a real browser: its words and More Info, the window More Info opens (its band, the steps in a
// light green card, the issue's log with a level icon and time on every row, an error as the log's last row, Show More
// opening every line in place, the action across the foot, Esc and the X), and Settings › Logs listing the notices by
// day, filtering them and opening each one's window inside the gear. With reduced motion nothing animates.

// A browser vault with "Garden" at its top and "Projects/Garden", made through the app's own modules, then opened.
async function openBrowserVaultWithTwoGardenNotes(page: Page, papelizBrowserVaultName: string) {
  await page.goto('/')
  const isBrowserStorageOn = await page.evaluate(() => navigator.storage.getDirectory().then(() => true, () => false))
  test.skip(!isBrowserStorageOn, 'This browser refuses its private storage (Playwright’s WebKit for Windows does), so it keeps no browser vaults.')
  await page.evaluate(async (seededBrowserVaultName) => {
    const { createPapelizBrowserVault, getPapelizBrowserVaultFolderHandle } = await import('/src/modules/vault/papeliz-browser-vaults.ts')
    const { createPapelizBrowserVaultFileContentsWriter } = await import('/src/modules/vault/papeliz-browser-vault-file-writer.ts')
    const seededBrowserVaultRecord = await createPapelizBrowserVault(seededBrowserVaultName)
    const seededBrowserVaultFolder = (await getPapelizBrowserVaultFolderHandle(seededBrowserVaultRecord.papelizVaultId))!
    const writeSeededFile = createPapelizBrowserVaultFileContentsWriter()
    await writeSeededFile(await seededBrowserVaultFolder.getFileHandle('Garden.md', { create: true }), '# Garden\n')
    const projectsFolder = await seededBrowserVaultFolder.getDirectoryHandle('Projects', { create: true })
    await writeSeededFile(await projectsFolder.getFileHandle('Garden.md', { create: true }), '# Projects garden\n')
  }, papelizBrowserVaultName)
  await page.reload()
  await page.getByRole('button', { name: new RegExp(`^${papelizBrowserVaultName}`) }).first().click()
  await expect(page.getByRole('navigation', { name: 'Notes' }).getByText('Garden', { exact: true }).first()).toBeVisible()
}

async function runWorkspaceStoreAction(page: Page, workspaceStoreAction: 'trash-garden' | 'move-garden-into-projects') {
  await page.evaluate(async (askedWorkspaceStoreAction) => {
    const { usePapelizWorkspaceStore } = await import('/src/modules/workspace/papeliz-workspace-store.ts')
    if (askedWorkspaceStoreAction === 'trash-garden') await usePapelizWorkspaceStore.getState().moveVaultEntryToTrash('Garden.md')
    else await usePapelizWorkspaceStore.getState().moveVaultEntryIntoFolder('Garden.md', 'Projects')
  }, workspaceStoreAction)
}

test('a green notice opens More Info: its log, Show More in place, and Undo across the foot', async ({ page }) => {
  await openBrowserVaultWithTwoGardenNotes(page, 'Notice Vault')
  await runWorkspaceStoreAction(page, 'trash-garden')

  const trashNotice = page.getByRole('status').filter({ hasText: 'Moved Garden.md to the trash. You can restore it from there.' })
  await expect(trashNotice).toBeVisible()
  await expect(trashNotice).toHaveAttribute('data-papeliz-notice-tone', 'success')
  // The name in its highlight, with its extension and without its quotes.
  await expect(trashNotice.locator('.papeliz-name-highlight')).toHaveText('Garden.md')
  // No action and no X on the notice itself: More Info is its one button.
  await expect(trashNotice.getByRole('button')).toHaveText(['More Info'])
  await trashNotice.getByRole('button', { name: 'More Info' }).click()

  const moreInfoWindow = page.getByRole('dialog', { name: 'Your Note Was Moved to the Trash' })
  await expect(moreInfoWindow).toBeVisible()
  // The notice waits behind its window, its countdown paused until the window closes.
  await expect(trashNotice).toBeVisible()
  await expect(moreInfoWindow).toContainText('Garden.md is in this vault’s trash, and Undo puts it back where it was.')
  const shortLog = moreInfoWindow.getByRole('list', { name: 'What Happened' })
  await expect(shortLog.getByRole('listitem')).toHaveCount(2)
  await expect(shortLog.getByRole('listitem').first()).toContainText('Asked to move “Garden” to the trash')
  await expect(shortLog.getByRole('listitem').first().getByRole('img', { name: 'Info' })).toBeVisible()
  await expect(shortLog.getByRole('listitem').first().locator('time')).toHaveText(/^\d{2}:\d{2}:\d{2}$/)

  // Show More is slim: a short row under the log, at the right.
  const issueDetails = moreInfoWindow.locator('.papeliz-notice-window-details')
  const showMoreButton = moreInfoWindow.getByRole('button', { name: 'Show More' })
  const [showMoreBox, shortLogBox, collapsedDetailsBox] = await Promise.all([showMoreButton.boundingBox(), shortLog.boundingBox(), issueDetails.boundingBox()])
  expect(showMoreBox!.height).toBeLessThanOrEqual(20)
  expect(collapsedDetailsBox!.y + collapsedDetailsBox!.height - (shortLogBox!.y + shortLogBox!.height)).toBeLessThanOrEqual(24)
  expect(collapsedDetailsBox!.x + collapsedDetailsBox!.width - (showMoreBox!.x + showMoreBox!.width)).toBeLessThan(16)

  // Open: no row under the log. Show Less is an up arrow beside Copy, in the log's header, and the log meets the box's
  // foot. A click leaves no focus ring; focus from the keyboard shows one.
  await showMoreButton.click()
  const showLessButton = moreInfoWindow.getByRole('button', { name: 'Show Less' })
  await expect(showLessButton).toHaveAttribute('aria-expanded', 'true')
  await expect(showLessButton).toHaveAttribute('title', 'Show Less')
  await expect(showLessButton.locator('svg.lucide-chevron-up')).toHaveCount(1)
  await expect(moreInfoWindow.getByRole('button', { name: 'Show More' })).toHaveCount(0)
  const issueLogTable = moreInfoWindow.getByRole('table', { name: 'This issue’s log' })
  await expect(issueLogTable.getByRole('columnheader')).toHaveText(['Level', 'Time', 'Source', 'Event'])
  await issueDetails.evaluate((issueDetailsElement) => Promise.allSettled(issueDetailsElement.getAnimations({ subtree: true }).map((runningAnimation) => runningAnimation.finished)))
  const [showLessBox, copyBox, headerRowBox, issueLogTableBox, openDetailsBox] = await Promise.all([
    showLessButton.boundingBox(),
    moreInfoWindow.getByRole('button', { name: 'Copy Details' }).boundingBox(),
    issueLogTable.getByRole('row').first().boundingBox(),
    issueLogTable.boundingBox(),
    issueDetails.boundingBox(),
  ])
  expect(showLessBox!.x + showLessBox!.width).toBeLessThanOrEqual(copyBox!.x + 0.5)
  expect(Math.abs(showLessBox!.y - copyBox!.y)).toBeLessThan(1)
  expect(showLessBox!.y).toBeGreaterThanOrEqual(headerRowBox!.y)
  expect(showLessBox!.y + showLessBox!.height).toBeLessThanOrEqual(headerRowBox!.y + headerRowBox!.height)
  expect(Math.abs(openDetailsBox!.y + openDetailsBox!.height - 1 - (issueLogTableBox!.y + issueLogTableBox!.height))).toBeLessThan(1)
  expect(await issueLogTable.evaluate((issueLogTableElement) => getComputedStyle(issueLogTableElement).maxHeight)).toBe('312px')
  expect(await showLessButton.evaluate((showLessElement) => [document.activeElement === showLessElement, showLessElement.matches(':focus-visible'), getComputedStyle(showLessElement).outlineStyle])).toEqual([
    true,
    false,
    'none',
  ])
  await expect(issueLogTable).toContainText('Vault “Notice Vault” is open in this tab, kept in this browser')
  await expect(issueLogTable).toContainText('Garden.md → .trash/Garden.md')
  await expect(issueLogTable).toContainText('Offered Undo in the window')
  await expect(issueLogTable.getByRole('row').nth(1).locator('time')).toHaveText(/^\d{2}:\d{2}:\d{2}\.\d{3}$/)
  // Every line whole: the table scrolls both ways, its header held at the top and each row's time at the left.
  const issueLogTableLook = await issueLogTable.evaluate((issueLogTableElement) => ({
    tableOverflow: getComputedStyle(issueLogTableElement).overflow,
    headerPosition: getComputedStyle(issueLogTableElement.querySelector('[role="row"]')!).position,
    timePosition: getComputedStyle(issueLogTableElement.querySelectorAll('[role="row"]')[1]!.children[1]!).position,
    isAnyLineCut: [...issueLogTableElement.querySelectorAll('[role="cell"]')].some((logCell) => getComputedStyle(logCell).textOverflow === 'ellipsis'),
  }))
  expect(issueLogTableLook).toEqual({ tableOverflow: 'auto', headerPosition: 'sticky', timePosition: 'sticky', isAnyLineCut: false })
  // Scrolled sideways with a row hovered, the held icon and time are their row's own strip: as tall, the same ground,
  // and the same line above them as the cells scrolling under them.
  await issueLogTable.evaluate((issueLogTableElement) => {
    issueLogTableElement.scrollLeft = 120
  })
  await issueLogTable.getByRole('row').nth(2).hover()
  await page.waitForTimeout(250)
  const heldCellMismatches = await issueLogTable.evaluate((issueLogTableElement) =>
    [...issueLogTableElement.querySelectorAll('[role="row"]')].flatMap((logRow, logRowIndex) => {
      const lastCellStyle = getComputedStyle(logRow.lastElementChild!)
      const lastCellHeight = logRow.lastElementChild!.getBoundingClientRect().height
      return [...logRow.children].slice(0, 2).flatMap((heldCell, heldCellIndex) => {
        const heldCellStyle = getComputedStyle(heldCell)
        const isSameStrip =
          Math.abs(heldCell.getBoundingClientRect().height - lastCellHeight) < 0.5 &&
          heldCellStyle.backgroundColor === lastCellStyle.backgroundColor &&
          heldCellStyle.borderTopWidth === lastCellStyle.borderTopWidth &&
          heldCellStyle.borderTopColor === lastCellStyle.borderTopColor
        return isSameStrip ? [] : [`row ${logRowIndex}, held cell ${heldCellIndex}`]
      })
    }),
  )
  expect(heldCellMismatches).toEqual([])
  // From the keyboard, Show Less folds the log back and focus lands on Show More, with its ring.
  await showLessButton.focus()
  await page.keyboard.press('Enter')
  await expect(shortLog).toBeVisible()
  await expect(showMoreButton).toBeFocused()
  expect(await showMoreButton.evaluate((showMoreElement) => [showMoreElement.matches(':focus-visible'), getComputedStyle(showMoreElement).outlineStyle])).toEqual([true, 'solid'])

  await moreInfoWindow.getByRole('button', { name: 'Undo' }).click()
  await expect(moreInfoWindow).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Restored Garden.md from the trash to the top.' })).toBeVisible()
})

test('a red notice’s window shows the fix in a green card and the error as the log’s last row, with no foot', async ({ page }) => {
  await openBrowserVaultWithTwoGardenNotes(page, 'Error Notice Vault')
  await runWorkspaceStoreAction(page, 'move-garden-into-projects')

  const moveNotice = page.getByRole('alert').filter({ hasText: 'Couldn’t move Garden.md because Projects already contains a note with that name.' })
  await expect(moveNotice).toHaveAttribute('data-papeliz-notice-tone', 'error')
  await moveNotice.getByRole('button', { name: 'More Info' }).click()
  const moreInfoWindow = page.getByRole('dialog', { name: 'Couldn’t Move Your Note' })
  await expect(moreInfoWindow.getByRole('heading', { name: 'Try These Fixes' })).toBeVisible()
  await expect(moreInfoWindow.locator('.papeliz-notice-window-fix-steps li')).toHaveText(['Rename one of the two notes.', 'Move Garden.md again.'])
  const failureRow = moreInfoWindow.getByRole('list', { name: 'What Happened' }).getByRole('listitem').last()
  await expect(failureRow.getByRole('img', { name: 'Error' })).toBeVisible()
  await expect(failureRow).toContainText('A note named “Garden” is already there.')
  await expect(failureRow.locator('.papeliz-notice-window-short-log-failure-code')).toHaveText('name-taken')
  await expect(moreInfoWindow.locator('.papeliz-notice-window-foot')).toHaveCount(0)

  await page.keyboard.press('Escape')
  await expect(moreInfoWindow).toHaveCount(0)
})

test('Settings › Logs lists the notices by day, filters errors, and opens each one’s window inside the gear', async ({ page }) => {
  await openBrowserVaultWithTwoGardenNotes(page, 'Logs Vault')
  await runWorkspaceStoreAction(page, 'move-garden-into-projects')
  await runWorkspaceStoreAction(page, 'trash-garden')

  await page.getByRole('button', { name: 'Settings', exact: true }).first().click()
  await page.getByRole('button', { name: 'Logs', exact: true }).click()
  const todaySection = page.getByRole('region', { name: 'Today' })
  await expect(todaySection.getByRole('button')).toHaveText([/Your Note Was Moved to the TrashGarden\.md\d{2}:\d{2}/, /Couldn’t Move Your NoteGarden\.md\d{2}:\d{2}/])
  await expect(page.getByRole('button', { name: 'Copy log' })).toBeVisible()
  const logDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download log' }).click()
  expect((await logDownloadPromise).suggestedFilename()).toMatch(/^papeliz-log-\d{4}-\d{2}-\d{2}\.txt$/)

  await page.getByRole('tab', { name: 'Errors' }).click()
  await expect(todaySection.getByRole('button')).toHaveText([/Couldn’t Move Your Note/])
  await todaySection.getByRole('button', { name: /Couldn’t Move Your Note/ }).click()
  const moreInfoWindow = page.getByRole('dialog', { name: 'Couldn’t Move Your Note' })
  await expect(moreInfoWindow).toBeVisible()
  // A click inside the window is inside the gear: the gear stays open behind it.
  await moreInfoWindow.getByRole('button', { name: 'Show More' }).click()
  await expect(moreInfoWindow.getByRole('table', { name: 'This issue’s log' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(moreInfoWindow).toHaveCount(0)
  await expect(todaySection).toBeVisible()

  await page.getByRole('tab', { name: 'All' }).click()
  await page.getByRole('button', { name: 'Clear Log' }).click()
  await expect(page.getByText('No notices in the last 30 days.')).toBeVisible()
})

test('with reduced motion, the notice, its window and Show More change at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openBrowserVaultWithTwoGardenNotes(page, 'Calm Notice Vault')
  await runWorkspaceStoreAction(page, 'trash-garden')
  await page.getByRole('status').filter({ hasText: 'Moved Garden.md to the trash.' }).getByRole('button', { name: 'More Info' }).click()
  const moreInfoWindow = page.getByRole('dialog', { name: 'Your Note Was Moved to the Trash' })
  await moreInfoWindow.getByRole('button', { name: 'Show More' }).click()
  const runningAnimations = await page.evaluate(() =>
    document
      .getAnimations()
      .filter((runningAnimation) => runningAnimation.playState === 'running' && (runningAnimation.effect?.getComputedTiming().duration ?? 0) !== 0)
      .map((runningAnimation) => `${(runningAnimation as CSSAnimation).animationName ?? 'script'} on ${((runningAnimation.effect as KeyframeEffect | null)?.target as Element | null)?.className ?? ''}`),
  )
  expect(runningAnimations).toEqual([])
  await moreInfoWindow.getByRole('button', { name: 'Close' }).click()
  await expect(moreInfoWindow).toHaveCount(0)
})
