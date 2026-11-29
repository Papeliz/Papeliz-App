import { expect, test, type Locator, type Page } from '@playwright/test'

// The start card's folder and storage problems, held through the eye previewer (development builds only): no action is
// badged, and a press that can't run shows its error in the right-hand panel that's showing, in place of the panel's
// content and under the panel's own name: what's wrong, how to fix it, Cancel at the left and the state's action at the
// right. Nothing floats over the card and there's no close button. Cancel brings the panel's content back as it was.
// The options are bullets, and a computer's browser ends them with Download the Desktop App wherever it would help; a
// phone's browser suggests no computer browser and offers the phone app only where it fixes the problem.

async function holdStartCardState(page: Page, previewerState: string) {
  await page.evaluate(async (heldPreviewerState) => {
    const { holdPapelizWorkspaceEyePreviewerState } = await import('/src/modules/workspace/papeliz-workspace-eye-previewer.ts')
    await holdPapelizWorkspaceEyePreviewerState(heldPreviewerState)
  }, previewerState)
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
}

const findStartCardAction = (page: Page, actionTitle: string) => page.getByRole('region', { name: 'Start' }).getByRole('button', { name: new RegExp(`^${actionTitle}`) })
const findPanelError = (page: Page) => page.locator('[data-papeliz-start-card-error-kind]')
const findNoticeMoreInfoButtons = (page: Page) => page.locator('[data-papeliz-workspace-notice-stack]').getByRole('button', { name: 'More Info' })

// The error under the panel's name, its options as bullets, Cancel left of its action, and no window or close button
// anywhere. In a computer's browser the options end with the Desktop App's download page, opened in a new tab, except
// for a gone folder, which no app brings back.
async function expectPanelError(
  page: Page,
  { panelTitle, errorTitle, actionLabel, isDesktopAppOffered = true }: { panelTitle: string; errorTitle: string; actionLabel: string | null; isDesktopAppOffered?: boolean },
): Promise<Locator> {
  const panelError = findPanelError(page)
  await expect(panelError).toBeVisible()
  await expect(panelError.getByRole('heading', { level: 2 })).toHaveText(panelTitle)
  await expect(panelError.getByRole('heading', { level: 3 })).toHaveText(errorTitle)
  await expect(panelError.getByRole('heading', { name: 'Choose One of These Options', exact: true })).toBeVisible()
  const panelErrorOptionList = panelError.getByRole('list')
  await expect(panelErrorOptionList).toHaveCSS('list-style-type', 'disc')
  const desktopAppDownloadLink = panelError.getByRole('link', { name: 'Download the Desktop App', exact: true })
  if (isDesktopAppOffered) {
    await expect(desktopAppDownloadLink).toHaveAttribute('href', 'https://papeliz.com/download')
    await expect(desktopAppDownloadLink).toHaveAttribute('target', '_blank')
    await expect(panelErrorOptionList.getByRole('listitem').last()).toHaveText('Download the Desktop App')
  } else {
    await expect(panelError.getByRole('link')).toHaveCount(0)
  }
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(panelError.getByRole('button', { name: 'Close', exact: true })).toHaveCount(0)
  const cancelButton = panelError.getByRole('button', { name: 'Cancel', exact: true })
  await expect(cancelButton).toBeVisible()
  if (actionLabel === null) {
    await expect(panelError.getByRole('button')).toHaveCount(1)
  } else {
    const cancelBox = (await cancelButton.boundingBox())!
    const actionBox = (await panelError.getByRole('button', { name: actionLabel, exact: true }).boundingBox())!
    expect(cancelBox.x + cancelBox.width).toBeLessThan(actionBox.x)
  }
  // The panel shows the error alone: its own content waits, hidden.
  await expect(page.getByRole('region', { name: panelTitle })).toHaveCount(1)
  return panelError
}

test.use({ viewport: { width: 1280, height: 800 } })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Start' })).toBeVisible()
})

