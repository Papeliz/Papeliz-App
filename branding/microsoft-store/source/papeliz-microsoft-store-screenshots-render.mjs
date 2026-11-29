// Renders the Microsoft Store screenshots of Papeliz for Windows into branding/microsoft-store/screenshots/: eight
// 3840 x 2160 pictures of the app's own screens, each a 1600 x 900 window at a device scale factor of 2.4.
//
// The app is built the way Papeliz for Windows builds it, so its window buttons and desktop words show, with the native
// side the browser tests use (app/web/browser-tests/papeliz-desktop-platform-browser-test-entry.ts) in place of
// Tauri's: its disk is kept in memory and holds the vaults in source/papeliz-microsoft-store-screenshot-vaults/, one
// folder per vault. It is a production build, so no developer tool is in it; the build is checked for the eye previewer
// before any picture is taken. The build lands in branding/microsoft-store/build/ (Git ignores build folders), is
// served on this computer and opened in headless Edge, one fresh browser profile per picture.
//
// The AI Assistant's provider is played here: a Custom provider at a made-up address, whose every call is answered with
// the short replies below, while any other request that would leave this computer is refused. No key, no provider and
// no outside network is used.
//
// Run from the repository root, with the workspace installed (`pnpm install`) and Edge on the machine:
//   node branding/microsoft-store/source/papeliz-microsoft-store-screenshots-render.mjs [--skip-build] [--only <picture>,<picture>] [--port <port>]
// `--only` takes picture names without the prefix and extension, such as `01-md-view-with-outline`. Then strip the new
// pictures with build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs.
import { spawnSync } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const repositoryRoot = process.cwd()
const microsoftStoreBrandingFolder = path.join(repositoryRoot, 'branding', 'microsoft-store')
const storeScreenshotFolder = path.join(microsoftStoreBrandingFolder, 'screenshots')
const storeScreenshotBuildFolder = path.join(microsoftStoreBrandingFolder, 'build')
const storeScreenshotAppBuildFolder = path.join(storeScreenshotBuildFolder, 'app')
const storeScreenshotVaultsFolder = path.join(microsoftStoreBrandingFolder, 'source', 'papeliz-microsoft-store-screenshot-vaults')
const desktopStandInEntryFile = path.join(repositoryRoot, 'app', 'web', 'browser-tests', 'papeliz-desktop-platform-browser-test-entry.ts')
const webAppRequire = createRequire(path.join(repositoryRoot, 'app', 'web', 'package.json'))

const storeScreenshotFileNamePrefix = 'papeliz-microsoft-store-screenshot-'
const storeScreenshotWindowSize = { width: 1600, height: 900 }
const storeScreenshotDeviceScaleFactor = 2.4

function readCommandOptionValue(commandOptionName) {
  const commandOptionIndex = process.argv.indexOf(commandOptionName)
  return commandOptionIndex === -1 ? null : (process.argv[commandOptionIndex + 1] ?? null)
}

const isStoreScreenshotBuildSkipped = process.argv.includes('--skip-build')
const onlyStoreScreenshotNames = readCommandOptionValue('--only')?.split(',') ?? null
const storeScreenshotServerPort = Number(readCommandOptionValue('--port') ?? 14441)
const storeScreenshotAppOrigin = `http://127.0.0.1:${storeScreenshotServerPort}`

// ---------------------------------------------------------------------------------------------------------------------
// The build: the web app as Papeliz for Windows' Stable copy builds it, with the stand-in native side.

