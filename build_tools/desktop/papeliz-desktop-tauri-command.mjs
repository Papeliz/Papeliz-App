// Runs the Tauri CLI for the Papeliz desktop app (app/desktop) with the settings that live elsewhere
// in the repository:
// - the desktop Content-Security-Policy, from the webapp's own module (one source for the web, the
//   desktop page's <meta> and the desktop app's header);
// - the release channel, `--release-channel stable|nightly` (or VITE_PAPELIZ_RELEASE_CHANNEL already set), which
//   `build` needs: Stable for the Microsoft Store's MSIX, Nightly for the downloaded `.exe`
//   (build_tools/shared/release-channel/papeliz-release-channel-option.mjs). A build writes the channel beside the
//   exe (target/release/papeliz-desktop-release-channel.json), and the MSIX packs only a Stable build. A Nightly build
//   is "Papeliz Nightly", with its own app ID and Nightly's version, so it installs beside Stable with its own settings
//   (build_tools/shared/release-channel/papeliz-nightly-release-version.mjs).
//
// `build` first builds the webapp into app/desktop/papeliz-desktop-webapp-build/app/, apart from the
// webapp's own dist/, so a desktop build never touches what the web deploy uses. Both `dev` and `build`
// hand the webapp the desktop app's side of its desktop contract (PAPELIZ_WEBAPP_DESKTOP_PLATFORM_ENTRY). Before Tauri
// builds the exe, the built web files are checked for the eye previewer, a developer tool, and the build stops if it's
// there (build_tools/shared/eye-previewer/papeliz-check-release-build-has-no-eye-previewer.mjs). The note beside the
// exe records that check for the MSIX pack.
//
// `build-recording-devtools` is `build` for filming only: the app with DevTools (the Cargo feature
// papeliz-recording-devtools), compiled apart in app/desktop/target/papeliz-recording-devtools/, with its
// installer renamed `<name>-recording-devtools-setup.exe`. It is never published; `build` always leaves DevTools out.
//
// Usage: node build_tools/desktop/papeliz-desktop-tauri-command.mjs <dev|build|build-recording-devtools> [--release-channel stable|nightly] [Tauri CLI options]
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { papelizDesktopPlatformEntryVariableName } from '../webapp/papeliz-desktop-platform-vite-plugin.mjs'
import { buildPapelizDesktopContentSecurityPolicy } from '../webapp/papeliz-webapp-content-security-policy.mjs'
import {
  choosePapelizReleaseChannel,
  papelizReleaseChannelVariableName,
  takePapelizReleaseChannelOption,
} from '../shared/release-channel/papeliz-release-channel-option.mjs'
import { stopReleaseBuildUnlessEyePreviewerLeftOut } from '../shared/eye-previewer/papeliz-check-release-build-has-no-eye-previewer.mjs'
import { describePapelizDesktopReleaseChannelTauriSettings } from '../shared/release-channel/papeliz-nightly-release-version.mjs'

const repositoryRootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const desktopAppDirectory = path.join(repositoryRootDirectory, 'app', 'desktop')
const desktopWebappBuildDirectory = path.join(desktopAppDirectory, 'papeliz-desktop-webapp-build', 'app')
const desktopGeneratedTauriConfigFile = path.join(desktopAppDirectory, 'papeliz-desktop-tauri-generated.conf.json')
// The webapp's Vite build and dev server read this to resolve `virtual:papeliz-desktop-platform` to the
// desktop app's side (build_tools/webapp/papeliz-desktop-platform-vite-plugin.mjs).
const desktopPlatformEntryFile = path.join(desktopAppDirectory, 'papeliz-desktop-platform', 'papeliz-desktop-platform-tauri.ts')
process.env[papelizDesktopPlatformEntryVariableName] = desktopPlatformEntryFile

