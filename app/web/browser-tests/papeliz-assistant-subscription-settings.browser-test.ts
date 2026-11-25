import { expect, test, type Page, type Route } from '@playwright/test'

// Settings › AI Provider for subscriptions. In the web app: Add Provider's list keeps API Key first, and
// its Subscription side points to the desktop app. In the desktop build (`msedge-desktop`, whose native
// side is a stand-in that answers each program's checks with a recorded status and starts nothing,
// browser-tests/papeliz-desktop-platform-browser-test-entry.ts): Subscription first, each program's
// checks and status card, Add Provider once the program is ready, and the gear's Advanced. Any request
// that would leave this computer is refused.

const isPapelizDesktopBrowserTestProject = (testProjectName: string) => testProjectName === 'msedge-desktop'

async function refuseOutsideRequests(page: Page): Promise<string[]> {
  const refusedOutsideRequestUrls: string[] = []
  await page.route('**/*', async (route: Route) => {
    const requestUrl = new URL(route.request().url())
    if (requestUrl.hostname === '127.0.0.1' || requestUrl.hostname === 'localhost') return route.continue()
    refusedOutsideRequestUrls.push(requestUrl.href)
    return route.abort('blockedbyclient')
  })
  return refusedOutsideRequestUrls
}

// The sample vault with the assistant open, then Settings on AI Provider through Choose a Provider.
async function openAssistantProviderSettings(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  const assistantComposer = page.getByRole('textbox', { name: 'Message the assistant' })
  const assistantPanelButton = page.getByRole('button', { name: 'AI Assistant', exact: true })
  await expect(assistantPanelButton).toBeVisible()
  if (!(await assistantComposer.isVisible())) await assistantPanelButton.click()
  await page.getByRole('button', { name: 'Choose a Provider' }).first().click()
  const settingsPanel = page.getByRole('dialog', { name: 'Settings' })
  await expect(settingsPanel.getByRole('heading', { name: 'Saved Providers' })).toBeVisible()
  return settingsPanel
}