function quoteWindowsCommandLineArgument(commandArgument) {
  return /[\s"]/.test(commandArgument) ? `"${commandArgument.replaceAll('"', '\\"')}"` : commandArgument
}

function buildStoreScreenshotApp() {
  const viteBuildArguments = ['--filter', '@papeliz/webapp', 'exec', 'vite', 'build', '--outDir', storeScreenshotAppBuildFolder, '--emptyOutDir']
  const viteBuildEnvironment = { ...process.env, PAPELIZ_WEBAPP_DESKTOP_PLATFORM_ENTRY: desktopStandInEntryFile, VITE_PAPELIZ_RELEASE_CHANNEL: 'stable' }
  // pnpm is a .cmd file on Windows, which only a shell starts, so it gets one quoted command line there.
  const viteBuildResult =
    process.platform === 'win32'
      ? spawnSync(['pnpm', ...viteBuildArguments].map(quoteWindowsCommandLineArgument).join(' '), { cwd: repositoryRoot, stdio: 'inherit', shell: true, env: viteBuildEnvironment })
      : spawnSync('pnpm', viteBuildArguments, { cwd: repositoryRoot, stdio: 'inherit', env: viteBuildEnvironment })
  if (viteBuildResult.status !== 0) throw new Error('The web app build for the store screenshots failed.')
}

async function checkStoreScreenshotBuildHasNoEyePreviewer() {
  const eyePreviewerCheckModuleUrl = pathToFileURL(path.join(repositoryRoot, 'build_tools', 'shared', 'eye-previewer', 'papeliz-check-release-build-has-no-eye-previewer.mjs')).href
  const { stopReleaseBuildUnlessEyePreviewerLeftOut } = await import(eyePreviewerCheckModuleUrl)
  stopReleaseBuildUnlessEyePreviewerLeftOut(storeScreenshotAppBuildFolder, 'The store screenshot build')
}

// ---------------------------------------------------------------------------------------------------------------------
// The server: the build's files at /app/, as the desktop window opens them, and the page for any other address.

const storeScreenshotServedContentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
}