function quoteWindowsCommandLineArgument(commandArgument) {
  return /[\s"]/.test(commandArgument) ? `"${commandArgument.replaceAll('"', '\\"')}"` : commandArgument
}

function runPapelizDesktopStep(commandName, commandArguments) {
  // pnpm is a .cmd file on Windows, which only a shell starts, so it gets one quoted command line.
  const stepResult =
    process.platform === 'win32'
      ? spawnSync([commandName, ...commandArguments].map(quoteWindowsCommandLineArgument).join(' '), {
          cwd: repositoryRootDirectory,
          stdio: 'inherit',
          shell: true,
        })
      : spawnSync(commandName, commandArguments, { cwd: repositoryRootDirectory, stdio: 'inherit' })
  if (stepResult.status !== 0) process.exit(stepResult.status ?? 1)
}

const papelizDesktopCommandUsage =
  'Usage: node build_tools/desktop/papeliz-desktop-tauri-command.mjs <dev|build|build-recording-devtools> [--release-channel stable|nightly] [Tauri CLI options]'
const [papelizDesktopCommandName, ...papelizDesktopCommandOptions] = process.argv.slice(2)
if (papelizDesktopCommandName !== 'dev' && papelizDesktopCommandName !== 'build' && papelizDesktopCommandName !== 'build-recording-devtools') {
  console.error(papelizDesktopCommandUsage)
  process.exit(1)
}
let desktopReleaseChannel
let tauriCommandOptions
try {
  const { namedReleaseChannel, remainingCommandOptions } = takePapelizReleaseChannelOption(papelizDesktopCommandOptions)
  desktopReleaseChannel = choosePapelizReleaseChannel(namedReleaseChannel, process.env)
  tauriCommandOptions = remainingCommandOptions
} catch (releaseChannelError) {
  console.error(`${releaseChannelError.message}
${papelizDesktopCommandUsage}`)
  process.exit(1)
}
// A copy people install is built for its channel, so the release build always names one.
if (papelizDesktopCommandName === 'build' && desktopReleaseChannel === null) {
  console.error(`Name the release channel: --release-channel stable (the Microsoft Store's MSIX) or nightly (the downloaded .exe).
${papelizDesktopCommandUsage}`)
  process.exit(1)
}
if (desktopReleaseChannel !== null) process.env[papelizReleaseChannelVariableName] = desktopReleaseChannel
const isRecordingDevtoolsBuild = papelizDesktopCommandName === 'build-recording-devtools'
const tauriCommandName = isRecordingDevtoolsBuild ? 'build' : papelizDesktopCommandName

// Its own Cargo target folder, so target/release/ always holds the build without DevTools, which the
// MSIX packs (papeliz-desktop-msix-pack.mjs).
const recordingDevtoolsTargetDirectory = path.join(desktopAppDirectory, 'target', 'papeliz-recording-devtools')
const recordingDevtoolsInstallerDirectory = path.join(recordingDevtoolsTargetDirectory, 'release', 'bundle', 'nsis')
const recordingDevtoolsTauriOptions = ['--features', 'papeliz-recording-devtools', '--bundles', 'nsis']
if (isRecordingDevtoolsBuild) process.env.CARGO_TARGET_DIR = recordingDevtoolsTargetDirectory

// A Nightly build installs beside Stable as its own app: its own name, app ID and version over tauri.conf.json's. A
// Stable build, which the MSIX packs, adds nothing (build_tools/shared/release-channel/papeliz-nightly-release-version.mjs).
const desktopReleaseChannelTauriSettings =
  tauriCommandName === 'build'
    ? describePapelizDesktopReleaseChannelTauriSettings(
        desktopReleaseChannel,
        JSON.parse(readFileSync(path.join(desktopAppDirectory, 'tauri.conf.json'), 'utf8')),
        new Date(),
      )
    : {}
if (desktopReleaseChannelTauriSettings.productName !== undefined) {
  console.log(
    `Nightly: ${desktopReleaseChannelTauriSettings.productName} ${desktopReleaseChannelTauriSettings.version}, app ID ${desktopReleaseChannelTauriSettings.identifier}`,
  )
}
const desktopGeneratedTauriConfig = {
  ...desktopReleaseChannelTauriSettings,
  app: { security: { csp: buildPapelizDesktopContentSecurityPolicy() } },
}
writeFileSync(desktopGeneratedTauriConfigFile, `${JSON.stringify(desktopGeneratedTauriConfig, null, 2)}\n`)

if (tauriCommandName === 'build') {
  runPapelizDesktopStep('pnpm', [
    '--filter',
    '@papeliz/webapp',
    'exec',
    'vite',
    'build',
    '--outDir',
    desktopWebappBuildDirectory,
    '--emptyOutDir',
  ])
  stopReleaseBuildUnlessEyePreviewerLeftOut(desktopWebappBuildDirectory, 'The desktop build')
  if (isRecordingDevtoolsBuild) console.log('Recording build: DevTools on. Never publish it.')
  if (desktopReleaseChannel !== null) console.log(`Release channel: ${desktopReleaseChannel}`)
}

runPapelizDesktopStep('pnpm', [
  '--filter',
  '@papeliz/desktop',
  'exec',
  'tauri',
  tauriCommandName,
  '--config',
  desktopGeneratedTauriConfigFile,
  ...(isRecordingDevtoolsBuild ? recordingDevtoolsTauriOptions : []),
  ...tauriCommandOptions,
])

// The release build's channel, beside the exe it made, for the MSIX pack to check (papeliz-desktop-msix-pack.mjs), and
// that its web files passed the eye previewer check above, which stops the build before here when they don't.
if (papelizDesktopCommandName === 'build') {
  const desktopReleaseFolder = path.join(process.env.CARGO_TARGET_DIR || path.join(desktopAppDirectory, 'target'), 'release')
  mkdirSync(desktopReleaseFolder, { recursive: true })
  writeFileSync(path.join(desktopReleaseFolder, 'papeliz-desktop-release-channel.json'), `${JSON.stringify({ papelizReleaseChannel: desktopReleaseChannel, papelizEyePreviewerLeftOut: true }, null, 2)}
`)
}

// `Papeliz_1.0.0_x64-setup.exe` becomes `Papeliz_1.0.0_x64-recording-devtools-setup.exe`,
// replacing the last recording build's, so it can't be taken for the release installer.
if (isRecordingDevtoolsBuild) {
  for (const recordingDevtoolsInstallerName of readdirSync(recordingDevtoolsInstallerDirectory)) {
    if (!recordingDevtoolsInstallerName.endsWith('-setup.exe') || recordingDevtoolsInstallerName.endsWith('-recording-devtools-setup.exe')) continue
    const renamedRecordingDevtoolsInstallerFile = path.join(
      recordingDevtoolsInstallerDirectory,
      recordingDevtoolsInstallerName.replace(/-setup\.exe$/, '-recording-devtools-setup.exe'),
    )
    renameSync(path.join(recordingDevtoolsInstallerDirectory, recordingDevtoolsInstallerName), renamedRecordingDevtoolsInstallerFile)
    console.log(`Recording build installer: ${path.relative(repositoryRootDirectory, renamedRecordingDevtoolsInstallerFile)}`)
  }
}