test('no start card action is badged, and Open Vault that can’t run here shows its error in Recent Vaults', async ({ page }) => {
  const folderProblems = [
    { previewerState: 'start-folder-access-unsupported', errorTitle: 'Folder Access Unavailable', actionLabel: 'New Vault' },
    { previewerState: 'start-folder-access-writes-blocked', errorTitle: 'Folder Saving Unavailable', actionLabel: 'New Vault' },
    { previewerState: 'start-folder-access-chooser-unavailable', errorTitle: 'Folder Window Didn’t Open', actionLabel: 'Try Again' },
  ]
  for (const { previewerState, errorTitle, actionLabel } of folderProblems) {
    await holdStartCardState(page, previewerState)
    await expect(page.getByText('Off in this browser')).toHaveCount(0)
    await expect(findStartCardAction(page, 'New Vault')).not.toHaveAttribute('aria-disabled', 'true')
    await expect(findStartCardAction(page, 'Open Vault')).toContainText('Use notes you have.')
    await findStartCardAction(page, 'Open Vault').click()
    const panelError = await expectPanelError(page, { panelTitle: 'Recent Vaults', errorTitle, actionLabel })
    await expect(page.getByText('No Vaults Yet')).toBeHidden()
    await panelError.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(findPanelError(page)).toHaveCount(0)
    await expect(page.getByText('No Vaults Yet')).toBeVisible()
    // No red notice in the corner in its place.
    await expect(findNoticeMoreInfoButtons(page)).toHaveCount(0)
  }
})

test('Folder Access Unavailable’s New Vault opens New Vault’s form, kept in this browser', async ({ page }) => {
  await holdStartCardState(page, 'start-folder-access-unsupported')
  await findStartCardAction(page, 'Open Vault').click()
  await expectPanelError(page, { panelTitle: 'Recent Vaults', errorTitle: 'Folder Access Unavailable', actionLabel: 'New Vault' })
  await findPanelError(page).getByRole('button', { name: 'New Vault', exact: true }).click()
  await expect(findPanelError(page)).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'New Vault' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'New Vault' }).getByText('Browser Storage', { exact: true })).toBeVisible()
})

test('the error shows in the panel showing, and a press in the sidebar takes it away', async ({ page }) => {
  await holdStartCardState(page, 'start-folder-access-unsupported')
  await findStartCardAction(page, 'New Vault').click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  await newVaultForm.getByLabel('Vault Name').fill('Field Notes')
  // Open Vault, pressed while New Vault's form shows: the error takes the form's place, under New Vault's name.
  await findStartCardAction(page, 'Open Vault').click()
  await expectPanelError(page, { panelTitle: 'New Vault', errorTitle: 'Folder Access Unavailable', actionLabel: 'New Vault' })
  // Cancel brings the form back as it was left.
  await findPanelError(page).getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(newVaultForm.getByLabel('Vault Name')).toHaveValue('Field Notes')
  // Shown again, the error gives way to Recent Vaults when that's pressed.
  await findStartCardAction(page, 'Open Vault').click()
  await expect(findPanelError(page)).toBeVisible()
  await findStartCardAction(page, 'Recent Vaults').click()
  await expect(findPanelError(page)).toHaveCount(0)
  await expect(page.getByText('No Vaults Yet')).toBeVisible()
})

test('after the folder window wouldn’t open, Try Again turns opening folders back on', async ({ page }) => {
  await holdStartCardState(page, 'start-folder-access-chooser-unavailable')
  await findStartCardAction(page, 'Open Vault').click()
  await expectPanelError(page, { panelTitle: 'Recent Vaults', errorTitle: 'Folder Window Didn’t Open', actionLabel: 'Try Again' })
  await findPanelError(page).getByRole('button', { name: 'Try Again', exact: true }).click()
  await expect(findPanelError(page)).toHaveCount(0)
  // Folders open again: in a preview, Open Vault now only says it's a preview.
  await findStartCardAction(page, 'Open Vault').click()
  await expect(page.locator('[data-papeliz-workspace-notice-stack]')).toContainText('This is a preview, so no changes were made.')
  await expect(findPanelError(page)).toHaveCount(0)
})

test('where nothing can keep a vault, New Vault and Open Vault show Vault Storage Unavailable, which Esc and Cancel take away', async ({ page }) => {
  await holdStartCardState(page, 'start-no-vault-storage')
  await expect(page.getByText('Off in this browser')).toHaveCount(0)
  await findStartCardAction(page, 'New Vault').click()
  await expectPanelError(page, { panelTitle: 'Recent Vaults', errorTitle: 'Vault Storage Unavailable', actionLabel: 'Try Sample' })
  await page.keyboard.press('Escape')
  await expect(findPanelError(page)).toHaveCount(0)
  await findStartCardAction(page, 'Open Vault').click()
  await expectPanelError(page, { panelTitle: 'Recent Vaults', errorTitle: 'Vault Storage Unavailable', actionLabel: 'Try Sample' })
  await findPanelError(page).getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(findPanelError(page)).toHaveCount(0)
})

