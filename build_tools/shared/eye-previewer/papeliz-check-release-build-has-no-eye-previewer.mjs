// Checks that a release build leaves out the eye previewer, the top bar's Preview States button and the made-up states
// it shows. The previewer is a developer tool: app/web/src/modules/workspace/papeliz-top-bar-previewer-slot.tsx loads
// it only when `import.meta.env.DEV` is true, which a production build makes false. A build run with
// NODE_ENV=development, or a change to that slot, would carry it into a release, so every release build command runs
// this on the web app files it packs, before they're packed:
// - `pnpm webapp:build`, on app/web/dist/ (and so `pnpm deploy:assemble`);
// - `pnpm desktop:build` and `desktop:build:nightly`, on app/desktop/papeliz-desktop-webapp-build/app/, before Tauri
//   builds the exe (build_tools/desktop/papeliz-desktop-tauri-command.mjs), and `pnpm desktop:msix` again on that
//   folder (build_tools/desktop/papeliz-desktop-msix-pack.mjs);
// - `pnpm mobile:android:build:release` and `mobile:android:build:nightly`, on app/mobile/papeliz-mobile-webapp-build/app/,
//   before Tauri builds the App Bundle or APK (build_tools/mobile/papeliz-mobile-tauri-command.mjs).
// The built exe, App Bundle and APK hold the web files compressed, so the files are checked before they're packed.
//
// The markers are text only the previewer's own modules carry, which a production build of the app never holds:
// the button's title, its lazily loaded file's name, and IDs of the made-up vaults and keys it shows. The app's own
// code that the previewer shares (the made-up vaults' ID prefix, which the app uses to keep them out of its records)
// is not a marker.
//
// Usage: node build_tools/shared/eye-previewer/papeliz-check-release-build-has-no-eye-previewer.mjs <web build folder>...
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Text in a built file that only the previewer carries.
export const papelizEyePreviewerFileTextMarkers = [
  // The button's title (papeliz-top-bar-previewer-button.tsx).
  'Preview States (development builds only)',
  // The made-up vaults and key the previewer opens (papeliz-workspace-eye-previewer.ts and its sections).
  'papeliz-eye-previewer-encrypted-garden',
  'papeliz-eye-previewer-made-up-key',
  'papeliz-eye-previewer-sync-vault',
]

// A built file's name that only the previewer's lazily loaded modules give it.
export const papelizEyePreviewerFileNameMarkers = ['papeliz-top-bar-previewer-button', 'papeliz-workspace-eye-previewer']

function listPapelizReleaseBuildFiles(releaseBuildFolder) {
  return readdirSync(releaseBuildFolder, { withFileTypes: true }).flatMap((releaseBuildEntry) => {
    const releaseBuildEntryPath = path.join(releaseBuildFolder, releaseBuildEntry.name)
    return releaseBuildEntry.isDirectory() ? listPapelizReleaseBuildFiles(releaseBuildEntryPath) : [releaseBuildEntryPath]
  })
}

// Every place the previewer shows in a built folder: each file, and the marker found in its name or its text.
export function findPapelizEyePreviewerInReleaseBuild(releaseBuildFolder) {
  if (!existsSync(releaseBuildFolder) || !statSync(releaseBuildFolder).isDirectory()) {
    throw new Error(`No release build at ${releaseBuildFolder}: build it first.`)
  }
  const releaseBuildFiles = listPapelizReleaseBuildFiles(releaseBuildFolder)
  if (releaseBuildFiles.length === 0) throw new Error(`No files in ${releaseBuildFolder}: build it first.`)
  const eyePreviewerFindings = []
  for (const releaseBuildFile of releaseBuildFiles) {
    const releaseBuildRelativeFilePath = path.relative(releaseBuildFolder, releaseBuildFile).split(path.sep).join('/')
    const releaseBuildFileName = path.basename(releaseBuildFile)
    for (const fileNameMarker of papelizEyePreviewerFileNameMarkers) {
      if (releaseBuildFileName.includes(fileNameMarker)) eyePreviewerFindings.push({ releaseBuildRelativeFilePath, eyePreviewerMarker: `its name, ${fileNameMarker}` })
    }
    // Read as single bytes, so a picture or font can't fail the read; every marker is plain ASCII.
    const releaseBuildFileText = readFileSync(releaseBuildFile, 'latin1')
    for (const fileTextMarker of papelizEyePreviewerFileTextMarkers) {
      if (releaseBuildFileText.includes(fileTextMarker)) eyePreviewerFindings.push({ releaseBuildRelativeFilePath, eyePreviewerMarker: `"${fileTextMarker}"` })
    }
  }
  return { releaseBuildFileCount: releaseBuildFiles.length, eyePreviewerFindings }
}

// For the release build commands: stops the build, with what was found, when the previewer is in its web files.
export function stopReleaseBuildUnlessEyePreviewerLeftOut(releaseBuildFolder, releaseBuildName) {
  let eyePreviewerSearch
  try {
    eyePreviewerSearch = findPapelizEyePreviewerInReleaseBuild(releaseBuildFolder)
  } catch (eyePreviewerSearchError) {
    console.error(`${releaseBuildName}: ${eyePreviewerSearchError.message}`)
    process.exit(1)
  }
  const { releaseBuildFileCount, eyePreviewerFindings } = eyePreviewerSearch
  if (eyePreviewerFindings.length > 0) {
    console.error(
      [
        `${releaseBuildName} stopped: its web files carry the eye previewer, a developer tool that never ships.`,
        ...eyePreviewerFindings.map(({ releaseBuildRelativeFilePath, eyePreviewerMarker }) => `  ${releaseBuildRelativeFilePath}: ${eyePreviewerMarker}`),
        'A production build leaves it out (import.meta.env.DEV is false). Check that NODE_ENV isn\'t set to development, and that',
        'app/web/src/modules/workspace/papeliz-top-bar-previewer-slot.tsx still loads the previewer only in development, then build again.',
      ].join('\n'),
    )
    process.exit(1)
  }
  console.log(`${releaseBuildName}: no eye previewer in its ${releaseBuildFileCount} web files.`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const releaseBuildFolders = process.argv.slice(2)
  if (releaseBuildFolders.length === 0) {
    console.error('Usage: node build_tools/shared/eye-previewer/papeliz-check-release-build-has-no-eye-previewer.mjs <web build folder>...')
    process.exit(1)
  }
  for (const releaseBuildFolder of releaseBuildFolders) {
    stopReleaseBuildUnlessEyePreviewerLeftOut(path.resolve(releaseBuildFolder), `The release build in ${releaseBuildFolder}`)
  }
}