test('the web app’s Add Provider keeps API Key first, and its Subscription side points to the desktop app', async ({ page }, testInfo) => {
  test.skip(isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The web app’s list only.')
  const refusedOutsideRequestUrls = await refuseOutsideRequests(page)
  const settingsPanel = await openAssistantProviderSettings(page)
  await settingsPanel.getByRole('button', { name: 'Add Provider', exact: true }).click()
  const addProviderDialog = page.getByRole('dialog', { name: 'Add Provider' })
  await expect(addProviderDialog.getByRole('button', { name: /^Provider Meta Model API/ })).toBeVisible()

  await addProviderDialog.getByRole('button', { name: /^Provider / }).click()
  const providerKindSwitch = addProviderDialog.getByRole('group', { name: 'Kind of Provider' })
  await expect(providerKindSwitch.getByRole('button', { name: 'API Key' })).toHaveAttribute('aria-pressed', 'true')
  await expect(addProviderDialog.getByRole('option', { name: /^Meta Model API/ })).toBeVisible()

  // Subscription: no list to pick from, only the pointer to the desktop app.
  await providerKindSwitch.getByRole('button', { name: 'Subscription' }).click()
  await expect(providerKindSwitch.getByRole('button', { name: 'Subscription' })).toHaveAttribute('aria-pressed', 'true')
  await expect(addProviderDialog.getByRole('listbox', { name: 'Providers' })).toBeHidden()
  await expect(addProviderDialog.getByText('Subscriptions run in the desktop app, because they need the provider’s program on your computer.')).toBeVisible()
  await expect(addProviderDialog.getByRole('list', { name: 'Subscriptions in the desktop app' }).getByRole('listitem')).toHaveCount(4)
  await expect(addProviderDialog.getByRole('link', { name: 'Download the App' })).toHaveAttribute('href', 'https://papeliz.com/download')

  // Esc goes back from the list to the provider chosen before, and the modal stays open.
  await page.keyboard.press('Escape')
  await expect(providerKindSwitch).toBeHidden()
  await expect(addProviderDialog).toBeVisible()
  await expect(addProviderDialog.getByLabel(/^API Key/)).toBeVisible()

  // Back on API Key, the providers list as before.
  await addProviderDialog.getByRole('button', { name: /^Provider / }).click()
  await expect(providerKindSwitch.getByRole('button', { name: 'API Key' })).toHaveAttribute('aria-pressed', 'true')
  await addProviderDialog.getByRole('option', { name: /^OpenAI/ }).click()
  await expect(addProviderDialog.getByRole('button', { name: /^Provider OpenAI/ })).toBeVisible()
  expect(refusedOutsideRequestUrls.filter((refusedRequestUrl) => !refusedRequestUrl.startsWith('https://fonts.'))).toEqual([])
})

test('the desktop app’s Add Provider opens on Subscription: a ready program is added, and one not signed in shows its own sign-in command', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The desktop build only.')
  await refuseOutsideRequests(page)
  const settingsPanel = await openAssistantProviderSettings(page)
  await expect(settingsPanel.getByText('No providers yet. Add a plan you already pay for, or your own API key.')).toBeVisible()
  await settingsPanel.getByRole('button', { name: 'Add Provider', exact: true }).click()
  const addProviderDialog = page.getByRole('dialog', { name: 'Add Provider' })

  // The list is in the dialog itself, Subscription first, with the programs Papeliz drives and the two
  // not supported yet, and the cursor in the search.
  const providerKindSwitch = addProviderDialog.getByRole('group', { name: 'Kind of Provider' })
  await expect(providerKindSwitch.getByRole('button', { name: 'Subscription' })).toHaveAttribute('aria-pressed', 'true')
  await expect(addProviderDialog.getByRole('combobox', { name: 'Search Providers' })).toBeFocused()
  await expect(addProviderDialog.getByRole('button', { name: /^Provider / })).toHaveCount(0)
  await expect(addProviderDialog.getByRole('option', { name: /^Grok Build/ })).toHaveAttribute('aria-disabled', 'true')
  await expect(addProviderDialog.getByRole('option', { name: /^OpenCode/ })).toHaveAttribute('aria-disabled', 'true')
  await expect(addProviderDialog.getByRole('button', { name: 'Add Provider', exact: true })).toBeDisabled()

  // Muse Code by keyboard, not signed in: the Sign-in check stops it, with Muse Code's own command to copy.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(addProviderDialog.getByRole('button', { name: /^Provider Muse Code Subscription/ })).toBeVisible()
  await expect(addProviderDialog.getByText('Sign in to Muse Code')).toBeVisible()
  await expect(addProviderDialog.getByLabel('Muse Code\'s sign-in command')).toHaveText('muse login')
  await expect(addProviderDialog.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ hasText: 'Sign-in' })).toContainText('not signed in')
  await expect(addProviderDialog.getByRole('button', { name: 'Add Provider', exact: true })).toBeDisabled()

  // Change goes back to the list; Esc there goes back to Muse Code. Then Codex, ready: its plan and
  // version, every check passed, and Add Provider saves it.
  await addProviderDialog.getByRole('button', { name: /^Provider / }).click()
  await expect(addProviderDialog.getByRole('combobox', { name: 'Search Providers' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(addProviderDialog.getByText('Sign in to Muse Code')).toBeVisible()
  await addProviderDialog.getByRole('button', { name: /^Provider / }).click()
  await addProviderDialog.getByRole('option', { name: /^Codex/ }).click()
  await expect(addProviderDialog.getByText('Codex is ready')).toBeVisible()
  await expect(addProviderDialog.getByText('Codex runs on this computer and keeps its own copy of each chat here.')).toBeVisible()
  await expect(addProviderDialog.getByRole('button', { name: /^Checks/ })).toContainText('5 passed')
  await addProviderDialog.getByRole('button', { name: 'Add Provider', exact: true }).click()
  await expect(addProviderDialog).toBeHidden()

  const savedProvidersList = settingsPanel.getByRole('list', { name: 'Saved Providers' })
  await expect(savedProvidersList.getByRole('listitem').filter({ hasText: 'Codex' })).toContainText('Subscription · Plus · 1 model on')

  // Its gear: Checks folded, and Advanced with the found location, the profile folder, the version
  // with Codex's own update command, and the overrides.
  await savedProvidersList.getByRole('button', { name: 'Codex Settings' }).click()
  const codexDialog = page.getByRole('dialog', { name: 'Codex' })
  await expect(codexDialog.getByRole('button', { name: /^Checks/ })).toHaveAttribute('aria-expanded', 'false')
  await codexDialog.getByRole('button', { name: /^Advanced/ }).click()
  await expect(codexDialog.getByText('Found', { exact: true })).toBeVisible()
  await expect(codexDialog.getByText('Codex\'s own default')).toBeVisible()
  await codexDialog.getByRole('button', { name: 'Update Codex' }).click()
  await expect(codexDialog.getByLabel('Codex\'s update command')).toHaveText('npm install -g @openai/codex@latest')
  await codexDialog.getByRole('button', { name: 'Choose Location' }).click()
  await expect(codexDialog.getByText('Your location', { exact: true })).toBeVisible()
  await expect(codexDialog.getByRole('button', { name: 'Use Found Location' })).toBeVisible()

  // The profile folder comes from the native side's own folder dialog, which keeps the pick, and the
  // checks run with it. Use Default sends no folder at all.
  const readLastStatusReadProfileFolderPath = () =>
    page.evaluate(() => window.papelizBrowserTestDesktopSubscriptions?.subscriptionStatusReads?.at(-1)?.subscriptionProgramSettings.programProfileFolderPath)
  await codexDialog.getByRole('button', { name: 'Choose Folder' }).click()
  await expect(codexDialog.getByText('D:\\Test Profiles\\codex-second', { exact: true })).toBeVisible()
  await expect.poll(readLastStatusReadProfileFolderPath).toBe('D:\\Test Profiles\\codex-second')
  await codexDialog.getByRole('button', { name: 'Use Default' }).click()
  await expect(codexDialog.getByText('Codex\'s own default')).toBeVisible()
  await expect.poll(readLastStatusReadProfileFolderPath).toBeNull()
  await codexDialog.getByRole('button', { name: 'Choose Folder' }).click()
  await expect(codexDialog.getByText('D:\\Test Profiles\\codex-second', { exact: true })).toBeVisible()

  await codexDialog.getByRole('textbox', { name: /^Answer Time Limit/ }).fill('0')
  await expect(codexDialog.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await codexDialog.getByRole('textbox', { name: /^Answer Time Limit/ }).fill('180')
  await codexDialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(codexDialog).toBeHidden()

  // Saved with the picked folder: the gear opens on it.
  await savedProvidersList.getByRole('button', { name: 'Codex Settings' }).click()
  await codexDialog.getByRole('button', { name: /^Advanced/ }).click()
  await expect(codexDialog.getByText('D:\\Test Profiles\\codex-second', { exact: true })).toBeVisible()
})

test('a long program path in Checks wraps only after a folder separator, never inside a name', { tag: '@papeliz-desktop-app' }, async ({ page }, testInfo) => {
  test.skip(!isPapelizDesktopBrowserTestProject(testInfo.project.name), 'The desktop build only.')
  const longProgramFilePath = 'C:\\Users\\papeliz-test-person\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\vendor\\x86_64-pc-windows-msvc\\codex\\codex.exe'
  await page.addInitScript((recordedProgramFilePath) => {
    window.papelizBrowserTestDesktopSubscriptions = {
      subscriptionProgramStatusesByProgramId: {
        codex: {
          subscriptionProgramId: 'codex',
          foundProgramFilePath: recordedProgramFilePath,
          programVersion: '0.162.1',
          programVersionSupported: true,
          signInState: 'signed-in',
          signedInPlanName: 'Plus',
          signInCommandText: 'codex login',
          updateCommandText: 'npm install -g @openai/codex@latest',
          subscriptionCheckResults: [
            { subscriptionCheckName: 'find-program', subscriptionCheckOutcome: 'passed', subscriptionCheckDetail: recordedProgramFilePath },
            { subscriptionCheckName: 'version', subscriptionCheckOutcome: 'passed', subscriptionCheckDetail: '0.162.1, tested 0.162' },
            { subscriptionCheckName: 'sign-in', subscriptionCheckOutcome: 'passed', subscriptionCheckDetail: 'Plus' },
          ],
        },
      },
    }
  }, longProgramFilePath)
  await refuseOutsideRequests(page)
  const settingsPanel = await openAssistantProviderSettings(page)
  await settingsPanel.getByRole('button', { name: 'Add Provider', exact: true }).click()
  const addProviderDialog = page.getByRole('dialog', { name: 'Add Provider' })
  await addProviderDialog.getByRole('option', { name: /^Codex/ }).click()
  const programCheckRow = addProviderDialog.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ hasText: 'Program' })
  const programPathText = programCheckRow.getByText(longProgramFilePath, { exact: true })
  await expect(programPathText).toBeVisible()

  // The text of each line the path takes, read from where its letters land.
  const programPathLineTexts = await programPathText.evaluate((programPathElement) => {
    const programPathLineTextsByTop = new Map<number, string>()
    const programPathTextWalker = document.createTreeWalker(programPathElement, NodeFilter.SHOW_TEXT)
    for (let programPathTextNode = programPathTextWalker.nextNode(); programPathTextNode !== null; programPathTextNode = programPathTextWalker.nextNode()) {
      const programPathNodeText = programPathTextNode.textContent ?? ''
      for (let programPathCharacterIndex = 0; programPathCharacterIndex < programPathNodeText.length; programPathCharacterIndex += 1) {
        const programPathCharacterRange = document.createRange()
        programPathCharacterRange.setStart(programPathTextNode, programPathCharacterIndex)
        programPathCharacterRange.setEnd(programPathTextNode, programPathCharacterIndex + 1)
        const programPathCharacterTop = Math.round(programPathCharacterRange.getBoundingClientRect().top)
        programPathLineTextsByTop.set(programPathCharacterTop, (programPathLineTextsByTop.get(programPathCharacterTop) ?? '') + programPathNodeText[programPathCharacterIndex])
      }
    }
    return [...programPathLineTextsByTop.entries()].sort(([firstLineTop], [secondLineTop]) => firstLineTop - secondLineTop).map(([, programPathLineText]) => programPathLineText)
  })
  expect(programPathLineTexts.length).toBeGreaterThan(1)
  expect(programPathLineTexts.join('')).toBe(longProgramFilePath)
  for (const programPathLineText of programPathLineTexts.slice(0, -1)) expect(programPathLineText.endsWith('\\')).toBe(true)
})
