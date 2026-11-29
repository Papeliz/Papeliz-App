#!/usr/bin/env node
// Papeliz launcher. The per-OS scripts in build_tools/<webapp|site|site/help>/<os>/ call this file:
//   node build_tools/shared/launcher/papeliz-launcher.mjs <webapp|site|help> <start|build> <windows|macos|linux|auto> [target] [options]
// It checks Node.js and pnpm, installs workspace dependencies when needed, then starts or builds
// Papeliz on a fixed loopback port, mirroring the output to a log in test_trash/logs/.

import { spawn, spawnSync } from 'node:child_process'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer, request as sendHttpRequest } from 'node:http'
import { createRequire } from 'node:module'
import { createServer as createNetServer } from 'node:net'
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { papelizSyncLocalWorkersOriginVariableName, papelizWebappSiteOriginVariableName } from '../../webapp/papeliz-sync-engine-vite-plugin.mjs'

const papelizRepositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const papelizLoopbackHost = '127.0.0.1'
const papelizLauncherLogDirectory = path.join(papelizRepositoryRoot, 'test_trash', 'logs')
const papelizLoopbackOrigin = (port) => `http://${papelizLoopbackHost}:${port}`

// The app and the site each run on a local address of their own, as app.papeliz.com and papeliz.com
// do, so a sign-in crosses from one to the other locally too.
// - The plain webapp (14201) and the site's dev server (14203) are a pair.
// - `webapp start sync-local` adds the app with the real Sync engine (14202) and, in front of the site's
//   dev server, the site with the local Workers behind its /api/ routes (14210), where /account/ signs in.
// Each build is handed the other's address: the app's dev servers the site's they sign in on, and the
// site's dev server the app that runs Sync, the only one its /account/ hands a sign-in to.
const papelizWebappLocalPort = 14201
const papelizSyncLocalWebappPort = 14202
const papelizSiteLocalPort = 14203
const papelizSyncLocalSiteFrontPort = 14210
// The account page reads it as `process.env.NEXT_PUBLIC_PAPELIZ_APP_ORIGIN`; on papeliz.com it always
// uses https://app.papeliz.com.
const papelizSiteAppOriginVariableName = 'NEXT_PUBLIC_PAPELIZ_APP_ORIGIN'
const papelizSiteDevServerEnvironment = { [papelizSiteAppOriginVariableName]: papelizLoopbackOrigin(papelizSyncLocalWebappPort) }

const papelizMinimumNodeMajor = 22
const papelizRecommendedNodeMajor = 24
const papelizRecommendedPnpmMajor = 10
const pnpmExecutable = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
const npmExecutable = process.platform === 'win32' ? 'npm.cmd' : 'npm'

// When pnpm comes from Corepack, it downloads the version pinned in package.json on first use;
// without this, Corepack waits for a yes on a prompt nobody sees.
const papelizChildEnvironment = { ...process.env, COREPACK_ENABLE_DOWNLOAD_PROMPT: '0' }

// Vite and Next.js name their host and port flags differently.
const viteServerArguments = (port) => ['--host', papelizLoopbackHost, '--port', String(port), '--strictPort']
const nextServerArguments = (port) => ['--hostname', papelizLoopbackHost, '--port', String(port)]

// Each surface has one start target and one build target. Extra targets are reachable by name only
// (`hiddenFromMenu`), for tools such as the desktop app's preview panel.
const papelizLauncherSurfaces = {
  webapp: {
    title: 'Papeliz Webapp',
    missingScriptHint: 'It arrives with the webapp skeleton.',
    start: [
      {
        name: 'webapp',
        label: 'Run the Webapp',
        rootScript: 'webapp:dev',
        port: papelizWebappLocalPort,
        serverArguments: viteServerArguments,
        serverEnvironment: { [papelizWebappSiteOriginVariableName]: papelizLoopbackOrigin(papelizSiteLocalPort) },
      },
      { name: 'mockups', label: 'Design Mockups', staticDirectory: 'test_trash/mockups', port: 14200, hiddenFromMenu: true },
      // The real Papeliz Sync engine against the real Account, Sync and Templates Workers on this
      // computer, laid out as app.papeliz.com and papeliz.com: the app alone at the root of its own
      // address, and the site, its /account/ sign-in page included, on another (14210). Its own port, so
      // the plain webapp can run beside it and their browser vaults stay apart.
      {
        name: 'sync-local',
        label: 'Webapp with Papeliz Sync against local Workers',
        rootScript: 'webapp:dev',
        port: papelizSyncLocalWebappPort,
        serverArguments: viteServerArguments,
        isSyncLocalWorkersTarget: true,
        hiddenFromMenu: true,
      },
    ],
    build: [{ name: 'webapp', label: 'Build the Webapp', rootScript: 'webapp:build' }],
  },
  site: {
    title: 'Papeliz Site',
    missingScriptHint: 'Check the root package.json "site:*" scripts.',
    start: [
      {
        name: 'site',
        label: 'Run the Site',
        rootScript: 'site:dev',
        port: papelizSiteLocalPort,
        serverArguments: nextServerArguments,
        serverEnvironment: papelizSiteDevServerEnvironment,
      },
      {
        name: 'preview',
        label: 'Static Build Preview',
        // The website's static export, by its folders, as the deploy folder script names it.
        staticDirectory: path.join('site', 'main', 'out'),
        missingDirectoryHint: 'Build the site first with build_tools/site/<os>/build.',
        port: 14204,
        hiddenFromMenu: true,
      },
      // papeliz.com: the site at /, the help site at /help/, and /app/ only when an earlier app build was
      // put in (build_tools/shared/deploy-folder/papeliz-deploy-folder-assemble.mjs).
      {
        name: 'deploy',
        label: 'Deploy Folder Preview (site, /help/)',
        staticDirectory: 'deploy',
        missingDirectoryHint: 'Assemble it first with build_tools/site/<os>/build deploy.',
        port: 14206,
        hiddenFromMenu: true,
      },
    ],
    build: [
      { name: 'site', label: 'Build the Static Site', rootScript: 'site:build' },
      { name: 'deploy', label: 'Assemble the Deploy Folder (site, /help/)', rootScript: 'deploy:assemble', hiddenFromMenu: true },
    ],
  },
  // The help site is exported under the /help base path, so its dev server answers there.
  help: {
    title: 'Papeliz Help',
    missingScriptHint: 'Check the root package.json "help:*" scripts.',
    start: [
      { name: 'help', label: 'Run the Help Site', rootScript: 'help:dev', port: 14205, urlPath: '/help/', serverArguments: nextServerArguments },
    ],
    build: [{ name: 'help', label: 'Build the Static Help Site', rootScript: 'help:build' }],
  },
  // The desktop app (app/desktop, Tauri) opens its own window, so its targets have no port. The
  // Vite dev server it starts listens on 14207 (app/desktop/tauri.conf.json).
  desktop: {
    title: 'Papeliz Desktop',
    missingScriptHint: 'Check the root package.json "desktop:*" scripts.',
    start: [{ name: 'desktop', label: 'Run the Desktop App', rootScript: 'desktop:dev', isRustToolchainRequired: true }],
    build: [
      { name: 'desktop', label: 'Build the Desktop Installer (unsigned)', rootScript: 'desktop:build', isRustToolchainRequired: true },
    ],
  },
  // The mobile app (app/mobile, Tauri) runs on an Android phone or emulator, so its targets have no
  // port here. The Vite dev server it starts listens on 14208 (app/mobile/tauri.conf.json).
  mobile: {
    title: 'Papeliz Mobile',
    missingScriptHint: 'Check the root package.json "mobile:*" scripts.',
    start: [{ name: 'android', label: 'Run on Android (phone or emulator)', rootScript: 'mobile:android:dev', isRustToolchainRequired: true }],
    build: [
      { name: 'android', label: 'Build the Android APK (debug-signed for testing)', rootScript: 'mobile:android:build', isRustToolchainRequired: true },
    ],
  },
}

class PapelizLauncherError extends Error {
  constructor(message, exitCode = 1) {
    super(message)
    this.exitCode = exitCode
  }
}

function papelizLauncherUsage() {
  return 'Usage: papeliz-launcher.mjs <webapp|site|help|desktop|mobile> <start|build> <windows|macos|linux|auto> [target] [--help] [--dry-run] [--no-open]'
}

function detectPapelizPlatform() {
  if (process.platform === 'win32') return 'windows'
  if (process.platform === 'darwin') return 'macos'
  return 'linux'
}

function parsePapelizLauncherArguments(argv) {
  const [surfaceName, action, platformArgument, ...rest] = argv
  if (!Object.hasOwn(papelizLauncherSurfaces, surfaceName ?? '')) {
    throw new PapelizLauncherError(`Unknown launcher surface: ${surfaceName ?? '(none)'}\n${papelizLauncherUsage()}`, 2)
  }
  if (action !== 'start' && action !== 'build') {
    throw new PapelizLauncherError(`Unknown launcher action: ${action ?? '(none)'}\n${papelizLauncherUsage()}`, 2)
  }
  const platform = platformArgument === 'auto' ? detectPapelizPlatform() : platformArgument
  if (!['windows', 'macos', 'linux'].includes(platform)) {
    throw new PapelizLauncherError(`Unknown platform: ${platformArgument ?? '(none)'}\n${papelizLauncherUsage()}`, 2)
  }

  const launcherRequest = { surfaceName, action, platform, help: false, dryRun: false, openBrowser: true, target: null }
  for (const argument of rest) {
    if (argument === '--help' || argument === '-h') launcherRequest.help = true
    else if (argument === '--dry-run') launcherRequest.dryRun = true
    else if (argument === '--no-open') launcherRequest.openBrowser = false
    else if (argument.startsWith('-')) throw new PapelizLauncherError(`Unknown option: ${argument}`, 2)
    else if (launcherRequest.target === null) launcherRequest.target = argument
    else throw new PapelizLauncherError('Only one launcher target may be given.', 2)
  }
  return launcherRequest
}

function launcherTargetsFor({ surfaceName, action }) {
  return papelizLauncherSurfaces[surfaceName][action]
}