test('with browser storage off, New Vault’s form keeps Browser Storage, whose error takes the form’s place until Cancel', async ({ page }) => {
  await holdStartCardState(page, 'start-browser-storage-off')
  await findStartCardAction(page, 'New Vault').click()
  const newVaultForm = page.getByRole('region', { name: 'New Vault' })
  await newVaultForm.getByLabel('Vault Name').fill('Journal')
  await expect(newVaultForm.getByRole('radio', { name: /^Folder Storage/ })).toBeChecked()
  await newVaultForm.getByText('Browser Storage', { exact: true }).click()
  await expectPanelError(page, { panelTitle: 'New Vault', errorTitle: 'Browser Storage Unavailable', actionLabel: 'Use Folder Storage' })
  await findPanelError(page).getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(newVaultForm.getByLabel('Vault Name')).toHaveValue('Journal')
  await newVaultForm.getByText('Browser Storage', { exact: true }).click()
  await findPanelError(page).getByRole('button', { name: 'Use Folder Storage', exact: true }).click()
  await expect(findPanelError(page)).toHaveCount(0)
  await expect(newVaultForm.getByRole('radio', { name: /^Folder Storage/ })).toBeChecked()
  await expect(newVaultForm.getByRole('radio', { name: /^Browser Storage/ })).not.toBeChecked()
})

test('each error state shows its error in the panel', async ({ page }) => {
  const panelErrorStates = [
    { previewerState: 'start-folder-access-unsupported-panel-error', panelTitle: 'Recent Vaults', errorTitle: 'Folder Access Unavailable', actionLabel: 'New Vault' },
    { previewerState: 'start-folder-access-writes-blocked-panel-error', panelTitle: 'Recent Vaults', errorTitle: 'Folder Saving Unavailable', actionLabel: 'New Vault' },
    { previewerState: 'start-folder-access-chooser-unavailable-panel-error', panelTitle: 'Recent Vaults', errorTitle: 'Folder Window Didn’t Open', actionLabel: 'Try Again' },
    { previewerState: 'start-open-vault-permission-refused', panelTitle: 'Recent Vaults', errorTitle: 'Folder Permission Required', actionLabel: 'Try Again' },
    { previewerState: 'start-open-vault-folder-gone', panelTitle: 'Recent Vaults', errorTitle: 'Vault Folder Not Found', actionLabel: 'Open Vault', isDesktopAppOffered: false },
    { previewerState: 'start-browser-storage-off-panel-error', panelTitle: 'New Vault', errorTitle: 'Browser Storage Unavailable', actionLabel: 'Use Folder Storage' },
    { previewerState: 'start-no-vault-storage-panel-error', panelTitle: 'Recent Vaults', errorTitle: 'Vault Storage Unavailable', actionLabel: 'Try Sample' },
  ]
  for (const { previewerState, panelTitle, errorTitle, actionLabel, isDesktopAppOffered } of panelErrorStates) {
    await holdStartCardState(page, previewerState)
    const panelError = await expectPanelError(page, { panelTitle, errorTitle, actionLabel, isDesktopAppOffered })
    // The name shows highlighted, without its quotation marks.
    if (previewerState === 'start-open-vault-folder-gone') {
      await expect(panelError.getByText('couldn’t be found because it was moved, renamed or deleted.')).toHaveText(
        'Garden journal couldn’t be found because it was moved, renamed or deleted.',
      )
      await expect(panelError.locator('.papeliz-name-highlight').first()).toHaveText('Garden journal')
    }
    await panelError.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(findPanelError(page)).toHaveCount(0)
    if (panelTitle === 'New Vault') await expect(page.getByRole('region', { name: 'New Vault' })).toBeVisible()
  }
})

