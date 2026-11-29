import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  findPapelizEyePreviewerInReleaseBuild,
  papelizEyePreviewerFileNameMarkers,
  papelizEyePreviewerFileTextMarkers,
} from './papeliz-check-release-build-has-no-eye-previewer.mjs'

const eyePreviewerCheckDirectory = path.dirname(fileURLToPath(import.meta.url))
const eyePreviewerCheckScriptFile = path.join(eyePreviewerCheckDirectory, 'papeliz-check-release-build-has-no-eye-previewer.mjs')
const eyePreviewerCheckFixturesDirectory = path.join(eyePreviewerCheckDirectory, 'papeliz-eye-previewer-check-fixtures')
const repositoryRootDirectory = path.resolve(eyePreviewerCheckDirectory, '..', '..', '..')

// Small stand-ins for a production build's web files: a clean one, which holds the made-up vaults' ID prefix the app
// itself uses, and two with the previewer planted, as its own file or inside the main file.
const cleanReleaseBuildFolder = path.join(eyePreviewerCheckFixturesDirectory, 'clean-release-build')
const releaseBuildWithEyePreviewerFileFolder = path.join(eyePreviewerCheckFixturesDirectory, 'release-build-with-eye-previewer-file')
const releaseBuildWithEyePreviewerInlinedFolder = path.join(eyePreviewerCheckFixturesDirectory, 'release-build-with-eye-previewer-inlined')

function runEyePreviewerCheckCommand(...releaseBuildFolders) {
  return spawnSync(process.execPath, [eyePreviewerCheckScriptFile, ...releaseBuildFolders], { encoding: 'utf8' })
}

describe('the release build check for the eye previewer', () => {
  it('passes a production build, which shares only the made-up vaults’ ID prefix with the previewer', () => {
    assert.deepEqual(findPapelizEyePreviewerInReleaseBuild(cleanReleaseBuildFolder), { releaseBuildFileCount: 2, eyePreviewerFindings: [] })
    const cleanCheckRun = runEyePreviewerCheckCommand(cleanReleaseBuildFolder)
    assert.equal(cleanCheckRun.status, 0, cleanCheckRun.stderr)
    assert.match(cleanCheckRun.stdout, /no eye previewer in its 2 web files/)
  })

  it('finds a planted previewer file by its name and its text, and stops the build', () => {
    assert.deepEqual(findPapelizEyePreviewerInReleaseBuild(releaseBuildWithEyePreviewerFileFolder).eyePreviewerFindings, [
      { releaseBuildRelativeFilePath: 'assets/papeliz-top-bar-previewer-button-DIUiIeRX.js', eyePreviewerMarker: 'its name, papeliz-top-bar-previewer-button' },
      { releaseBuildRelativeFilePath: 'assets/papeliz-top-bar-previewer-button-DIUiIeRX.js', eyePreviewerMarker: '"Preview States (development builds only)"' },
      { releaseBuildRelativeFilePath: 'assets/papeliz-top-bar-previewer-button-DIUiIeRX.js', eyePreviewerMarker: '"papeliz-eye-previewer-made-up-key"' },
    ])
    const plantedCheckRun = runEyePreviewerCheckCommand(releaseBuildWithEyePreviewerFileFolder)
    assert.equal(plantedCheckRun.status, 1)
    assert.match(plantedCheckRun.stderr, /stopped: its web files carry the eye previewer/)
    assert.match(plantedCheckRun.stderr, /assets\/papeliz-top-bar-previewer-button-DIUiIeRX\.js: its name/)
  })

  it('finds the previewer bundled into another file, by its text alone', () => {
    assert.deepEqual(findPapelizEyePreviewerInReleaseBuild(releaseBuildWithEyePreviewerInlinedFolder).eyePreviewerFindings, [
      { releaseBuildRelativeFilePath: 'assets/index-7QpL0bNa.js', eyePreviewerMarker: '"papeliz-eye-previewer-sync-vault"' },
    ])
  })

  it('stops when any folder named carries it, and when a folder is missing', () => {
    assert.equal(runEyePreviewerCheckCommand(cleanReleaseBuildFolder, releaseBuildWithEyePreviewerInlinedFolder).status, 1)
    const missingFolderCheckRun = runEyePreviewerCheckCommand(path.join(eyePreviewerCheckFixturesDirectory, 'no-such-release-build'))
    assert.equal(missingFolderCheckRun.status, 1)
    assert.match(missingFolderCheckRun.stderr, /No release build at .*: build it first/)
    assert.equal(runEyePreviewerCheckCommand().status, 1)
  })

  it('looks for text the previewer’s own source still carries', () => {
    // The previewer's own modules, which only its button's lazy import reaches. The two the app imports itself
    // (papeliz-eye-previewer-vault-id.ts and papeliz-eye-previewer-notice.ts) are left out on purpose.
    const eyePreviewerSourceText = [
      'papeliz-top-bar-previewer-button.tsx',
      'papeliz-workspace-eye-previewer.ts',
      'papeliz-eye-previewer-encryption.tsx',
      'papeliz-eye-previewer-vault-sync.ts',
    ]
      .map((eyePreviewerSourceFileName) => readFileSync(path.join(repositoryRootDirectory, 'app', 'web', 'src', 'modules', 'workspace', eyePreviewerSourceFileName), 'utf8'))
      .join('\n')
    for (const fileTextMarker of papelizEyePreviewerFileTextMarkers) {
      assert.ok(eyePreviewerSourceText.includes(fileTextMarker), `The previewer's source no longer carries "${fileTextMarker}"`)
      assert.match(fileTextMarker, /^[\x20-\x7e]+$/, 'A marker is plain ASCII, as the files are read byte by byte')
    }
    const appOwnEyePreviewerSourceText = ['papeliz-eye-previewer-vault-id.ts', 'papeliz-eye-previewer-notice.ts']
      .map((appOwnSourceFileName) => readFileSync(path.join(repositoryRootDirectory, 'app', 'web', 'src', 'modules', 'workspace', appOwnSourceFileName), 'utf8'))
      .join('\n')
    for (const fileTextMarker of papelizEyePreviewerFileTextMarkers) {
      assert.ok(!appOwnEyePreviewerSourceText.includes(fileTextMarker), `"${fileTextMarker}" is in a module the app imports itself`)
    }
    assert.deepEqual(papelizEyePreviewerFileNameMarkers, ['papeliz-top-bar-previewer-button', 'papeliz-workspace-eye-previewer'])
  })
})