function resolvePapelizLauncherTarget(launcherRequest, value) {
  const launcherTargets = launcherTargetsFor(launcherRequest)
  const byNumber = /^\d+$/.test(value) ? launcherTargets[Number(value) - 1] : undefined
  const launcherTarget = byNumber ?? launcherTargets.find((candidate) => candidate.name === value)
  if (!launcherTarget) {
    const choices = launcherTargets.map((candidate, index) => `${index + 1} ${candidate.name}`).join(', ')
    throw new PapelizLauncherError(`Unknown ${launcherRequest.action} target: ${value}. Choose one of: ${choices}`, 2)
  }
  return launcherTarget
}

function launcherTargetUrl(launcherTarget) {
  return launcherTarget.port ? `http://${papelizLoopbackHost}:${launcherTarget.port}${launcherTarget.urlPath ?? '/'}` : null
}

async function chooseLauncherTargetFromMenu(launcherRequest) {
  const launcherTargets = launcherTargetsFor(launcherRequest).filter((launcherTarget) => !launcherTarget.hiddenFromMenu)
  if (launcherTargets.length === 1 || !process.stdin.isTTY || !process.stdout.isTTY) return launcherTargets[0]

  console.log('\n ============================================')
  console.log(`  ${papelizLauncherSurfaces[launcherRequest.surfaceName].title}`)
  console.log(' ============================================\n')
  launcherTargets.forEach((launcherTarget, index) => {
    const url = launcherTargetUrl(launcherTarget)
    console.log(`  ${index + 1} - ${launcherTarget.label.padEnd(52)}${url ?? ''}`)
  })
  console.log('')
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = (await terminal.question('  Enter choice [Default: 1]: ')).trim()
    return resolvePapelizLauncherTarget(launcherRequest, answer || '1')
  } finally {
    terminal.close()
  }
}

function launcherWrapperPath({ surfaceName, action, platform }) {
  return platform === 'windows'
    ? `build_tools\\${surfaceName}\\windows\\${action}.bat`
    : `build_tools/${surfaceName}/${platform}/${action}.sh`
}

function printPapelizLauncherHelp(launcherRequest) {
  const { surfaceName, action, platform } = launcherRequest
  console.log(`${papelizLauncherSurfaces[surfaceName].title}: ${action} (${platform})`)
  console.log(`Usage: ${launcherWrapperPath(launcherRequest)} [target] [--help] [--dry-run] [--no-open]`)
  console.log('Targets:')
  launcherTargetsFor(launcherRequest).forEach((launcherTarget) => {
    const url = launcherTargetUrl(launcherTarget)
    const defaultNote = launcherTarget.hiddenFromMenu ? '' : ' (default)'
    console.log(`  ${launcherTarget.name.padEnd(10)} ${launcherTarget.label}${defaultNote}${url ? `  ${url}` : ''}`)
  })
  console.log('Options: --dry-run prints the plan without running it; --no-open leaves the browser closed.')
}

// Windows cannot spawn .cmd files directly; run them through cmd.exe with an exact command line.
function commandSpawnSpecification(command, args) {
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)) {
    return { command: 'cmd.exe', args: ['/d', '/s', '/c', `"${[command, ...args].join(' ')}"`], verbatim: true }
  }
  return { command, args, verbatim: false }
}

function readCommandVersion(command) {
  const specification = commandSpawnSpecification(command, ['--version'])
  const result = spawnSync(specification.command, specification.args, {
    cwd: papelizRepositoryRoot,
    env: papelizChildEnvironment,
    encoding: 'utf8',
    windowsHide: true,
    windowsVerbatimArguments: specification.verbatim,
  })
  if (result.error || result.status !== 0) return null
  return result.stdout.trim().split(/\s+/).pop() || null
}

function runForeground(command, args, { cwd = papelizRepositoryRoot, extraEnvironment = {} } = {}) {
  const specification = commandSpawnSpecification(command, args)
  return new Promise((resolve) => {
    const child = spawn(specification.command, specification.args, {
      cwd,
      env: { ...papelizChildEnvironment, ...extraEnvironment },
      stdio: 'inherit',
      windowsVerbatimArguments: specification.verbatim,
    })
    child.on('error', (error) => {
      console.error(` [error] ${error.message}`)
      resolve(1)
    })
    child.on('exit', (code) => resolve(code ?? 1))
  })
}

async function askYesNo(question) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return false
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return /^y(es)?$/i.test((await terminal.question(question)).trim())
  } finally {
    terminal.close()
  }
}

function checkNodeVersion() {
  const nodeMajor = Number(process.versions.node.split('.')[0])
  if (nodeMajor < papelizMinimumNodeMajor) {
    throw new PapelizLauncherError(
      `Node.js ${process.versions.node} is too old. Install Node.js ${papelizRecommendedNodeMajor} LTS from https://nodejs.org.`,
    )
  }
  if (nodeMajor < papelizRecommendedNodeMajor) {
    console.log(` [note] Node.js ${process.versions.node} works, but Papeliz targets Node.js ${papelizRecommendedNodeMajor} LTS.`)
  } else {
    console.log(` [ready] Node.js ${process.versions.node}`)
  }
}

// The desktop app's shell is Rust: Tauri needs cargo, with Visual Studio's C++ build tools on Windows.
function checkRustToolchain() {
  // `cargo --version` prints "cargo 1.94.0 (85eff7c80 2026-01-15)": the version is the second word.
  const cargoVersionResult = spawnSync('cargo', ['--version'], { cwd: papelizRepositoryRoot, encoding: 'utf8', windowsHide: true })
  const cargoVersion = cargoVersionResult.status === 0 ? cargoVersionResult.stdout.trim().split(/\s+/)[1] : null
  if (!cargoVersion) {
    throw new PapelizLauncherError('Rust was not found. Install it from https://rustup.rs, then run this again.')
  }
  console.log(` [ready] cargo ${cargoVersion}`)
}

async function ensurePnpm({ dryRun }) {
  console.log(' [check] pnpm (the first run may download the version pinned in package.json)...')
  let pnpmVersion = readCommandVersion(pnpmExecutable)
  if (!pnpmVersion) {
    const installCommand = `npm install --global pnpm@${papelizRecommendedPnpmMajor}`
    if (dryRun) {
      console.log(` [plan] pnpm is missing; the launcher would offer to run: ${installCommand}`)
      return
    }
    const installNow = await askYesNo(` pnpm is not installed. Install pnpm ${papelizRecommendedPnpmMajor} now with "${installCommand}"? [y/N]: `)
    if (!installNow) throw new PapelizLauncherError(`pnpm is required. Install it with: ${installCommand}`)
    if (await runForeground(npmExecutable, ['install', '--global', `pnpm@${papelizRecommendedPnpmMajor}`]) !== 0) {
      throw new PapelizLauncherError('Installing pnpm failed.')
    }
    pnpmVersion = readCommandVersion(pnpmExecutable)
    if (!pnpmVersion) {
      throw new PapelizLauncherError('pnpm was installed but is not on PATH yet. Open a new terminal and run the launcher again.')
    }
  }
  const pnpmMajor = Number(pnpmVersion.split('.')[0])
  if (pnpmMajor < papelizRecommendedPnpmMajor) {
    console.log(` [note] pnpm ${pnpmVersion} works, but Papeliz targets pnpm ${papelizRecommendedPnpmMajor}.`)
  } else {
    console.log(` [ready] pnpm ${pnpmVersion}`)
  }
}

// The root workspace, and Papeliz Sync's own workspace (sync/) in a checkout that has it.
function papelizDependencyWorkspaces() {
  const dependencyWorkspaces = [{ dependencyWorkspaceLabel: 'Workspace dependencies', dependencyWorkspaceMidSentenceLabel: 'workspace dependencies', dependencyWorkspaceDirectory: papelizRepositoryRoot, pnpmDirectoryArguments: [] }]
  const syncWorkspaceRoot = path.join(papelizRepositoryRoot, 'sync')
  if (existsSync(path.join(syncWorkspaceRoot, 'package.json'))) {
    dependencyWorkspaces.push({ dependencyWorkspaceLabel: "Papeliz Sync's dependencies", dependencyWorkspaceMidSentenceLabel: "Papeliz Sync's dependencies", dependencyWorkspaceDirectory: syncWorkspaceRoot, pnpmDirectoryArguments: ['--dir', 'sync'] })
  }
  return dependencyWorkspaces
}

function dependencyWorkspaceNeedsInstall({ dependencyWorkspaceDirectory }) {
  const lockfilePath = path.join(dependencyWorkspaceDirectory, 'pnpm-lock.yaml')
  const installStatePath = path.join(dependencyWorkspaceDirectory, 'node_modules', '.modules.yaml')
  return !existsSync(installStatePath)
    || (existsSync(lockfilePath) && statSync(lockfilePath).mtimeMs > statSync(installStatePath).mtimeMs)
}

function dependencyWorkspaceInstallArguments({ dependencyWorkspaceDirectory, pnpmDirectoryArguments }) {
  const lockfileArguments = existsSync(path.join(dependencyWorkspaceDirectory, 'pnpm-lock.yaml')) ? ['--frozen-lockfile'] : []
  return [...pnpmDirectoryArguments, 'install', ...lockfileArguments]
}

// Two launchers never install at once: the one installing writes its process ID here, and writes null
// when it is done. A lock whose launcher has stopped, or that is older than any install, is taken over.
// The file stays between runs, so taking or giving up the lock never deletes anything.
const papelizDependencyInstallLockFilePath = path.join(papelizRepositoryRoot, 'test_trash', 'papeliz-launcher-dependency-install-lock.json')
const papelizDependencyInstallLockLongestHoldMs = 30 * 60_000
// pnpm writes pnpm-lock.yaml before node_modules/.modules.yaml, so a `pnpm add` still running elsewhere
// looks like an install the launcher should run. The launcher installs only once the workspace's
// dependency files have been still this long, and checks again first.
const papelizDependencyWorkspaceSettleMs = 10_000
const papelizDependencyWorkspaceLongestSettleWaitMs = 10 * 60_000

const waitMilliseconds = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