// A phone's browser opens no folder, so it suggests no other browser, and offers the phone app only where the browser
// won't store a vault, which the app does: on Android, its download page; on iPhone, which has none yet, no link.
const phoneBrowsers = [
  {
    phoneBrowserName: 'an Android browser',
    phoneBrowserUserAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    phoneAppDownloadPageUrl: 'https://papeliz.com/download/android/stable/',
  },
  {
    phoneBrowserName: 'an iPhone browser',
    phoneBrowserUserAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    phoneAppDownloadPageUrl: null,
  },
]
for (const { phoneBrowserName, phoneBrowserUserAgent, phoneAppDownloadPageUrl } of phoneBrowsers) {
  test.describe(`in ${phoneBrowserName}`, () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, userAgent: phoneBrowserUserAgent })

    test('the errors suggest no computer browser, and offer the phone app only where the browser won’t store a vault', async ({ page }) => {
      await holdStartCardState(page, 'start-folder-access-unsupported')
      await findStartCardAction(page, 'Open Vault').click()
      const folderAccessPanelError = findPanelError(page)
      await expect(folderAccessPanelError.getByRole('heading', { level: 3 })).toHaveText('Folder Access Unavailable')
      await expect(folderAccessPanelError.getByRole('list').getByRole('listitem')).toHaveText(['Select New Vault to Create a Vault in Browser Storage.'])
      await expect(folderAccessPanelError.getByRole('link')).toHaveCount(0)
      await folderAccessPanelError.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(findPanelError(page)).toHaveCount(0)

      await holdStartCardState(page, 'start-no-vault-storage')
      await findStartCardAction(page, 'New Vault').click()
      const vaultStoragePanelError = findPanelError(page)
      await expect(vaultStoragePanelError.getByRole('heading', { level: 3 })).toHaveText('Vault Storage Unavailable')
      const vaultStorageOptions = ['Use a regular browser window instead of private browsing.', 'Allow Papeliz to store data in your browser settings.']
      await expect(vaultStoragePanelError.getByRole('list').getByRole('listitem')).toHaveText(
        phoneAppDownloadPageUrl === null ? vaultStorageOptions : [...vaultStorageOptions, 'Download the App'],
      )
      await expect(vaultStoragePanelError.getByRole('link', { name: 'Download the Desktop App' })).toHaveCount(0)
      if (phoneAppDownloadPageUrl === null) {
        await expect(vaultStoragePanelError.getByRole('link')).toHaveCount(0)
      } else {
        const phoneAppDownloadLink = vaultStoragePanelError.getByRole('link', { name: 'Download the App', exact: true })
        await expect(phoneAppDownloadLink).toHaveAttribute('href', phoneAppDownloadPageUrl)
        await expect(phoneAppDownloadLink).toHaveAttribute('target', '_blank')
      }
      const cancelButton = vaultStoragePanelError.getByRole('button', { name: 'Cancel', exact: true })
      const trySampleButton = vaultStoragePanelError.getByRole('button', { name: 'Try Sample', exact: true })
      expect((await cancelButton.boundingBox())!.x).toBeLessThan((await trySampleButton.boundingBox())!.x)
    })
  })
}

// The eye previewer names each error state by the error's own title, and the start card shows that error when it's
// picked.
test('the previewer’s Folders group names each error by its title', async ({ page }) => {
  await page.getByRole('button', { name: 'Preview States', exact: true }).click()
  const previewStatesMenu = page.getByRole('menu', { name: 'Preview States' })
  await previewStatesMenu.getByRole('menuitem', { name: /^Start Screen \d/ }).click()
  await previewStatesMenu.getByRole('menuitem', { name: /^Folders \d/ }).click()
  const errorStateNames = [
    'Folder Access Unavailable · Error',
    'Folder Saving Unavailable · Error',
    'Folder Window Didn’t Open · Error',
    'Open Vault · Folder Permission Required',
    'Open Vault · Vault Folder Not Found',
    'Browser Storage Unavailable · Error',
    'Vault Storage Unavailable · Error',
  ]
  for (const errorStateName of errorStateNames) await expect(previewStatesMenu.getByRole('menuitemradio', { name: errorStateName, exact: true })).toBeVisible()
  for (const oldErrorStateName of [/^No Folder Access · Error$/, /Permission Refused/, /Folder Gone/, /^Nowhere to Keep a Vault · Error$/, /^Browser Storage Off · Error$/]) {
    await expect(previewStatesMenu.getByRole('menuitemradio', { name: oldErrorStateName })).toHaveCount(0)
  }
  await previewStatesMenu.getByRole('menuitemradio', { name: 'Vault Storage Unavailable · Error', exact: true }).click()
  await expect(findPanelError(page).getByRole('heading', { level: 3 })).toHaveText('Vault Storage Unavailable')
})

test('a held state’s notice shows once', async ({ page }) => {
  await holdStartCardState(page, 'start-hidden-vault-deleted')
  const noticeStack = page.locator('[data-papeliz-workspace-notice-stack]')
  // The name shows highlighted, without its quotation marks.
  await expect(noticeStack).toContainText('Deleted Old drafts successfully.')
  // React's development checks run the start card's effects twice; the notice still shows once.
  await page.waitForTimeout(300)
  await expect(findNoticeMoreInfoButtons(page)).toHaveCount(1)
})