function startStoreScreenshotServer() {
  const storeScreenshotServer = http.createServer((servedRequest, servedResponse) => {
    let servedPath = decodeURIComponent(new URL(servedRequest.url ?? '/', storeScreenshotAppOrigin).pathname)
    if (servedPath.endsWith('/')) servedPath += 'index.html'
    let servedFilePath = path.join(storeScreenshotBuildFolder, servedPath)
    const isServedFileInBuild = servedFilePath.startsWith(storeScreenshotBuildFolder + path.sep) && existsSync(servedFilePath) && statSync(servedFilePath).isFile()
    if (!isServedFileInBuild) servedFilePath = path.join(storeScreenshotAppBuildFolder, 'index.html')
    servedResponse.writeHead(200, { 'content-type': storeScreenshotServedContentTypes[path.extname(servedFilePath)] ?? 'application/octet-stream' })
    createReadStream(servedFilePath).pipe(servedResponse)
  })
  return new Promise((resolveServerStart, rejectServerStart) => {
    storeScreenshotServer.once('error', rejectServerStart)
    storeScreenshotServer.listen(storeScreenshotServerPort, '127.0.0.1', () => resolveServerStart(storeScreenshotServer))
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// The vaults: each folder in source/papeliz-microsoft-store-screenshot-vaults/ is a vault on the stand-in's disk, at
// D:\Notes\<folder name>.

const storeScreenshotVaultParentFolderPath = 'D:\\Notes'
const teamNotesVaultName = 'Team Notes'
// The Recent Vaults list, most recently opened first, with how many hours before the picture each was opened.
const storeScreenshotRecentVaults = [
  { recentVaultName: 'Team Notes', recentVaultOpenedHoursAgo: 2 },
  { recentVaultName: 'Course Notes', recentVaultOpenedHoursAgo: 27 },
  { recentVaultName: 'Home Projects', recentVaultOpenedHoursAgo: 74 },
  { recentVaultName: 'Recipes', recentVaultOpenedHoursAgo: 218 },
]

function joinStoreScreenshotDesktopPath(...desktopPathNames) {
  return desktopPathNames.join('\\')
}

// Every vault's folders and notes, keyed by their absolute paths on the stand-in's disk.
function readStoreScreenshotVaultsDisk() {
  const desktopFolderPaths = [storeScreenshotVaultParentFolderPath]
  const desktopFileTextsByPath = {}
  const readVaultFolder = (vaultSourceFolder, desktopFolderPath) => {
    desktopFolderPaths.push(desktopFolderPath)
    for (const vaultSourceEntry of readdirSync(vaultSourceFolder, { withFileTypes: true })) {
      const vaultSourceEntryPath = path.join(vaultSourceFolder, vaultSourceEntry.name)
      const desktopEntryPath = joinStoreScreenshotDesktopPath(desktopFolderPath, vaultSourceEntry.name)
      if (vaultSourceEntry.isDirectory()) readVaultFolder(vaultSourceEntryPath, desktopEntryPath)
      else desktopFileTextsByPath[desktopEntryPath] = readFileSync(vaultSourceEntryPath, 'utf8').replaceAll('\r\n', '\n')
    }
  }
  for (const vaultFolderName of readdirSync(storeScreenshotVaultsFolder)) {
    readVaultFolder(path.join(storeScreenshotVaultsFolder, vaultFolderName), joinStoreScreenshotDesktopPath(storeScreenshotVaultParentFolderPath, vaultFolderName))
  }
  return { desktopFolderPaths, desktopFileTextsByPath }
}

// ---------------------------------------------------------------------------------------------------------------------
// The AI Assistant's provider, played here.

const playedProviderBaseUrl = 'https://papeliz-store-screenshot-provider.invalid/v1'
const playedProviderApiKey = 'papeliz-store-screenshot-key-not-a-real-key'
const playedProviderModelName = 'notes-model'
const providerConnectionTestMessageText = 'Reply with the single word: ready'
const playedProviderCorsHeaders = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
}

const websiteRelaunchVaultNoteRelativePath = 'Projects/Website relaunch.md'
const weeklySyncVaultNoteRelativePath = 'Meetings/Weekly sync Nov 24.md'

function buildPlayedToolCall(toolCallId, toolName, toolArguments) {
  return { id: toolCallId, type: 'function', function: { name: toolName, arguments: JSON.stringify(toolArguments) } }
}

// Ask: a search and a read, then a short answer that links to the notes it used.
const askQuestionText = 'When does the new website go live, and what is still open?'
const askReplies = [
  {
    content: null,
    tool_calls: [
      buildPlayedToolCall('call_search_go_live', 'searchVaultNotes', { query: 'go live' }),
      buildPlayedToolCall('call_read_relaunch_plan', 'readVaultNote', { vaultNoteRelativePath: websiteRelaunchVaultNoteRelativePath }),
    ],
  },
  {
    content: [
      'The home page goes live on **December 15**, as agreed in [[Weekly sync Nov 24]].',
      '',
      'Still open in [[Website relaunch]]:',
      '',
      '- Draft the new home page',
      '- Rewrite the help pages',
      '- Run the [[Launch checklist]] on launch morning',
    ].join('\n'),
  },
]

// Write: a read of the weekly sync, then a change to the plan, waiting for review.
const writeRequestText = 'Add the redirect task from the weekly sync to the plan.'
const writeReplies = [
  { content: null, tool_calls: [buildPlayedToolCall('call_read_weekly_sync', 'readVaultNote', { vaultNoteRelativePath: weeklySyncVaultNoteRelativePath })] },
  {
    content: null,
    tool_calls: [
      buildPlayedToolCall('call_propose_redirect_task', 'proposeVaultNoteEdit', {
        vaultNoteRelativePath: websiteRelaunchVaultNoteRelativePath,
        edits: [
          { findText: '- [ ] Rewrite the help pages\n', replaceWithText: '- [ ] Rewrite the help pages\n- [ ] Set up redirects for the old blog addresses\n' },
          { findText: '- Do we keep the old blog addresses?\n', replaceWithText: '' },
        ],
        reason: 'Adds the redirect task from the weekly sync, and drops the question it answered.',
      }),
    ],
  },
  { content: 'I proposed adding the redirect task to [[Website relaunch]]. Review the change and accept it if it reads right.' },
]

// Plan: steps to edit before anything is built.
const planRequestText = 'Plan the rewrite of the help pages.'
const planReplies = [
  {
    content: [
      'I read the plan and the weekly sync.',
      '',
      '# Rewrite the help pages',
      '',
      'Goal: Help pages people can search and follow.',
      '',
      '- [ ] List the current help pages in [[Help pages]].',
      '- [ ] Group them into five topics.',
      '- [ ] Rewrite each page in plain words.',
      '- [ ] Link the new pages from [[Website relaunch]].',
    ].join('\n'),
  },
]

const playedReplySequencesByRequestText = [
  { playedRequestText: askQuestionText, playedReplies: askReplies },
  { playedRequestText: writeRequestText, playedReplies: writeReplies },
  { playedRequestText: planRequestText, playedReplies: planReplies },
]

// The reply to a chat request: the user's last message picks the sequence, and the tool results sent since it pick
// the step within it.
function choosePlayedProviderReply(providerRequestMessages) {
  const lastUserMessageIndex = providerRequestMessages.findLastIndex((providerMessage) => providerMessage.role === 'user')
  const lastUserMessageText = JSON.stringify(providerRequestMessages[lastUserMessageIndex]?.content ?? '')
  const playedReplySequence = playedReplySequencesByRequestText.find(({ playedRequestText }) => lastUserMessageText.includes(playedRequestText))
  if (playedReplySequence === undefined) return { content: 'Done.' }
  const assistantTurnsSinceUserMessage = providerRequestMessages.slice(lastUserMessageIndex + 1).filter((providerMessage) => providerMessage.role === 'assistant').length
  return playedReplySequence.playedReplies[Math.min(assistantTurnsSinceUserMessage, playedReplySequence.playedReplies.length - 1)]
}

// Refuses every request that would leave this computer, then answers the played provider's calls.
async function playStoreScreenshotProvider(storeScreenshotPage, refusedOutsideRequestUrls) {
  await storeScreenshotPage.route('**/*', (outsideRoute) => {
    const outsideRequestUrl = new URL(outsideRoute.request().url())
    if (outsideRequestUrl.hostname === '127.0.0.1' || outsideRequestUrl.protocol === 'data:' || outsideRequestUrl.protocol === 'blob:') return outsideRoute.continue()
    refusedOutsideRequestUrls.push(outsideRequestUrl.href)
    return outsideRoute.abort('blockedbyclient')
  })
  await storeScreenshotPage.route(`${playedProviderBaseUrl}/**`, (providerRoute) => {
    const providerRequest = providerRoute.request()
    if (providerRequest.method() === 'OPTIONS') return providerRoute.fulfill({ status: 204, headers: playedProviderCorsHeaders })
    if (providerRequest.method() !== 'POST' || !providerRequest.url().endsWith('/chat/completions')) {
      return providerRoute.fulfill({ status: 404, headers: playedProviderCorsHeaders, json: { error: { message: 'Not served here.' } } })
    }
    const providerRequestMessages = providerRequest.postDataJSON().messages
    const isConnectionTest = providerRequestMessages.length === 1 && providerRequestMessages[0]?.content === providerConnectionTestMessageText
    const playedProviderReply = isConnectionTest ? { content: 'ready' } : choosePlayedProviderReply(providerRequestMessages)
    return providerRoute.fulfill({
      status: 200,
      headers: playedProviderCorsHeaders,
      json: {
        object: 'chat.completion',
        model: playedProviderModelName,
        choices: [{ index: 0, message: { role: 'assistant', ...playedProviderReply }, finish_reason: playedProviderReply.tool_calls === undefined ? 'stop' : 'tool_calls' }],
        usage: { prompt_tokens: 2400, completion_tokens: 90 },
      },
    })
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// Steps in the app, as a person takes them.

const findFilesPanel = (storeScreenshotPage) => storeScreenshotPage.getByRole('complementary', { name: 'Files' })
const findFileListRow = (storeScreenshotPage, vaultEntryRelativePath) => findFilesPanel(storeScreenshotPage).locator(`[data-papeliz-vault-entry-path="${vaultEntryRelativePath}"]`)
const findAssistantComposer = (storeScreenshotPage) => storeScreenshotPage.getByRole('textbox', { name: 'Message the assistant' })

// The stand-in's disk, and the version this copy says it runs, set before the page loads.
async function prepareStoreScreenshotDesktopDisk(storeScreenshotPage, firstPickedVaultName, papelizThemePreference = 'light') {
  const { desktopFolderPaths, desktopFileTextsByPath } = readStoreScreenshotVaultsDisk()
  await storeScreenshotPage.addInitScript(
    ([pickedVaultFolderPath, seededFolderPaths, seededFileTextsByPath, chosenThemePreference]) => {
      // The theme as Settings keeps it once picked there.
      window.localStorage.setItem('papelizThemePreference', chosenThemePreference)
      window.papelizBrowserTestDesktopFolders = { desktopFolderPathPicked: pickedVaultFolderPath, desktopFolderPaths: seededFolderPaths, desktopFileTextsByPath: seededFileTextsByPath }
      window.papelizBrowserTestReleaseVersionFile = { runningAppSemverVersion: '1.0.0' }
    },
    [joinStoreScreenshotDesktopPath(storeScreenshotVaultParentFolderPath, firstPickedVaultName), desktopFolderPaths, desktopFileTextsByPath, papelizThemePreference],
  )
}

async function openVaultFromStartScreen(storeScreenshotPage, openedVaultName) {
  await storeScreenshotPage.getByRole('region', { name: 'Start' }).getByRole('button', { name: /^Open Vault/ }).click()
  await findFilesPanel(storeScreenshotPage).getByRole('button', { name: openedVaultName, exact: true }).waitFor()
}

async function openTeamNotesVault(storeScreenshotPage, papelizThemePreference = 'light') {
  await prepareStoreScreenshotDesktopDisk(storeScreenshotPage, teamNotesVaultName, papelizThemePreference)
  await storeScreenshotPage.goto(`${storeScreenshotAppOrigin}/app/`)
  await openVaultFromStartScreen(storeScreenshotPage, teamNotesVaultName)
  for (const vaultFolderRelativePath of ['Guides', 'Meetings', 'Projects']) {
    const vaultFolderRow = findFileListRow(storeScreenshotPage, vaultFolderRelativePath)
    if ((await vaultFolderRow.getAttribute('aria-expanded')) !== 'true') await vaultFolderRow.click()
  }
}

async function openVaultNote(storeScreenshotPage, vaultNoteRelativePath) {
  await findFileListRow(storeScreenshotPage, vaultNoteRelativePath).click()
  await storeScreenshotPage.locator('.cm-content').first().waitFor()
}

async function showNoteView(storeScreenshotPage, noteViewLabel) {
  const noteViewButton = storeScreenshotPage.getByRole('button', { name: noteViewLabel, exact: true }).first()
  if ((await noteViewButton.getAttribute('aria-pressed')) !== 'true') await noteViewButton.click()
}

async function setAssistantPanelOpen(storeScreenshotPage, isAssistantPanelWanted) {
  const assistantPanelButton = storeScreenshotPage.getByRole('button', { name: 'AI Assistant', exact: true }).first()
  if (((await assistantPanelButton.getAttribute('aria-pressed')) === 'true') !== isAssistantPanelWanted) await assistantPanelButton.click()
}

// A Custom provider at the played address, added in Settings › AI Provider. The desktop build's Add Provider opens on
// Subscription, so API Key is picked first. Esc then closes Settings, so no key shows in any picture.
async function addPlayedProvider(storeScreenshotPage) {
  await setAssistantPanelOpen(storeScreenshotPage, true)
  await storeScreenshotPage.getByRole('button', { name: 'Choose a Provider' }).first().click()
  const settingsPanel = storeScreenshotPage.getByRole('dialog', { name: 'Settings' })
  await settingsPanel.getByRole('button', { name: 'Add Provider', exact: true }).click()
  const addProviderDialog = storeScreenshotPage.getByRole('dialog', { name: 'Add Provider' })
  const apiKeyKindButton = addProviderDialog.getByRole('group', { name: 'Kind of Provider' }).getByRole('button', { name: 'API Key' })
  if (await apiKeyKindButton.isVisible()) await apiKeyKindButton.click()
  await addProviderDialog.getByRole('option', { name: /^Custom/ }).click()
  await addProviderDialog.getByRole('textbox', { name: 'Base URL' }).fill(playedProviderBaseUrl)
  await addProviderDialog.getByLabel(/^API Key/).fill(playedProviderApiKey)
  await addProviderDialog.getByRole('textbox', { name: 'Model Name' }).fill(playedProviderModelName)
  await addProviderDialog.getByRole('button', { name: 'Add Model', exact: true }).click()
  await addProviderDialog.getByRole('button', { name: 'Test Connection', exact: true }).click()
  await addProviderDialog.getByText(`Connected. ${playedProviderModelName} answered`, { exact: false }).waitFor()
  await addProviderDialog.getByRole('button', { name: 'Add Provider', exact: true }).click()
  await addProviderDialog.waitFor({ state: 'hidden' })
  await storeScreenshotPage.keyboard.press('Escape')
  await settingsPanel.waitFor({ state: 'hidden' })
}

async function chooseWhatTheAssistantSees(storeScreenshotPage, contextMenuItemName) {
  await storeScreenshotPage.getByRole('button', { name: /^Sees / }).click()
  await storeScreenshotPage.getByRole('menu', { name: 'What the Assistant Sees' }).getByRole('menuitemradio', { name: contextMenuItemName }).click()
}

async function sendAssistantMessage(storeScreenshotPage, assistantMessageText) {
  const assistantComposer = findAssistantComposer(storeScreenshotPage)
  await assistantComposer.fill(assistantMessageText)
  await assistantComposer.press('Enter')
}

// Ready for the picture: nothing focused, no pointer over a button, every font loaded and every move finished.
async function settleStoreScreenshotPage(storeScreenshotPage) {
  await storeScreenshotPage.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined))
  await storeScreenshotPage.mouse.move(storeScreenshotWindowSize.width - 2, storeScreenshotWindowSize.height - 2)
  await storeScreenshotPage.evaluate(() => document.fonts.ready)
  await storeScreenshotPage.waitForTimeout(900)
}

// ---------------------------------------------------------------------------------------------------------------------
// The pictures, in the order the listing shows them.

const storeScreenshotShots = [
  {
    storeScreenshotName: '01-md-view-with-outline',
    takeStoreScreenshot: async (storeScreenshotPage) => {
      await openTeamNotesVault(storeScreenshotPage)
      await setAssistantPanelOpen(storeScreenshotPage, false)
      await openVaultNote(storeScreenshotPage, websiteRelaunchVaultNoteRelativePath)
      await showNoteView(storeScreenshotPage, 'MD View')
    },
  },
  {
    storeScreenshotName: '02-md-code',
    takeStoreScreenshot: async (storeScreenshotPage) => {
      await openTeamNotesVault(storeScreenshotPage)
      await setAssistantPanelOpen(storeScreenshotPage, false)
      await openVaultNote(storeScreenshotPage, weeklySyncVaultNoteRelativePath)
      await showNoteView(storeScreenshotPage, 'MD Code')
    },
  },
  {
    storeScreenshotName: '03-assistant-ask',
    takeStoreScreenshot: async (storeScreenshotPage) => {
      await openTeamNotesVault(storeScreenshotPage)
      await openVaultNote(storeScreenshotPage, websiteRelaunchVaultNoteRelativePath)
      await showNoteView(storeScreenshotPage, 'MD View')
      await addPlayedProvider(storeScreenshotPage)
      await chooseWhatTheAssistantSees(storeScreenshotPage, /^Whole Vault/)
      await sendAssistantMessage(storeScreenshotPage, askQuestionText)
      await storeScreenshotPage.locator('.papeliz-assistant-message-markdown').filter({ hasText: 'Still open in' }).waitFor()
    },
  },
  {
    storeScreenshotName: '04-assistant-write',
    takeStoreScreenshot: async (storeScreenshotPage) => {
      await openTeamNotesVault(storeScreenshotPage)
      await openVaultNote(storeScreenshotPage, websiteRelaunchVaultNoteRelativePath)
      await showNoteView(storeScreenshotPage, 'MD View')
      await addPlayedProvider(storeScreenshotPage)
      await storeScreenshotPage.getByRole('radio', { name: 'Write', exact: true }).click()
      await sendAssistantMessage(storeScreenshotPage, writeRequestText)
      await storeScreenshotPage.getByRole('button', { name: 'Accept', exact: true }).first().waitFor()
      await storeScreenshotPage.getByText('I proposed adding the redirect task').waitFor()
    },
  },
  {
    storeScreenshotName: '05-assistant-plan',
    takeStoreScreenshot: async (storeScreenshotPage) => {
      await openTeamNotesVault(storeScreenshotPage)
      await openVaultNote(storeScreenshotPage, websiteRelaunchVaultNoteRelativePath)
      await showNoteView(storeScreenshotPage, 'MD View')
      await addPlayedProvider(storeScreenshotPage)
      await storeScreenshotPage.getByRole('radio', { name: 'Plan', exact: true }).click()
      await sendAssistantMessage(storeScreenshotPage, planRequestText)
      await storeScreenshotPage.getByRole('group', { name: 'Plan: Rewrite the help pages' }).waitFor()
    },
  },
  {
    storeScreenshotName: '06-diagram-and-table',
    takeStoreScreenshot: async (storeScreenshotPage) => {
      await openTeamNotesVault(storeScreenshotPage)
      await setAssistantPanelOpen(storeScreenshotPage, false)
      await openVaultNote(storeScreenshotPage, 'Guides/Release process.md')
      await showNoteView(storeScreenshotPage, 'MD View')
      await storeScreenshotPage.locator('.papeliz-mermaid-diagram svg').first().waitFor()
    },
  },
  {
    storeScreenshotName: '07-start-screen',
    takeStoreScreenshot: async (storeScreenshotPage) => {
      // Each vault opened once, oldest first, with the page's clock set to its own time, so Recent Vaults lists them
      // with their times; the clock then comes back to now.
      const storeScreenshotNow = Date.now()
      const recentVaultsOldestFirst = [...storeScreenshotRecentVaults].reverse()
      await prepareStoreScreenshotDesktopDisk(storeScreenshotPage, recentVaultsOldestFirst[0].recentVaultName)
      for (const [recentVaultIndex, { recentVaultName, recentVaultOpenedHoursAgo }] of recentVaultsOldestFirst.entries()) {
        await storeScreenshotPage.clock.setFixedTime(storeScreenshotNow - recentVaultOpenedHoursAgo * 60 * 60 * 1000)
        if (recentVaultIndex === 0) await storeScreenshotPage.goto(`${storeScreenshotAppOrigin}/app/`)
        await storeScreenshotPage.evaluate((pickedVaultFolderPath) => {
          window.papelizBrowserTestDesktopFolders.desktopFolderPickAnswers = [{ desktopFolderPickAnswer: 'picked', pickedDesktopFolderPath: pickedVaultFolderPath }]
        }, joinStoreScreenshotDesktopPath(storeScreenshotVaultParentFolderPath, recentVaultName))
        await openVaultFromStartScreen(storeScreenshotPage, recentVaultName)
        await findFilesPanel(storeScreenshotPage).getByRole('button', { name: recentVaultName, exact: true }).click()
        await storeScreenshotPage.getByRole('menu', { name: 'Vaults' }).getByRole('menuitem', { name: 'All Vaults' }).click()
        await storeScreenshotPage.getByRole('region', { name: 'Start' }).waitFor()
      }
      await storeScreenshotPage.clock.setFixedTime(storeScreenshotNow)
      await storeScreenshotPage.reload()
      await storeScreenshotPage.getByRole('button', { name: `More for ${teamNotesVaultName}` }).waitFor()
    },
  },
  {
    storeScreenshotName: '08-dark-theme',
    storeScreenshotColorScheme: 'dark',
    takeStoreScreenshot: async (storeScreenshotPage) => {
      await openTeamNotesVault(storeScreenshotPage, 'dark')
      await setAssistantPanelOpen(storeScreenshotPage, false)
      await openVaultNote(storeScreenshotPage, 'Reading list.md')
      await showNoteView(storeScreenshotPage, 'MD View')
    },
  },
]

// ---------------------------------------------------------------------------------------------------------------------

async function renderStoreScreenshots() {
  if (!isStoreScreenshotBuildSkipped) buildStoreScreenshotApp()
  await checkStoreScreenshotBuildHasNoEyePreviewer()
  mkdirSync(storeScreenshotFolder, { recursive: true })
  const storeScreenshotServer = await startStoreScreenshotServer()
  const { chromium } = webAppRequire('@playwright/test')
  const edgeBrowser = await chromium.launch({ channel: 'msedge', headless: true })
  const renderedStoreScreenshotPaths = []
  try {
    for (const { storeScreenshotName, storeScreenshotColorScheme = 'light', takeStoreScreenshot } of storeScreenshotShots) {
      if (onlyStoreScreenshotNames !== null && !onlyStoreScreenshotNames.includes(storeScreenshotName)) continue
      const storeScreenshotContext = await edgeBrowser.newContext({
        viewport: storeScreenshotWindowSize,
        deviceScaleFactor: storeScreenshotDeviceScaleFactor,
        colorScheme: storeScreenshotColorScheme,
        locale: 'en-US',
        timezoneId: 'America/New_York',
      })
      const storeScreenshotPage = await storeScreenshotContext.newPage()
      const refusedOutsideRequestUrls = []
      const pageProblems = []
      storeScreenshotPage.on('pageerror', (pageError) => pageProblems.push(`page error: ${pageError.message}`))
      storeScreenshotPage.on('console', (consoleMessage) => {
        if (consoleMessage.type() === 'error') pageProblems.push(`console error: ${consoleMessage.text()}`)
      })
      await playStoreScreenshotProvider(storeScreenshotPage, refusedOutsideRequestUrls)
      await takeStoreScreenshot(storeScreenshotPage)
      await settleStoreScreenshotPage(storeScreenshotPage)
      const storeScreenshotPath = path.join(storeScreenshotFolder, `${storeScreenshotFileNamePrefix}${storeScreenshotName}.png`)
      await storeScreenshotPage.screenshot({ path: storeScreenshotPath })
      renderedStoreScreenshotPaths.push(storeScreenshotPath)
      console.log(path.relative(repositoryRoot, storeScreenshotPath))
      for (const refusedOutsideRequestUrl of refusedOutsideRequestUrls) console.log(`  refused: ${refusedOutsideRequestUrl}`)
      for (const pageProblem of pageProblems) console.log(`  ${pageProblem}`)
      await storeScreenshotContext.close()
    }
  } finally {
    await edgeBrowser.close()
    storeScreenshotServer.close()
  }
  return renderedStoreScreenshotPaths
}

await renderStoreScreenshots()