function isLauncherProcessRunning(launcherProcessId) {
  try {
    process.kill(launcherProcessId, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

function readPapelizDependencyInstallLock() {
  try {
    return JSON.parse(readFileSync(papelizDependencyInstallLockFilePath, 'utf8'))
  } catch {
    return { launcherProcessId: null }
  }
}

function papelizDependencyInstallLockIsHeldByAnotherLauncher() {
  const { launcherProcessId, lockedAtMs } = readPapelizDependencyInstallLock()
  return Number.isInteger(launcherProcessId)
    && launcherProcessId !== process.pid
    && Date.now() - (lockedAtMs ?? 0) < papelizDependencyInstallLockLongestHoldMs
    && isLauncherProcessRunning(launcherProcessId)
}

async function takePapelizDependencyInstallLock() {
  mkdirSync(path.dirname(papelizDependencyInstallLockFilePath), { recursive: true })
  let waitAnnounced = false
  for (;;) {
    if (papelizDependencyInstallLockIsHeldByAnotherLauncher()) {
      if (!waitAnnounced) console.log(' [wait] Another Papeliz launcher is installing dependencies; waiting for it to finish...')
      waitAnnounced = true
      await waitMilliseconds(1_000)
      continue
    }
    writeFileSync(papelizDependencyInstallLockFilePath, `${JSON.stringify({ launcherProcessId: process.pid, lockedAtMs: Date.now() })}\n`)
    // Two launchers that write at the same moment both read back the one written last.
    await waitMilliseconds(250)
    if (readPapelizDependencyInstallLock().launcherProcessId === process.pid) return
  }
}

function releasePapelizDependencyInstallLock() {
  if (readPapelizDependencyInstallLock().launcherProcessId !== process.pid) return
  writeFileSync(papelizDependencyInstallLockFilePath, `${JSON.stringify({ launcherProcessId: null, lockedAtMs: null })}\n`)
}

function newestDependencyFileChangeMs({ dependencyWorkspaceDirectory }) {
  const dependencyFilePaths = [
    path.join(dependencyWorkspaceDirectory, 'package.json'),
    path.join(dependencyWorkspaceDirectory, 'pnpm-lock.yaml'),
    path.join(dependencyWorkspaceDirectory, 'node_modules', '.modules.yaml'),
    // pnpm adds a folder here for every package it links.
    path.join(dependencyWorkspaceDirectory, 'node_modules', '.pnpm'),
  ]
  return Math.max(0, ...dependencyFilePaths.filter((dependencyFilePath) => existsSync(dependencyFilePath)).map((dependencyFilePath) => statSync(dependencyFilePath).mtimeMs))
}

async function waitForDependencyWorkspaceToSettle(dependencyWorkspace) {
  const giveUpAt = Date.now() + papelizDependencyWorkspaceLongestSettleWaitMs
  let waitAnnounced = false
  for (;;) {
    const stillForMs = Date.now() - newestDependencyFileChangeMs(dependencyWorkspace)
    if (stillForMs >= papelizDependencyWorkspaceSettleMs) return
    if (Date.now() > giveUpAt) {
      throw new PapelizLauncherError(`${dependencyWorkspace.dependencyWorkspaceLabel} keep changing. Run the launcher again once pnpm has finished.`)
    }
    if (!waitAnnounced) console.log(` [wait] ${dependencyWorkspace.dependencyWorkspaceLabel} changed moments ago; pnpm may be running elsewhere. Waiting for them to settle...`)
    waitAnnounced = true
    await waitMilliseconds(papelizDependencyWorkspaceSettleMs - stillForMs + 250)
  }
}

async function installDependencyWorkspace(dependencyWorkspace) {
  await takePapelizDependencyInstallLock()
  try {
    await waitForDependencyWorkspaceToSettle(dependencyWorkspace)
    if (!dependencyWorkspaceNeedsInstall(dependencyWorkspace)) {
      console.log(` [ready] ${dependencyWorkspace.dependencyWorkspaceLabel} (installed by another pnpm run)`)
      return
    }
    console.log(` [deps] Installing ${dependencyWorkspace.dependencyWorkspaceMidSentenceLabel}...`)
    if (await runForeground(pnpmExecutable, dependencyWorkspaceInstallArguments(dependencyWorkspace)) !== 0) {
      throw new PapelizLauncherError(`Installing ${dependencyWorkspace.dependencyWorkspaceMidSentenceLabel} failed.`)
    }
  } finally {
    releasePapelizDependencyInstallLock()
  }
}

async function ensureWorkspaceDependencies({ dryRun }) {
  const rootPackageJsonPath = path.join(papelizRepositoryRoot, 'package.json')
  if (!existsSync(rootPackageJsonPath)) {
    console.log(' [note] No root package.json yet.')
    return null
  }
  const rootPackageJson = JSON.parse(readFileSync(rootPackageJsonPath, 'utf8'))
  for (const dependencyWorkspace of papelizDependencyWorkspaces()) {
    if (!dependencyWorkspaceNeedsInstall(dependencyWorkspace)) {
      console.log(` [ready] ${dependencyWorkspace.dependencyWorkspaceLabel}`)
    } else if (dryRun) {
      console.log(` [plan] pnpm ${dependencyWorkspaceInstallArguments(dependencyWorkspace).join(' ')}`)
    } else {
      await installDependencyWorkspace(dependencyWorkspace)
    }
  }
  return rootPackageJson
}

function isLoopbackPortFree(port) {
  return new Promise((resolve) => {
    const portProbe = createNetServer()
    portProbe.once('error', () => resolve(false))
    portProbe.once('listening', () => portProbe.close(() => resolve(true)))
    portProbe.listen(port, papelizLoopbackHost)
  })
}

async function requireFreePort(launcherTarget) {
  if (await isLoopbackPortFree(launcherTarget.port)) return
  throw new PapelizLauncherError(
    `Port ${launcherTarget.port} is already in use. Papeliz may already be running at ${launcherTargetUrl(launcherTarget)}`,
  )
}

function openUrlInBrowser(url) {
  const specification = process.platform === 'win32'
    ? { command: 'cmd.exe', args: ['/d', '/c', `start "" ${url}`], verbatim: true }
    : { command: process.platform === 'darwin' ? 'open' : 'xdg-open', args: [url], verbatim: false }
  const opener = spawn(specification.command, specification.args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    windowsVerbatimArguments: specification.verbatim,
  })
  opener.on('error', () => console.log(` [note] Open ${url} in your browser.`))
  opener.unref()
}

async function waitForUrl(url, isStillRunning) {
  const giveUpAt = Date.now() + 120_000
  while (Date.now() < giveUpAt && isStillRunning()) {
    try {
      await fetch(url, { signal: AbortSignal.timeout(2_000) })
      return true
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }
  return false
}

// Runs a dev or preview server, mirroring its output to the console and to a log file.
function runLoggedServer(command, args, { launcherRequest, launcherTarget }) {
  mkdirSync(papelizLauncherLogDirectory, { recursive: true })
  const logFilePath = path.join(
    papelizLauncherLogDirectory,
    `papeliz-launcher-${launcherRequest.surfaceName}-${launcherTarget.name}.log`,
  )
  const logStream = createWriteStream(logFilePath, { flags: 'a' })
  logStream.write(`\n=== ${new Date().toISOString()} ${command} ${args.join(' ')}\n`)
  console.log(` [log] ${path.relative(papelizRepositoryRoot, logFilePath)}`)

  const specification = commandSpawnSpecification(command, args)
  const child = spawn(specification.command, specification.args, {
    cwd: papelizRepositoryRoot,
    stdio: ['inherit', 'pipe', 'pipe'],
    windowsVerbatimArguments: specification.verbatim,
    env: { ...papelizChildEnvironment, FORCE_COLOR: '1', ...launcherTarget.serverEnvironment },
  })
  let childIsRunning = true
  child.stdout.on('data', (chunk) => { process.stdout.write(chunk); logStream.write(chunk) })
  child.stderr.on('data', (chunk) => { process.stderr.write(chunk); logStream.write(chunk) })

  // Ctrl+C reaches the child from the same console; the launcher only waits for it to finish.
  let stopRequested = false
  const onStopRequest = () => { stopRequested = true }
  process.on('SIGINT', onStopRequest)

  const url = launcherTargetUrl(launcherTarget)
  waitForUrl(url, () => childIsRunning).then((serverAnswered) => {
    if (!serverAnswered) return
    console.log(` [ready] Papeliz is running at ${url}  (Ctrl+C to stop)`)
    if (launcherRequest.openBrowser) openUrlInBrowser(url)
  })

  return new Promise((resolve) => {
    child.on('error', (error) => {
      console.error(` [error] ${error.message}`)
      childIsRunning = false
      resolve(1)
    })
    child.on('exit', (code) => {
      childIsRunning = false
      process.off('SIGINT', onStopRequest)
      logStream.end()
      resolve(stopRequested ? 0 : (code ?? 1))
    })
  })
}

const papelizStaticContentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

// Serves a folder on loopback only, without caching, so edits show on reload. A folder's
// index.html answers for the folder; a 404.html, when present, answers for missing files.
function serveStaticDirectory(launcherTarget, { openBrowser }) {
  const staticDirectory = path.join(papelizRepositoryRoot, launcherTarget.staticDirectory)
  if (!existsSync(staticDirectory)) {
    throw new PapelizLauncherError(
      `${launcherTarget.staticDirectory} does not exist. ${launcherTarget.missingDirectoryHint ?? ''}`.trim(),
    )
  }
  const notFoundPagePath = path.join(staticDirectory, '404.html')

  const staticServer = createHttpServer((request, response) => {
    let requestedPath
    try {
      requestedPath = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
    } catch {
      response.writeHead(400).end('Bad request')
      return
    }
    let filePath = path.resolve(staticDirectory, `.${requestedPath}`)
    if (filePath !== staticDirectory && !filePath.startsWith(staticDirectory + path.sep)) {
      response.writeHead(403).end('Forbidden')
      return
    }
    if (existsSync(filePath) && statSync(filePath).isDirectory()) filePath = path.join(filePath, 'index.html')
    let statusCode = 200
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      if (!existsSync(notFoundPagePath)) {
        response.writeHead(404).end('Not found')
        return
      }
      filePath = notFoundPagePath
      statusCode = 404
    }
    response.writeHead(statusCode, {
      'Content-Type': papelizStaticContentTypes[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    })
    createReadStream(filePath).pipe(response)
  })

  return new Promise((resolve, reject) => {
    staticServer.once('error', reject)
    staticServer.listen(launcherTarget.port, papelizLoopbackHost, () => {
      const url = launcherTargetUrl(launcherTarget)
      console.log(` [ready] ${launcherTarget.label}: ${url}  (Ctrl+C to stop)`)
      if (openBrowser) openUrlInBrowser(url)
    })
    const stopStaticServer = () => staticServer.close(() => resolve(0))
    process.once('SIGINT', stopStaticServer)
    process.once('SIGTERM', stopStaticServer)
  })
}

// ---- webapp start sync-local --------------------------------------------------------------------
// One `wrangler dev` runs the real Account Worker, Sync Worker and Templates Worker, from their own
// wrangler.jsonc, behind the router Worker (build_tools/webapp/papeliz-sync-local-workers-router.mjs),
// with their local D1, Durable Objects and R2 kept in a Git-ignored folder across runs. Two addresses
// put them in front of a browser, as app.papeliz.com and papeliz.com do:
// - the app's (14202): the webapp's dev server, with the real engine at its root and the Workers' routes
//   (papeliz-sync-engine-vite-plugin.mjs);
// - the site's (14210): the site's dev server (14203), the website and /account/, behind a front that
//   hands the Workers' routes to the Workers (startPapelizSyncLocalSiteFront).
// The app opens /account/ on the site's address, which sends its tab back to the app's with a one-time
// code. Nothing reaches Cloudflare; /account/ signs in with the sign-in provider's development instance.

const papelizSyncLocalWorkersStateDirectory = path.join(papelizRepositoryRoot, '.papeliz-sync-local-workers')
const papelizSyncLocalWranglerStateDirectory = path.join(papelizSyncLocalWorkersStateDirectory, 'wrangler-state')
const papelizSyncLocalWorkersRouterPort = 14209
// The development sign-in provider origin /account/ signs in with away from papeliz.com:
// configured in the environment so no tenant-specific origin is hardcoded in the launcher.
const papelizSyncLocalSignInProviderOriginVariableName = 'PAPELIZ_SYNC_LOCAL_SIGN_IN_PROVIDER_ORIGIN'
// The cross-address browser test stands in for the sign-in provider on this computer
// (app/web/browser-tests/papeliz-sync-sign-in-provider-browser-test-stand-in.mjs), so it can sign in
// without a person. This names the stand-in's loopback address; the local Workers then trust its tokens
// instead of the development instance's, and /account/'s own sign-in doesn't reach them in that run.
const papelizSyncLocalBrowserTestSignInProviderOriginVariableName = 'PAPELIZ_SYNC_LOCAL_BROWSER_TEST_SIGN_IN_PROVIDER_ORIGIN'

// The sign-in provider the local Workers trust: the configured development https:// origin, or the
// browser test's stand-in on a loopback address, never anything else.
function readPapelizSyncLocalSignInProvider({ allowUnset = false } = {}) {
  const browserTestSignInProviderOriginText = process.env[papelizSyncLocalBrowserTestSignInProviderOriginVariableName]?.trim() ?? ''
  if (browserTestSignInProviderOriginText !== '') {
    let browserTestSignInProviderUrl = null
    try {
      browserTestSignInProviderUrl = new URL(browserTestSignInProviderOriginText)
    } catch {
      // Refused just below.
    }
    if (browserTestSignInProviderUrl === null || browserTestSignInProviderUrl.protocol !== 'http:' || browserTestSignInProviderUrl.hostname !== papelizLoopbackHost) {
      throw new PapelizLauncherError(`${papelizSyncLocalBrowserTestSignInProviderOriginVariableName} must be a loopback address, such as http://${papelizLoopbackHost}:14211.`)
    }
    return { syncLocalSignInProviderOrigin: browserTestSignInProviderUrl.origin, isBrowserTestSignInProvider: true }
  }
  const configuredSignInProviderOriginText = process.env[papelizSyncLocalSignInProviderOriginVariableName]?.trim() ?? ''
  if (configuredSignInProviderOriginText === '') {
    if (allowUnset) return { syncLocalSignInProviderOrigin: '', isBrowserTestSignInProvider: false }
    throw new PapelizLauncherError(
      `Set ${papelizSyncLocalSignInProviderOriginVariableName} to the development sign-in provider's https:// origin (or ${papelizSyncLocalBrowserTestSignInProviderOriginVariableName} to a loopback stand-in).`,
    )
  }
  let configuredSignInProviderUrl = null
  try {
    configuredSignInProviderUrl = new URL(configuredSignInProviderOriginText)
  } catch {
    // Refused just below.
  }
  if (
    configuredSignInProviderUrl === null ||
    configuredSignInProviderUrl.protocol !== 'https:' ||
    configuredSignInProviderUrl.username !== '' ||
    configuredSignInProviderUrl.password !== ''
  ) {
    throw new PapelizLauncherError(`${papelizSyncLocalSignInProviderOriginVariableName} must be an https:// origin with no credentials.`)
  }
  return { syncLocalSignInProviderOrigin: configuredSignInProviderUrl.origin, isBrowserTestSignInProvider: false }
}

function describePapelizSyncLocalSignInProvider({ allowUnset = false } = {}) {
  const { syncLocalSignInProviderOrigin, isBrowserTestSignInProvider } = readPapelizSyncLocalSignInProvider({ allowUnset })
  if (syncLocalSignInProviderOrigin === '') {
    return ` [note] Sign-ins: set ${papelizSyncLocalSignInProviderOriginVariableName} to the development sign-in provider's https:// origin before starting.`
  }
  return isBrowserTestSignInProvider
    ? ` [note] Sign-ins: the local Workers trust the browser test's stand-in at ${syncLocalSignInProviderOrigin}, so /account/'s own sign-in can't reach them in this run.`
    : ` [ready] Sign-ins: the sign-in provider's development instance, ${syncLocalSignInProviderOrigin}.`
}
const papelizSyncLocalGrantSigningKeyId = 'papeliz-sync-local-workers-grant-key'
// How the Account Worker binds its account databases (the main index and each place's), and the
// Templates Worker each shard of its gallery.
const papelizSyncAccountDatabaseBindingPattern = /^PAPELIZ_ACCOUNT_D1_(S0000|[A-Z]+_S\d{4})$/
const papelizTemplateGalleryShardBindingPattern = /^PAPELIZ_TEMPLATE_GALLERY_S\d{4}$/

// The local Account Worker bills only in the payment provider's test mode. Its four payment settings come
// from one Git-ignored file beside this launcher, filled in by whoever tests billing; the example beside
// it has the test API and the test products, and leaves the two secrets blank. A missing file or an empty
// value leaves that part of billing off. A live key or the live API is refused before anything is
// written, so a local run never reaches live mode. No value is ever printed.
const papelizSyncLocalPaymentSettingsFilePath = path.join(papelizRepositoryRoot, 'build_tools', 'shared', 'launcher', 'papeliz-sync-local-payment-settings.env')
const papelizSyncLocalPaymentSettingsExampleFileName = 'papeliz-sync-local-payment-settings.example.env'
// Local runs allow only test/sandbox payment API endpoints and test-mode keys, never live ones.
const papelizSyncLocalPaymentTestHostPattern = /^(?:test|sandbox)[.-]/i
const papelizSyncLocalPaymentTestApiKeyPattern = /^[a-z0-9]+_test_/i
const papelizSyncLocalPaymentSettingNames = [
  'PAPELIZ_SYNC_PAYMENT_PROVIDER_API_URL',
  'PAPELIZ_SYNC_PLAN_PRODUCT_IDS',
  'PAPELIZ_SYNC_PAYMENT_PROVIDER_API_KEY',
  'PAPELIZ_SYNC_PAYMENT_PROVIDER_WEBHOOK_SECRET',
]

function isPapelizSyncLocalPaymentTestApiUrl(paymentProviderApiUrl) {
  let parsedPaymentApiUrl = null
  try {
    parsedPaymentApiUrl = new URL(paymentProviderApiUrl)
  } catch {
    return false
  }
  if (parsedPaymentApiUrl.username !== '' || parsedPaymentApiUrl.password !== '') return false
  if (parsedPaymentApiUrl.protocol === 'http:' && (parsedPaymentApiUrl.hostname === papelizLoopbackHost || parsedPaymentApiUrl.hostname === 'localhost')) {
    return true
  }
  return parsedPaymentApiUrl.protocol === 'https:' && papelizSyncLocalPaymentTestHostPattern.test(parsedPaymentApiUrl.hostname)
}

// The payment settings for the local Account Worker's .dev.vars, and one status line that names the file
// and the settings, never a value. The API address is always set (the test API or empty), so the live API
// in the Worker's wrangler.jsonc never applies locally.
function readPapelizSyncLocalPaymentSettings() {
  const paymentSettingsFileForDisplay = path.relative(papelizRepositoryRoot, papelizSyncLocalPaymentSettingsFilePath)
  const paymentSettingValues = Object.fromEntries(papelizSyncLocalPaymentSettingNames.map((paymentSettingName) => [paymentSettingName, '']))
  if (!existsSync(papelizSyncLocalPaymentSettingsFilePath)) {
    return {
      paymentDevVars: { PAPELIZ_SYNC_PAYMENT_PROVIDER_API_URL: '' },
      paymentSettingsStatusLine: ` [note] Billing off: ${paymentSettingsFileForDisplay} doesn't exist. To test billing in the payment provider's test mode, copy ${papelizSyncLocalPaymentSettingsExampleFileName} beside it to that name.`,
    }
  }
  const seenPaymentSettingNames = new Set()
  const paymentSettingsFileLines = readFileSync(papelizSyncLocalPaymentSettingsFilePath, 'utf8').split(/\r?\n/)
  for (const [paymentSettingsLineIndex, paymentSettingsLine] of paymentSettingsFileLines.entries()) {
    const trimmedPaymentSettingsLine = paymentSettingsLine.trim()
    if (trimmedPaymentSettingsLine === '' || trimmedPaymentSettingsLine.startsWith('#')) continue
    const paymentSettingNameEnd = trimmedPaymentSettingsLine.indexOf('=')
    const paymentSettingName = paymentSettingNameEnd === -1 ? '' : trimmedPaymentSettingsLine.slice(0, paymentSettingNameEnd).trim()
    // The line itself is never quoted back: a key pasted on its own line must not reach the console.
    if (!papelizSyncLocalPaymentSettingNames.includes(paymentSettingName)) {
      throw new PapelizLauncherError(`${paymentSettingsFileForDisplay}, line ${paymentSettingsLineIndex + 1}: not NAME=value for one of ${papelizSyncLocalPaymentSettingNames.join(', ')}.`)
    }
    if (seenPaymentSettingNames.has(paymentSettingName)) throw new PapelizLauncherError(`${paymentSettingsFileForDisplay} sets ${paymentSettingName} twice.`)
    seenPaymentSettingNames.add(paymentSettingName)
    const paymentSettingValue = trimmedPaymentSettingsLine.slice(paymentSettingNameEnd + 1).trim().replace(/^(['"])(.*)\1$/, '$2')
    // .dev.vars holds each value in single quotes.
    if (paymentSettingValue.includes("'")) throw new PapelizLauncherError(`${paymentSettingsFileForDisplay}: ${paymentSettingName} can't contain a single quote.`)
    paymentSettingValues[paymentSettingName] = paymentSettingValue
  }
  const paymentProviderApiUrl = paymentSettingValues.PAPELIZ_SYNC_PAYMENT_PROVIDER_API_URL.replace(/\/+$/, '')
  if (paymentProviderApiUrl !== '' && !isPapelizSyncLocalPaymentTestApiUrl(paymentProviderApiUrl)) {
    throw new PapelizLauncherError(`${paymentSettingsFileForDisplay}: PAPELIZ_SYNC_PAYMENT_PROVIDER_API_URL must be a test/sandbox https:// endpoint or loopback address. A local run never uses the live API.`)
  }
  const paymentProviderApiKey = paymentSettingValues.PAPELIZ_SYNC_PAYMENT_PROVIDER_API_KEY
  if (paymentProviderApiKey !== '' && !papelizSyncLocalPaymentTestApiKeyPattern.test(paymentProviderApiKey)) {
    throw new PapelizLauncherError(`${paymentSettingsFileForDisplay}: PAPELIZ_SYNC_PAYMENT_PROVIDER_API_KEY is not a test-mode key (expected a <provider>_test_ prefix). A local run never uses a live key.`)
  }
  const planProductIdsText = paymentSettingValues.PAPELIZ_SYNC_PLAN_PRODUCT_IDS
  if (planProductIdsText !== '') {
    let planProductIds = null
    try {
      planProductIds = JSON.parse(planProductIdsText)
    } catch {
      // Reported just below.
    }
    if (typeof planProductIds !== 'object' || planProductIds === null || Array.isArray(planProductIds)) {
      throw new PapelizLauncherError(`${paymentSettingsFileForDisplay}: PAPELIZ_SYNC_PLAN_PRODUCT_IDS is not a JSON object.`)
    }
  }
  const paymentDevVars = { PAPELIZ_SYNC_PAYMENT_PROVIDER_API_URL: paymentProviderApiUrl }
  for (const paymentSettingName of papelizSyncLocalPaymentSettingNames) {
    if (paymentSettingName !== 'PAPELIZ_SYNC_PAYMENT_PROVIDER_API_URL' && paymentSettingValues[paymentSettingName] !== '') paymentDevVars[paymentSettingName] = paymentSettingValues[paymentSettingName]
  }
  // A checkout needs the first three settings; a webhook needs all four.
  const emptyPaymentSettingNames = papelizSyncLocalPaymentSettingNames.filter((paymentSettingName) => paymentSettingValues[paymentSettingName] === '')
  const isLocalCheckoutOn = !emptyPaymentSettingNames.some((paymentSettingName) => paymentSettingName !== 'PAPELIZ_SYNC_PAYMENT_PROVIDER_WEBHOOK_SECRET')
  if (!isLocalCheckoutOn) {
    return { paymentDevVars, paymentSettingsStatusLine: ` [note] Billing off: ${paymentSettingsFileForDisplay} leaves ${emptyPaymentSettingNames.join(', ')} empty.` }
  }
  const localWebhooksDescription = emptyPaymentSettingNames.length === 0 ? 'webhooks on' : 'webhooks off (PAPELIZ_SYNC_PAYMENT_PROVIDER_WEBHOOK_SECRET is empty)'
  return { paymentDevVars, paymentSettingsStatusLine: ` [ready] Billing in the payment provider's test mode, from ${paymentSettingsFileForDisplay}: checkout on, ${localWebhooksDescription}.` }
}

// Made on the first run and kept, so device sessions and their grants outlast a restart.
async function readOrCreatePapelizSyncLocalGrantSigningKey() {
  const grantSigningKeyFilePath = path.join(papelizSyncLocalWorkersStateDirectory, 'papeliz-sync-local-grant-signing-key.json')
  if (existsSync(grantSigningKeyFilePath)) return JSON.parse(readFileSync(grantSigningKeyFilePath, 'utf8'))
  const grantKeyPair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
  const grantSigningKey = {
    grantSigningPrivateJwk: { ...(await crypto.subtle.exportKey('jwk', grantKeyPair.privateKey)), kid: papelizSyncLocalGrantSigningKeyId },
    grantVerifyingPublicJwk: { ...(await crypto.subtle.exportKey('jwk', grantKeyPair.publicKey)), kid: papelizSyncLocalGrantSigningKeyId, alg: 'EdDSA', use: 'sig' },
  }
  writeFileSync(grantSigningKeyFilePath, `${JSON.stringify(grantSigningKey, null, 2)}\n`)
  return grantSigningKey
}

// The Account Worker wraps Standard vault keys with this secret: 32 random bytes as base64url, made on the
// first run and kept, so Standard vaults still open after a restart. Never printed.
function readOrCreatePapelizSyncLocalStandardVaultKeyWrapSecret() {
  const standardVaultKeyWrapSecretFilePath = path.join(papelizSyncLocalWorkersStateDirectory, 'papeliz-sync-local-standard-vault-key-wrap-secret.txt')
  if (existsSync(standardVaultKeyWrapSecretFilePath)) return readFileSync(standardVaultKeyWrapSecretFilePath, 'utf8').trim()
  const standardVaultKeyWrapSecretText = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
  writeFileSync(standardVaultKeyWrapSecretFilePath, `${standardVaultKeyWrapSecretText}\n`)
  return standardVaultKeyWrapSecretText
}

// The Account Worker keys each sign-in's hash in its main account index with this secret: 32 random bytes
// as base64url, made on the first run and kept, so local sign-ins still find their accounts after a
// restart. Never printed.
function readOrCreatePapelizSyncLocalSignInLinkHashSecret() {
  const signInLinkHashSecretFilePath = path.join(papelizSyncLocalWorkersStateDirectory, 'papeliz-sync-local-sign-in-link-hash-secret.txt')
  if (existsSync(signInLinkHashSecretFilePath)) return readFileSync(signInLinkHashSecretFilePath, 'utf8').trim()
  const signInLinkHashSecretText = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
  writeFileSync(signInLinkHashSecretFilePath, `${signInLinkHashSecretText}\n`)
  return signInLinkHashSecretText
}

// The Account Worker keys a chargeback's ban hashes, and the email hash a purchase without an account
// waits under, with this key: 32 random bytes as base64url, made on the first run and kept, so local bans
// and held purchases still match after a restart. Never printed.
function readOrCreatePapelizSyncLocalBanHashKey() {
  const banHashKeyFilePath = path.join(papelizSyncLocalWorkersStateDirectory, 'papeliz-sync-local-ban-hash-key.txt')
  if (existsSync(banHashKeyFilePath)) return readFileSync(banHashKeyFilePath, 'utf8').trim()
  const banHashKeyText = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
  writeFileSync(banHashKeyFilePath, `${banHashKeyText}\n`)
  return banHashKeyText
}

// The Sync Worker signs its pack-transfer links with this key: 32 random bytes as base64url, made on the
// first run and kept, so links handed out before a restart still work after it. Never printed.
function readOrCreatePapelizSyncLocalPackTransferSigningKey() {
  const packTransferSigningKeyFilePath = path.join(papelizSyncLocalWorkersStateDirectory, 'papeliz-sync-local-pack-transfer-signing-key.txt')
  if (existsSync(packTransferSigningKeyFilePath)) return readFileSync(packTransferSigningKeyFilePath, 'utf8').trim()
  const packTransferSigningKeyText = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
  writeFileSync(packTransferSigningKeyFilePath, `${packTransferSigningKeyText}\n`)
  return packTransferSigningKeyText
}

// The Templates Worker keys each account's hash with this secret: 32 random bytes as base64url, made on
// the first run and kept, so local votes and reports still belong to their accounts after a restart.
// Never printed.
function readOrCreatePapelizTemplateGalleryLocalAccountHashSecret() {
  const accountHashSecretFilePath = path.join(papelizSyncLocalWorkersStateDirectory, 'papeliz-template-gallery-local-account-hash-secret.txt')
  if (existsSync(accountHashSecretFilePath)) return readFileSync(accountHashSecretFilePath, 'utf8').trim()
  const accountHashSecretText = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
  writeFileSync(accountHashSecretFilePath, `${accountHashSecretText}\n`)
  return accountHashSecretText
}

// A Worker's generated wrangler.json and, beside it, the .dev.vars that `wrangler dev` reads for it.
function writePapelizSyncLocalWorkerFiles(workerFolderName, workerConfig, workerDevVars) {
  const workerFolder = path.join(papelizSyncLocalWorkersStateDirectory, workerFolderName)
  mkdirSync(workerFolder, { recursive: true })
  const workerConfigFilePath = path.join(workerFolder, 'wrangler.json')
  writeFileSync(workerConfigFilePath, `${JSON.stringify(workerConfig, null, 2)}\n`)
  const devVarsLines = Object.entries(workerDevVars).map(([devVarName, devVarValue]) => `${devVarName}='${devVarValue}'`)
  writeFileSync(path.join(workerFolder, '.dev.vars'), `${devVarsLines.join('\n')}\n`)
  return workerConfigFilePath
}

// `wrangler dev` gives settings and secrets only to its first Worker, and reads every other Worker's
// from a .dev.vars beside that Worker's config. So each Worker runs from a copy of its own
// wrangler.jsonc, made again on every start (its paths made absolute, its Cloudflare routes left out),
// with local settings beside it; the Workers' own folders are never written to. A setting that names an
// address takes the local one in place of papeliz.com's or app.papeliz.com's
// (the production deployment settings): the site's for sign-ins, the app's for where a
// checkout comes back to.
async function preparePapelizSyncLocalWorkers({ webappSyncLocalOrigin, siteSyncLocalOrigin }) {
  const syncWorkspaceRoot = path.join(papelizRepositoryRoot, 'sync')
  const accountWorkerFolder = path.join(syncWorkspaceRoot, 'papeliz-sync-account-worker')
  const vaultWorkerFolder = path.join(syncWorkspaceRoot, 'papeliz-sync-vault-worker')
  const templateGalleryWorkerFolder = path.join(syncWorkspaceRoot, 'papeliz-template-gallery-worker')
  if (
    !existsSync(path.join(accountWorkerFolder, 'wrangler.jsonc')) ||
    !existsSync(path.join(vaultWorkerFolder, 'wrangler.jsonc')) ||
    !existsSync(path.join(templateGalleryWorkerFolder, 'wrangler.jsonc'))
  ) {
    throw new PapelizLauncherError('This checkout has no Papeliz Sync Workers (sync/), so there is nothing to run locally.')
  }
  if (!existsSync(path.join(syncWorkspaceRoot, 'node_modules'))) throw new PapelizLauncherError("Papeliz Sync's packages aren't installed. Run: pnpm --dir sync install")
  // Read first, so a live key, the live API or a sign-in provider off this computer stops the run before
  // any file is written.
  const { paymentDevVars, paymentSettingsStatusLine } = readPapelizSyncLocalPaymentSettings()
  const { syncLocalSignInProviderOrigin } = readPapelizSyncLocalSignInProvider()
  const requireFromAccountWorker = createRequire(path.join(accountWorkerFolder, 'package.json'))
  const wranglerPackageJsonPath = requireFromAccountWorker.resolve('wrangler/package.json')
  const wranglerCommandFilePath = path.join(path.dirname(wranglerPackageJsonPath), JSON.parse(readFileSync(wranglerPackageJsonPath, 'utf8')).bin.wrangler)
  const { experimental_readRawConfig: readWranglerRawConfig } = await import(pathToFileURL(requireFromAccountWorker.resolve('wrangler')).href)
  // Each path in a Worker's config is made absolute: its main module, its D1 migrations and its module
  // aliases (the Templates Worker bundles the webapp's template checks through them).
  const readWorkerConfigForLocalRun = (workerFolder) => {
    const { routes: _cloudflareRoutes, ...workerConfig } = readWranglerRawConfig({ config: path.join(workerFolder, 'wrangler.jsonc') }).rawConfig
    const localWorkerConfig = { ...workerConfig, main: path.resolve(workerFolder, workerConfig.main) }
    if (workerConfig.d1_databases !== undefined) {
      localWorkerConfig.d1_databases = workerConfig.d1_databases.map((d1Database) => ({
        ...d1Database,
        migrations_dir: path.resolve(workerFolder, d1Database.migrations_dir ?? 'migrations'),
      }))
    }
    if (workerConfig.alias !== undefined) {
      localWorkerConfig.alias = Object.fromEntries(
        Object.entries(workerConfig.alias).map(([aliasedModuleName, aliasedModulePath]) => [aliasedModuleName, path.resolve(workerFolder, aliasedModulePath)]),
      )
    }
    return localWorkerConfig
  }
  const accountWorkerConfig = readWorkerConfigForLocalRun(accountWorkerFolder)
  accountWorkerConfig.d1_databases ??= []
  const vaultWorkerConfig = readWorkerConfigForLocalRun(vaultWorkerFolder)
  const templateGalleryWorkerConfig = readWorkerConfigForLocalRun(templateGalleryWorkerFolder)
  // The account databases, each its own local D1 database: the main index and every place's, spares
  // included (sync/README.md, "Account databases").
  const accountDatabases = accountWorkerConfig.d1_databases.filter((d1Database) => papelizSyncAccountDatabaseBindingPattern.test(d1Database.binding ?? ''))
  if (!accountDatabases.some((d1Database) => d1Database.binding === 'PAPELIZ_ACCOUNT_D1_S0000')) {
    throw new PapelizLauncherError("The Account Worker's wrangler.jsonc binds no main account index (PAPELIZ_ACCOUNT_D1_S0000).")
  }
  // The template gallery's shards, each its own local D1 database.
  const templateGalleryShardDatabases = (templateGalleryWorkerConfig.d1_databases ?? []).filter((d1Database) => papelizTemplateGalleryShardBindingPattern.test(d1Database.binding ?? ''))
  if (templateGalleryShardDatabases.length === 0) {
    throw new PapelizLauncherError("The Templates Worker's wrangler.jsonc binds no gallery shard (PAPELIZ_TEMPLATE_GALLERY_S<4 digits>).")
  }

  mkdirSync(papelizSyncLocalWorkersStateDirectory, { recursive: true })
  const { grantSigningPrivateJwk, grantVerifyingPublicJwk } = await readOrCreatePapelizSyncLocalGrantSigningKey()
  const grantPublicKeySetText = JSON.stringify({ keys: [grantVerifyingPublicJwk] })
  const routerConfigFilePath = writePapelizSyncLocalWorkerFiles(
    'papeliz-sync-local-workers-router',
    {
      name: 'papeliz-sync-local-workers-router',
      main: path.join(papelizRepositoryRoot, 'build_tools', 'webapp', 'papeliz-sync-local-workers-router.mjs'),
      compatibility_date: vaultWorkerConfig.compatibility_date,
      services: [
        { binding: 'PAPELIZ_SYNC_ACCOUNT_WORKER', service: accountWorkerConfig.name },
        { binding: 'PAPELIZ_SYNC_VAULT_WORKER', service: vaultWorkerConfig.name },
        { binding: 'PAPELIZ_TEMPLATE_GALLERY_WORKER', service: templateGalleryWorkerConfig.name },
      ],
      durable_objects: { bindings: [{ name: 'PAPELIZ_SYNC_ACCOUNT_DURABLE_OBJECT', class_name: 'PapelizSyncAccountDurableObject', script_name: accountWorkerConfig.name }] },
      d1_databases: accountDatabases,
    },
    {},
  )
  const accountWorkerConfigFilePath = writePapelizSyncLocalWorkerFiles(accountWorkerConfig.name, accountWorkerConfig, {
    PAPELIZ_SYNC_GRANT_SIGNING_PRIVATE_KEY: JSON.stringify(grantSigningPrivateJwk),
    PAPELIZ_SYNC_GRANT_PUBLIC_KEY_SET: grantPublicKeySetText,
    PAPELIZ_SYNC_STANDARD_VAULT_KEY_WRAP_SECRET: readOrCreatePapelizSyncLocalStandardVaultKeyWrapSecret(),
    PAPELIZ_SYNC_SIGN_IN_LINK_HASH_SECRET: readOrCreatePapelizSyncLocalSignInLinkHashSecret(),
    PAPELIZ_SYNC_BAN_HASH_KEY: readOrCreatePapelizSyncLocalBanHashKey(),
    PAPELIZ_SYNC_ALLOWED_SIGN_IN_ORIGINS: siteSyncLocalOrigin,
    // The sign-in page's one-time codes are swapped only from the app's own address.
    PAPELIZ_SYNC_ALLOWED_APP_ORIGINS: webappSyncLocalOrigin,
    PAPELIZ_SYNC_SIGN_IN_TOKEN_ISSUER: syncLocalSignInProviderOrigin,
    PAPELIZ_SYNC_SIGN_IN_JWKS_URL: `${syncLocalSignInProviderOrigin}/.well-known/jwks.json`,
    PAPELIZ_SYNC_CHECKOUT_SUCCESS_URL: `${webappSyncLocalOrigin}/`,
    ...paymentDevVars,
    PAPELIZ_SYNC_LOCAL_RUNTIME_WITHOUT_JURISDICTIONS: 'true',
  })
  const vaultWorkerConfigFilePath = writePapelizSyncLocalWorkerFiles(vaultWorkerConfig.name, vaultWorkerConfig, {
    PAPELIZ_SYNC_GRANT_PUBLIC_KEY_SET: grantPublicKeySetText,
    PAPELIZ_SYNC_PACK_TRANSFER_SIGNING_KEY: readOrCreatePapelizSyncLocalPackTransferSigningKey(),
    PAPELIZ_SYNC_LOCAL_RUNTIME_WITHOUT_JURISDICTIONS: 'true',
  })
  // The same sign-in as the Account Worker's, from the site. Its admin route stays off (no Cloudflare
  // Access here), and Submit and Recheck reach the real GitHub and jsDelivr.
  const templateGalleryWorkerConfigFilePath = writePapelizSyncLocalWorkerFiles(templateGalleryWorkerConfig.name, templateGalleryWorkerConfig, {
    PAPELIZ_TEMPLATE_GALLERY_ACCOUNT_HASH_SECRET: readOrCreatePapelizTemplateGalleryLocalAccountHashSecret(),
    PAPELIZ_TEMPLATE_GALLERY_SNAPSHOT_CACHE_KEY_URL: `${siteSyncLocalOrigin}/api/templates/gallery`,
    PAPELIZ_TEMPLATE_GALLERY_ALLOWED_SIGN_IN_ORIGINS: siteSyncLocalOrigin,
    PAPELIZ_TEMPLATE_GALLERY_SIGN_IN_TOKEN_ISSUER: syncLocalSignInProviderOrigin,
    PAPELIZ_TEMPLATE_GALLERY_SIGN_IN_JWKS_URL: `${syncLocalSignInProviderOrigin}/.well-known/jwks.json`,
  })
  return {
    wranglerCommandFilePath,
    accountDatabases,
    accountWorkerConfigFilePath,
    paymentSettingsStatusLine,
    templateGalleryShardDatabases,
    templateGalleryWorkerConfigFilePath,
    workerConfigFilePaths: [routerConfigFilePath, accountWorkerConfigFilePath, vaultWorkerConfigFilePath, templateGalleryWorkerConfigFilePath],
  }
}

// One of sync-local's three servers: its output goes to the console, each line marked with its name,
// and to its own log.
function startPapelizSyncLocalServer({ serverName, command, args, cwd, extraEnvironment = {} }) {
  mkdirSync(papelizLauncherLogDirectory, { recursive: true })
  const logFilePath = path.join(papelizLauncherLogDirectory, `papeliz-launcher-webapp-sync-local-${serverName}.log`)
  const logStream = createWriteStream(logFilePath, { flags: 'a' })
  logStream.write(`\n=== ${new Date().toISOString()} ${command} ${args.join(' ')}\n`)
  console.log(` [log] ${path.relative(papelizRepositoryRoot, logFilePath)}`)
  const specification = commandSpawnSpecification(command, args)
  const childProcess = spawn(specification.command, specification.args, {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsVerbatimArguments: specification.verbatim,
    env: { ...papelizChildEnvironment, FORCE_COLOR: '1', ...extraEnvironment },
  })
  for (const [childOutputStream, consoleStream] of [[childProcess.stdout, process.stdout], [childProcess.stderr, process.stderr]]) {
    createInterface({ input: childOutputStream }).on('line', (outputLine) => {
      consoleStream.write(`[${serverName}] ${outputLine}\n`)
      logStream.write(`${outputLine}\n`)
    })
  }
  const serverExit = new Promise((resolve) => {
    childProcess.on('error', (error) => {
      console.error(` [error] ${serverName}: ${error.message}`)
      resolve(1)
    })
    childProcess.on('exit', (code) => {
      logStream.end()
      resolve(code ?? 1)
    })
  })
  return { serverName, childProcess, serverExit }
}

// The Workers' routes, as papeliz.com has them in front of the website.
const papelizSyncLocalWorkersRoutePathPrefixes = ['/api/account/', '/api/sync/', '/api/templates/']

// The site's local address for sync-local: the site's dev server behind it, with the Workers' routes
// handed to the local Workers, as on papeliz.com. Every request keeps its Host, so the Workers and the
// site's dev server see this address, and WebSockets (the site's hot reload) pass through. A request on
// localhost goes back to the loopback IP first, as on the app's address: the sign-in provider's
// development instance and the Account Worker know only that one.
async function startPapelizSyncLocalSiteFront({ siteFrontPort, siteDevServerPort, localWorkersRouterPort }) {
  const selectSiteFrontTargetPort = (siteFrontRequestUrl) =>
    papelizSyncLocalWorkersRoutePathPrefixes.some((workersRoutePathPrefix) => siteFrontRequestUrl.startsWith(workersRoutePathPrefix)) ? localWorkersRouterPort : siteDevServerPort
  const readLocalhostRedirectLocation = (siteFrontRequest) => {
    const localhostRequestHostMatch = /^localhost(:\d+)?$/i.exec(siteFrontRequest.headers.host ?? '')
    return localhostRequestHostMatch ? `http://${papelizLoopbackHost}${localhostRequestHostMatch[1] ?? ''}${siteFrontRequest.url ?? '/'}` : null
  }
  const forwardSiteFrontRequest = (siteFrontRequest) =>
    sendHttpRequest({
      host: papelizLoopbackHost,
      port: selectSiteFrontTargetPort(siteFrontRequest.url ?? '/'),
      method: siteFrontRequest.method,
      path: siteFrontRequest.url,
      headers: siteFrontRequest.headers,
    })
  // A response's status line and headers as raw text, for a socket the front writes itself.
  const formatRawResponseHead = (targetResponse) => {
    const rawHeaderLines = []
    for (let rawHeaderIndex = 0; rawHeaderIndex < targetResponse.rawHeaders.length; rawHeaderIndex += 2) {
      rawHeaderLines.push(`${targetResponse.rawHeaders[rawHeaderIndex]}: ${targetResponse.rawHeaders[rawHeaderIndex + 1]}\r\n`)
    }
    return `HTTP/1.1 ${targetResponse.statusCode} ${targetResponse.statusMessage}\r\n${rawHeaderLines.join('')}\r\n`
  }

  const siteFrontServer = createHttpServer((siteFrontRequest, siteFrontResponse) => {
    const localhostRedirectLocation = readLocalhostRedirectLocation(siteFrontRequest)
    if (localhostRedirectLocation !== null) {
      siteFrontResponse.writeHead(307, { Location: localhostRedirectLocation }).end()
      return
    }
    const targetRequest = forwardSiteFrontRequest(siteFrontRequest)
    targetRequest.on('response', (targetResponse) => {
      siteFrontResponse.writeHead(targetResponse.statusCode ?? 502, targetResponse.statusMessage, targetResponse.rawHeaders)
      targetResponse.pipe(siteFrontResponse)
    })
    targetRequest.on('error', () => {
      if (siteFrontResponse.headersSent) siteFrontResponse.destroy()
      else siteFrontResponse.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }).end("The site's dev server or the local Workers did not answer.")
    })
    siteFrontRequest.pipe(targetRequest)
  })
  siteFrontServer.on('upgrade', (siteFrontRequest, siteFrontSocket, siteFrontHead) => {
    siteFrontSocket.on('error', () => siteFrontSocket.destroy())
    if (readLocalhostRedirectLocation(siteFrontRequest) !== null) {
      siteFrontSocket.destroy()
      return
    }
    const targetRequest = forwardSiteFrontRequest(siteFrontRequest)
    targetRequest.on('upgrade', (targetResponse, targetSocket, targetHead) => {
      targetSocket.on('error', () => siteFrontSocket.destroy())
      siteFrontSocket.on('close', () => targetSocket.destroy())
      siteFrontSocket.write(formatRawResponseHead(targetResponse))
      if (targetHead.length > 0) siteFrontSocket.write(targetHead)
      if (siteFrontHead.length > 0) targetSocket.write(siteFrontHead)
      targetSocket.pipe(siteFrontSocket).pipe(targetSocket)
    })
    // A refused upgrade comes back as an ordinary response: its status alone, and the connection closed.
    targetRequest.on('response', (targetResponse) => {
      targetResponse.resume()
      siteFrontSocket.end(`HTTP/1.1 ${targetResponse.statusCode} ${targetResponse.statusMessage}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
    })
    targetRequest.on('error', () => siteFrontSocket.destroy())
    targetRequest.end()
  })
  await new Promise((resolve, reject) => {
    siteFrontServer.once('error', reject)
    siteFrontServer.listen(siteFrontPort, papelizLoopbackHost, resolve)
  })
  const serverExit = new Promise((resolve) => siteFrontServer.once('close', () => resolve(0)))
  return { serverName: 'site-front', siteFrontServer, serverExit }
}

function stopPapelizSyncLocalServers(syncLocalServers) {
  for (const { childProcess, siteFrontServer } of syncLocalServers) {
    if (siteFrontServer !== undefined) {
      siteFrontServer.close()
      siteFrontServer.closeAllConnections()
      continue
    }
    if (childProcess.exitCode !== null || childProcess.pid === undefined) continue
    // pnpm and wrangler each start their own server process; stop the whole tree.
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(childProcess.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true })
    else childProcess.kill('SIGTERM')
  }
}

async function runPapelizSyncLocalWorkersTarget(launcherRequest, launcherTarget, webappScriptArguments) {
  const webappSyncLocalOrigin = papelizLoopbackOrigin(launcherTarget.port)
  const siteSyncLocalOrigin = papelizLoopbackOrigin(papelizSyncLocalSiteFrontPort)
  const localWorkersRouterOrigin = papelizLoopbackOrigin(papelizSyncLocalWorkersRouterPort)
  const siteDevServerOrigin = papelizLoopbackOrigin(papelizSiteLocalPort)
  const stateDirectoryForDisplay = path.relative(papelizRepositoryRoot, papelizSyncLocalWorkersStateDirectory)
  if (launcherRequest.dryRun) {
    console.log(` [plan] Write each Worker's local config and .dev.vars into ${stateDirectoryForDisplay}/ (Git-ignored), with a made-up grant signing key, Standard vault key wrap secret, sign-in link hash secret, ban hash key and pack-transfer signing key kept there; sign-ins accepted from ${siteSyncLocalOrigin}, checkouts back to ${webappSyncLocalOrigin}/`)
    console.log(` [plan] Give the local Account Worker the payment provider's test-mode settings from ${path.relative(papelizRepositoryRoot, papelizSyncLocalPaymentSettingsFilePath)} (Git-ignored), refusing a live key or the live API:`)
    console.log(readPapelizSyncLocalPaymentSettings().paymentSettingsStatusLine)
    console.log(describePapelizSyncLocalSignInProvider({ allowUnset: true }))
    console.log(` [plan] wrangler d1 migrations apply <each account database (the main index and every place's, spares included) and template gallery shard> --local, then wrangler dev with the router, Account, Sync and Templates Workers on ${localWorkersRouterOrigin}`)
    console.log(` [plan] ${papelizSiteAppOriginVariableName}=${papelizSiteDevServerEnvironment[papelizSiteAppOriginVariableName]} pnpm run site:dev ${nextServerArguments(papelizSiteLocalPort).join(' ')} (unless a server already answers on ${papelizSiteLocalPort})`)
    console.log(` [plan] The site's address, ${siteSyncLocalOrigin}/: ${papelizSyncLocalWorkersRoutePathPrefixes.join(', ')} to ${localWorkersRouterOrigin}, everything else to ${siteDevServerOrigin}`)
    console.log(` [plan] ${papelizWebappSiteOriginVariableName}=${siteSyncLocalOrigin} pnpm ${webappScriptArguments.join(' ')}, with the real Sync engine at ${launcherTargetUrl(launcherTarget)} and the Workers' routes on ${localWorkersRouterOrigin}`)
    return 0
  }
  await requireFreePort(launcherTarget)
  if (!(await isLoopbackPortFree(papelizSyncLocalWorkersRouterPort))) {
    throw new PapelizLauncherError(`Port ${papelizSyncLocalWorkersRouterPort} is already in use. The local Sync Workers may already be running at ${localWorkersRouterOrigin}`)
  }
  if (!(await isLoopbackPortFree(papelizSyncLocalSiteFrontPort))) {
    throw new PapelizLauncherError(`Port ${papelizSyncLocalSiteFrontPort} is already in use. The site's address for local Sync may already be running at ${siteSyncLocalOrigin}`)
  }
  const preparedLocalWorkers = await preparePapelizSyncLocalWorkers({ webappSyncLocalOrigin, siteSyncLocalOrigin })
  console.log(` [ready] Local Workers' configs and settings in ${stateDirectoryForDisplay}/`)
  console.log(preparedLocalWorkers.paymentSettingsStatusLine)
  console.log(describePapelizSyncLocalSignInProvider())
  // Each account database, and each shard of the template gallery, gets the migrations its binding names.
  // CI makes wrangler apply them without asking first.
  const localShardMigrations = [
    ...preparedLocalWorkers.accountDatabases.map((shardDatabase) => ({
      shardDatabase,
      shardKindDescription: 'account database',
      workerConfigFilePath: preparedLocalWorkers.accountWorkerConfigFilePath,
    })),
    ...preparedLocalWorkers.templateGalleryShardDatabases.map((shardDatabase) => ({
      shardDatabase,
      shardKindDescription: 'template gallery shard',
      workerConfigFilePath: preparedLocalWorkers.templateGalleryWorkerConfigFilePath,
    })),
  ]
  for (const { shardDatabase, shardKindDescription, workerConfigFilePath } of localShardMigrations) {
    const shardDescription = `${shardKindDescription} ${shardDatabase.database_name} (${shardDatabase.binding})`
    const migrationsExitCode = await runForeground(
      process.execPath,
      [preparedLocalWorkers.wranglerCommandFilePath, 'd1', 'migrations', 'apply', shardDatabase.database_name, '--local', '--persist-to', papelizSyncLocalWranglerStateDirectory, '-c', workerConfigFilePath],
      { cwd: papelizSyncLocalWorkersStateDirectory, extraEnvironment: { CI: 'true' } },
    )
    if (migrationsExitCode !== 0) throw new PapelizLauncherError(`Applying the migrations to the local ${shardDescription} failed.`)
    console.log(` [ready] The local ${shardDescription} has every migration`)
  }

  const syncLocalServers = []
  const stopSyncLocalServers = () => stopPapelizSyncLocalServers(syncLocalServers)
  process.once('exit', stopSyncLocalServers)
  // Ctrl+C reaches every server from the same console; the launcher waits for them to finish.
  let stopRequested = false
  process.once('SIGINT', () => { stopRequested = true })
  process.once('SIGTERM', () => {
    stopRequested = true
    stopSyncLocalServers()
  })

  const localWorkersServer = startPapelizSyncLocalServer({
    serverName: 'workers',
    command: process.execPath,
    args: [
      preparedLocalWorkers.wranglerCommandFilePath,
      'dev',
      ...preparedLocalWorkers.workerConfigFilePaths.flatMap((workerConfigFilePath) => ['-c', workerConfigFilePath]),
      '--ip', papelizLoopbackHost,
      '--port', String(papelizSyncLocalWorkersRouterPort),
      '--persist-to', papelizSyncLocalWranglerStateDirectory,
      '--show-interactive-dev-session=false',
    ],
    cwd: papelizSyncLocalWorkersStateDirectory,
    extraEnvironment: { WRANGLER_SEND_METRICS: 'false' },
  })
  syncLocalServers.push(localWorkersServer)
  if (!(await waitForUrl(localWorkersRouterOrigin, () => localWorkersServer.childProcess.exitCode === null))) {
    stopSyncLocalServers()
    throw new PapelizLauncherError('The local Sync Workers did not start; see the workers log.')
  }
  console.log(` [ready] Local Account, Sync and Templates Workers at ${localWorkersRouterOrigin}`)

  // The plain `site start` hands its dev server the same app address, so one already running serves
  // /account/ just as one started here does.
  if (await isLoopbackPortFree(papelizSiteLocalPort)) {
    syncLocalServers.push(startPapelizSyncLocalServer({
      serverName: 'site',
      command: pnpmExecutable,
      args: ['run', 'site:dev', ...nextServerArguments(papelizSiteLocalPort)],
      cwd: papelizRepositoryRoot,
      extraEnvironment: papelizSiteDevServerEnvironment,
    }))
  } else {
    console.log(` [note] A server already answers on ${papelizSiteLocalPort}; the website and /account/ come from it (the site's dev server).`)
  }
  syncLocalServers.push(await startPapelizSyncLocalSiteFront({
    siteFrontPort: papelizSyncLocalSiteFrontPort,
    siteDevServerPort: papelizSiteLocalPort,
    localWorkersRouterPort: papelizSyncLocalWorkersRouterPort,
  }))
  console.log(` [ready] The site's address, with the local Workers' routes: ${siteSyncLocalOrigin}`)
  const webappServer = startPapelizSyncLocalServer({
    serverName: 'webapp',
    command: pnpmExecutable,
    args: webappScriptArguments,
    cwd: papelizRepositoryRoot,
    extraEnvironment: {
      [papelizSyncLocalWorkersOriginVariableName]: localWorkersRouterOrigin,
      [papelizWebappSiteOriginVariableName]: siteSyncLocalOrigin,
    },
  })
  syncLocalServers.push(webappServer)
  const webappUrl = launcherTargetUrl(launcherTarget)
  waitForUrl(webappUrl, () => webappServer.childProcess.exitCode === null).then((webappAnswered) => {
    if (!webappAnswered) return
    console.log(` [ready] Papeliz with Sync against local Workers: ${webappUrl}  (Ctrl+C to stop)`)
    console.log(` [ready] Sign-in page on the site's own address: ${siteSyncLocalOrigin}/account/`)
    console.log(` [note] Plans: GET ${webappSyncLocalOrigin}/papeliz-sync-local-workers/account-plan lists the local accounts;`)
    console.log('        POST {"syncPlanName":"standard"} to it gives every local account a plan (free, plus, pro, or null for none).')
    if (launcherRequest.openBrowser) openUrlInBrowser(webappUrl)
  })

  const { stoppedServerName, stoppedServerExitCode } = await Promise.race(
    syncLocalServers.map(({ serverName, serverExit }) => serverExit.then((serverExitCode) => ({ stoppedServerName: serverName, stoppedServerExitCode: serverExitCode }))),
  )
  if (!stopRequested) console.log(` [note] The ${stoppedServerName} server stopped (exit ${stoppedServerExitCode}); stopping the others.`)
  stopSyncLocalServers()
  return stopRequested ? 0 : stoppedServerExitCode
}

async function runPapelizLauncher(argv) {
  const launcherRequest = parsePapelizLauncherArguments(argv)
  if (launcherRequest.help) {
    printPapelizLauncherHelp(launcherRequest)
    return 0
  }

  const launcherTarget = launcherRequest.target
    ? resolvePapelizLauncherTarget(launcherRequest, launcherRequest.target)
    : launcherRequest.dryRun
      ? launcherTargetsFor(launcherRequest)[0]
      : await chooseLauncherTargetFromMenu(launcherRequest)
  const dryRunNote = launcherRequest.dryRun ? ' · dry run' : ''
  console.log(
    `\n Papeliz · ${launcherRequest.surfaceName} · ${launcherRequest.action} · ${launcherTarget.name} · ${launcherRequest.platform}${dryRunNote}\n`,
  )

  checkNodeVersion()
  if (launcherTarget.isRustToolchainRequired) checkRustToolchain()

  if (launcherTarget.staticDirectory) {
    if (launcherRequest.dryRun) {
      console.log(` [plan] Serve ${launcherTarget.staticDirectory} at ${launcherTargetUrl(launcherTarget)}`)
      return 0
    }
    await requireFreePort(launcherTarget)
    return serveStaticDirectory(launcherTarget, launcherRequest)
  }

  await ensurePnpm(launcherRequest)
  const rootPackageJson = await ensureWorkspaceDependencies(launcherRequest)
  const rootScriptArguments = ['run', launcherTarget.rootScript]
  if (launcherTarget.port) rootScriptArguments.push(...launcherTarget.serverArguments(launcherTarget.port))
  const rootScriptIsReady = Boolean(rootPackageJson?.scripts?.[launcherTarget.rootScript])
  if (launcherTarget.isSyncLocalWorkersTarget && rootScriptIsReady) return runPapelizSyncLocalWorkersTarget(launcherRequest, launcherTarget, rootScriptArguments)

  if (launcherRequest.dryRun) {
    const serverEnvironmentAssignments = Object.entries(launcherTarget.serverEnvironment ?? {}).map(([variableName, variableValue]) => `${variableName}=${variableValue} `)
    console.log(` [plan] ${serverEnvironmentAssignments.join('')}pnpm ${rootScriptArguments.join(' ')}`)
    if (!rootScriptIsReady) console.log(` [note] The root package.json has no "${launcherTarget.rootScript}" script yet.`)
    return 0
  }
  if (!rootScriptIsReady) {
    throw new PapelizLauncherError(
      `Not set up yet: the root package.json has no "${launcherTarget.rootScript}" script.\n`
      + ` ${papelizLauncherSurfaces[launcherRequest.surfaceName].missingScriptHint}`,
    )
  }
  if (!launcherTarget.port) return runForeground(pnpmExecutable, rootScriptArguments)

  await requireFreePort(launcherTarget)
  return runLoggedServer(pnpmExecutable, rootScriptArguments, { launcherRequest, launcherTarget })
}

runPapelizLauncher(process.argv.slice(2)).then(
  (exitCode) => process.exit(exitCode),
  (error) => {
    console.error(`\n [error] ${error.message}`)
    process.exit(error instanceof PapelizLauncherError ? error.exitCode : 1)
  },
)
