import type { PapelizSyncEngineSnapshot, PapelizSyncStatusReading } from '../sync/papeliz-sync-engine-contract'
import {
  returnPapelizSyncEnginePreviewToLive,
  usePapelizSyncEnginePreviewStore,
  type PapelizSyncActionPreviewKind,
  type PapelizSyncActionPreviewLook,
} from '../sync/papeliz-sync-engine-preview-store'
import { createPapelizSyncFakeEngine, type PapelizSyncFakeEngineScenario } from '../sync/papeliz-sync-fake-engine'
import type { PapelizSyncDialogPreview } from '../sync/papeliz-sync-dialog-preview-store'
import { usePapelizSyncFlowStore } from '../sync/papeliz-sync-flow-store'
import { createPapelizSyncLocalVaultFiles } from '../sync/papeliz-sync-local-vault-files'
import type { PapelizOpenVault } from '../vault/papeliz-open-vault'
import { describePapelizSyncActionFailureNow } from '../sync/papeliz-sync-screen-words'
import { requestPapelizSettingsGearPage } from './papeliz-settings-gear-page-request-store'

// The eye previewer's Sync in a Vault section (development builds only, papeliz-workspace-eye-previewer.ts): the made-up
// vault attached to a made-up Sync engine, in one of its scenarios, which the status bar, Sync's dialogs and the gear's
// Sync page all read (papeliz-sync-engine-store.ts). The live engine never sees the made-up vault, and the made-up
// engine keeps nothing and reaches no server.

export type PapelizEyePreviewerVaultSyncLook =
  | 'synced'
  | 'syncing'
  | 'syncing-soon'
  | 'waiting-for-sync-now'
  | 'storage-full'
  | 'paused-here'
  | 'to-review'
  | 'subscription-ended'
  | 'account-closed'
  | 'locked'
  | 'offline'
  | 'signed-out'
  | 'file-list-full'
  | 'paused-for-maintenance'
  | 'files-missing'
  | 'turn-on'
  | 'conflicts'
  | 'conflict-note'
  | 'version-history'
  | 'change-encryption'
  | 'turn-on-end-to-end'
  | 'turn-on-passphrase'
  | 'turn-on-running'
  | 'turn-on-failed'
  | 'turn-on-confirm'
  | 'turn-on-end-to-end-on-disk'
  | 'end-to-end-sync-page'
  | 'change-encryption-refused-on-disk'
  | 'turn-on-uploading'
  | 'turn-on-up-to-date'
  | 'change-passphrase'
  | 'change-passphrase-wrong'
  | 'change-passphrase-confirm'
  | 'change-passphrase-done'
  | 'change-encryption-passphrase'
  | 'change-encryption-confirm'
  | 'change-encryption-running'
  | 'change-encryption-done'
  | 'change-encryption-failed'
  | 'files-missing-confirm'
  | 'files-missing-running'
  | 'files-missing-failed'
  | 'page-sync-now-running'
  | 'page-sync-now-failed'
  | 'page-sync-mode-changing'
  | 'page-sync-mode-failed'
  | 'page-vaults-reading'
  | 'page-vaults-failed'
  | 'page-vault-removing'
  | 'page-vault-remove-confirm'
  | 'page-vault-remove-sign-in-waiting'
  | 'page-vault-remove-sign-in-tab-blocked'
  | 'page-vault-remove-failed'
  | 'page-free-up-space-deleting'
  | 'account-closed-sign-out-running'
  | 'account-closed-sign-out-failed'
  | 'conflict-note-reading'
  | 'conflict-note-keeping'
  | 'conflict-note-keep-failed'

// The made-up engine's scenario for each look; the looks no scenario gives set the vault's status by hand.
const papelizEyePreviewerVaultSyncScenariosByLook: Readonly<Record<PapelizEyePreviewerVaultSyncLook, PapelizSyncFakeEngineScenario>> = {
  synced: 'on',
  syncing: 'on',
  'syncing-soon': 'syncing-soon',
  'waiting-for-sync-now': 'only-when-pressed',
  'storage-full': 'over-storage',
  'paused-here': 'paused-on-this-device',
  'to-review': 'to-settle',
  'subscription-ended': 'subscription-ended',
  'account-closed': 'account-banned',
  locked: 'locked',
  offline: 'on',
  'signed-out': 'on',
  'file-list-full': 'on',
  'paused-for-maintenance': 'on',
  'files-missing': 'files-missing',
  'turn-on': 'nothing-synced-yet',
  conflicts: 'to-settle-three',
  'conflict-note': 'to-settle-three',
  'version-history': 'on',
  'change-encryption': 'on',
  'turn-on-end-to-end': 'nothing-synced-yet',
  'turn-on-passphrase': 'nothing-synced-yet',
  'turn-on-running': 'nothing-synced-yet',
  'turn-on-failed': 'nothing-synced-yet',
  'turn-on-confirm': 'nothing-synced-yet',
  'turn-on-end-to-end-on-disk': 'nothing-synced-yet',
  'end-to-end-sync-page': 'nothing-synced-yet',
  'page-sync-now-running': 'on',
  'page-sync-now-failed': 'on',
  'page-sync-mode-changing': 'on',
  'page-sync-mode-failed': 'on',
  'page-vaults-reading': 'on',
  'page-vaults-failed': 'on',
  'page-vault-removing': 'on',
  'page-vault-remove-confirm': 'on',
  'page-vault-remove-sign-in-waiting': 'on',
  'page-vault-remove-sign-in-tab-blocked': 'on',
  'page-vault-remove-failed': 'on',
  'page-free-up-space-deleting': 'on',
  'account-closed-sign-out-running': 'account-banned',
  'account-closed-sign-out-failed': 'account-banned',
  'conflict-note-reading': 'to-settle-three',
  'conflict-note-keeping': 'to-settle-three',
  'conflict-note-keep-failed': 'to-settle-three',
  'change-encryption-refused-on-disk': 'on',
  'turn-on-uploading': 'on',
  'turn-on-up-to-date': 'on',
  'change-passphrase': 'on',
  'change-passphrase-wrong': 'on',
  'change-passphrase-confirm': 'on',
  'change-passphrase-done': 'on',
  'change-encryption-passphrase': 'on',
  'change-encryption-confirm': 'on',
  'change-encryption-running': 'on',
  'change-encryption-done': 'on',
  'change-encryption-failed': 'on',
  'files-missing-confirm': 'files-missing',
  'files-missing-running': 'files-missing',
  'files-missing-failed': 'files-missing',
}

// Each dialog's later step, by look (papeliz-sync-dialog-preview-store.ts).
const papelizEyePreviewerFirstSyncDialogLook: PapelizSyncDialogPreview = {
  firstSyncSetUpStepKind: null,
  firstSyncSetUpActionLook: null,
  firstSyncSetUpFailureWords: null,
  isEndToEndChosenFirst: false,
  firstChangeEncryptionDialogStep: null,
  firstChangeEncryptionRunLook: null,
  firstChangeEncryptionFailureWords: null,
  isMissingFilesDeleteConfirmShownFirst: false,
  isMissingFilesChoiceRunningFirst: false,
  firstMissingFilesChoiceFailureWords: null,
}

// The words Sync gives when it can't be reached, for the failures held here.
const papelizEyePreviewerSyncFailureWords = 'Papeliz Sync couldn’t be reached. Check your connection, then try again.'

const papelizEyePreviewerSyncDialogLooks: Partial<Record<PapelizEyePreviewerVaultSyncLook, Partial<PapelizSyncDialogPreview>>> = {
  'turn-on-end-to-end': { isEndToEndChosenFirst: true },
  'turn-on-passphrase': { firstSyncSetUpStepKind: 'vault-passphrase', isEndToEndChosenFirst: true },
  'turn-on-running': { firstSyncSetUpActionLook: 'running' },
  'turn-on-failed': { firstSyncSetUpActionLook: 'failed', firstSyncSetUpFailureWords: papelizEyePreviewerSyncFailureWords },
  'turn-on-confirm': { firstSyncSetUpActionLook: 'fresh-sign-in-needed' },
  // Sync's words for a vault encrypted on this device.
  'change-encryption-refused-on-disk': {
    firstChangeEncryptionDialogStep: 'syncing-again',
    firstChangeEncryptionRunLook: 'failed',
    firstChangeEncryptionFailureKind: 'vault-encrypted-on-disk',
    firstChangeEncryptionFailureWords: describePapelizSyncActionFailureNow({ syncActionOutcome: 'failed', syncActionFailureKind: 'vault-encrypted-on-disk', syncActionFailureMessage: '', syncRetryAt: null }),
  },
  'turn-on-uploading': { firstSyncSetUpStepKind: 'first-transfer' },
  'turn-on-up-to-date': { firstSyncSetUpStepKind: 'first-transfer' },
  'change-passphrase': { firstSyncSetUpStepKind: 'new-vault-passphrase' },
  'change-passphrase-wrong': { firstSyncSetUpStepKind: 'new-vault-passphrase', firstSyncSetUpActionLook: 'failed', firstSyncSetUpFailureWords: 'That passphrase doesn’t open this vault.' },
  'change-passphrase-confirm': { firstSyncSetUpStepKind: 'new-vault-passphrase', firstSyncSetUpActionLook: 'fresh-sign-in-needed' },
  'change-passphrase-done': { firstSyncSetUpStepKind: 'vault-passphrase-changed' },
  'change-encryption-passphrase': { firstChangeEncryptionDialogStep: 'passphrase' },
  'change-encryption-confirm': { firstChangeEncryptionRunLook: 'fresh-sign-in-needed' },
  'change-encryption-running': { firstChangeEncryptionDialogStep: 'syncing-again', firstChangeEncryptionRunLook: 'deleting-synced-copy' },
  'change-encryption-done': { firstChangeEncryptionDialogStep: 'syncing-again', firstChangeEncryptionRunLook: 'changed' },
  'change-encryption-failed': { firstChangeEncryptionDialogStep: 'syncing-again', firstChangeEncryptionRunLook: 'failed', firstChangeEncryptionFailureWords: papelizEyePreviewerSyncFailureWords },
  'files-missing-confirm': { isMissingFilesDeleteConfirmShownFirst: true },
  'files-missing-running': { isMissingFilesChoiceRunningFirst: true },
  'files-missing-failed': { firstMissingFilesChoiceFailureWords: papelizEyePreviewerSyncFailureWords },
}

// The status set by hand for the looks no scenario gives.
const papelizEyePreviewerVaultSyncStatusesByLook: Partial<Record<PapelizEyePreviewerVaultSyncLook, PapelizSyncStatusReading>> = {
  syncing: { syncStatusKind: 'syncing', syncingFileCount: 9 },
  offline: { syncStatusKind: 'offline', syncWaitingFileCount: 3 },
  'signed-out': { syncStatusKind: 'signed-out' },
  'file-list-full': { syncStatusKind: 'waiting', syncWaitingFileCount: 2, syncWaitingReason: 'vault-file-list-full', syncResumesAt: null },
  'paused-for-maintenance': { syncStatusKind: 'waiting', syncWaitingFileCount: 2, syncWaitingReason: 'paused-for-maintenance', syncResumesAt: null },
}

let nextVaultSyncPreviewNumber = 1

// Waits, up to a few seconds, for the made-up engine's snapshot to say what a dialog needs (its calls take a moment).
function waitForPreviewSyncSnapshot<SnapshotPart>(
  previewSyncEngine: { getSyncEngineSnapshot: () => PapelizSyncEngineSnapshot; subscribeToSyncEngineSnapshot: (onSnapshotChange: () => void) => () => void },
  readSnapshotPart: (syncEngineSnapshot: PapelizSyncEngineSnapshot) => SnapshotPart | null,
): Promise<SnapshotPart | null> {
  const snapshotPartNow = readSnapshotPart(previewSyncEngine.getSyncEngineSnapshot())
  if (snapshotPartNow !== null) return Promise.resolve(snapshotPartNow)
  return new Promise((resolveSnapshotPart) => {
    const giveUpTimer = window.setTimeout(() => {
      stopWatchingSnapshot()
      resolveSnapshotPart(null)
    }, 5000)
    const stopWatchingSnapshot = previewSyncEngine.subscribeToSyncEngineSnapshot(() => {
      const snapshotPart = readSnapshotPart(previewSyncEngine.getSyncEngineSnapshot())
      if (snapshotPart === null) return
      window.clearTimeout(giveUpTimer)
      stopWatchingSnapshot()
      resolveSnapshotPart(snapshotPart)
    })
  })
}

// The words an action that couldn't reach Sync fails with.
const papelizEyePreviewerSyncOfflineFailureWords = describePapelizSyncActionFailureNow({ syncActionOutcome: 'failed', syncActionFailureKind: 'offline', syncActionFailureMessage: '', syncRetryAt: null })

// The gear's Sync page and the conflict window with one of their actions held part of the way
// (papeliz-sync-engine-preview-store.ts): the action, and the words it failed with (null while it runs).
const papelizEyePreviewerSyncActionLooks: Partial<Record<PapelizEyePreviewerVaultSyncLook, { syncActionPreviewKind: PapelizSyncActionPreviewKind; isSyncActionFailed: boolean }>> = {
  'page-sync-now-running': { syncActionPreviewKind: 'sync-now', isSyncActionFailed: false },
  'page-sync-now-failed': { syncActionPreviewKind: 'sync-now', isSyncActionFailed: true },
  'page-sync-mode-changing': { syncActionPreviewKind: 'sync-mode-change', isSyncActionFailed: false },
  'page-sync-mode-failed': { syncActionPreviewKind: 'sync-mode-change', isSyncActionFailed: true },
  'page-vault-removing': { syncActionPreviewKind: 'account-vault-removal', isSyncActionFailed: false },
  'page-vault-remove-confirm': { syncActionPreviewKind: 'account-vault-removal-confirm', isSyncActionFailed: false },
  'page-vault-remove-sign-in-waiting': { syncActionPreviewKind: 'account-vault-removal-sign-in-again', isSyncActionFailed: false },
  'page-vault-remove-sign-in-tab-blocked': { syncActionPreviewKind: 'account-vault-removal-sign-in-again', isSyncActionFailed: false },
  'page-vault-remove-failed': { syncActionPreviewKind: 'account-vault-removal', isSyncActionFailed: true },
  'page-free-up-space-deleting': { syncActionPreviewKind: 'free-up-space', isSyncActionFailed: false },
  'account-closed-sign-out-running': { syncActionPreviewKind: 'closed-account-sign-out', isSyncActionFailed: false },
  'account-closed-sign-out-failed': { syncActionPreviewKind: 'closed-account-sign-out', isSyncActionFailed: true },
  'conflict-note-keeping': { syncActionPreviewKind: 'note-clash-keeping', isSyncActionFailed: false },
  'conflict-note-keep-failed': { syncActionPreviewKind: 'note-clash-keeping', isSyncActionFailed: true },
}

// The sign-in page's made-up address, shown and copied, never opened.
const papelizEyePreviewerSyncSignInPageUrl = 'https://sync.papeliz.app/sign-in?from=papeliz&preview=1'

// Attaches the made-up vault to a made-up engine in `vaultSyncLook`'s scenario, and opens the dialog the look shows once
// the engine has what it needs. `setFlowStateForPreview` sets Sync's flow (its dialogs) so Live puts it back. Gives back,
// at once, a function that detaches the vault and puts the screens back on the live engine, and a promise that settles
// once the look's dialog or page is open.
export function holdPapelizEyePreviewerVaultSync(
  vaultSyncLook: PapelizEyePreviewerVaultSyncLook,
  previewOpenVault: PapelizOpenVault,
  setFlowStateForPreview: (previewFlowState: Partial<ReturnType<typeof usePapelizSyncFlowStore.getState>>) => void,
  setSyncDialogPreview: (syncDialogPreview: PapelizSyncDialogPreview) => void,
): { putVaultSyncBackToLive: () => void; whenVaultSyncLookShown: Promise<void> } {
  returnPapelizSyncEnginePreviewToLive()
  const previewSyncEngine = createPapelizSyncFakeEngine({
    fakeEngineScenario: papelizEyePreviewerVaultSyncScenariosByLook[vaultSyncLook],
    fakeCallDelayMilliseconds: 350,
    fakeOtherTabFinishMilliseconds: null,
    fakeEngineKeptStateStorage: null,
  })
  const syncEnginePreviewNumber = nextVaultSyncPreviewNumber++
  usePapelizSyncEnginePreviewStore.setState({
    heldSyncEnginePreview: {
      syncEnginePreviewNumber,
      syncEnginePreviewChoiceKey: `eye-previewer-vault-sync-${vaultSyncLook}`,
      previewPapelizSyncEngine: previewSyncEngine,
      previewSyncDeviceSwapHandleToConfirm: null,
    },
  })
  const detachPreviewVault = previewSyncEngine.attachSyncToOpenVault({
    papelizVaultId: previewOpenVault.papelizVaultId,
    // The made-up vault shows as a folder on disk.
    papelizVaultKind: 'folder-on-disk',
    papelizVaultDisplayName: previewOpenVault.papelizVaultDisplayName,
    syncLocalVaultFiles: createPapelizSyncLocalVaultFiles(previewOpenVault.papelizVaultAdapter),
  })
  const putVaultSyncBackToLive = () => {
    detachPreviewVault()
    if (usePapelizSyncEnginePreviewStore.getState().heldSyncEnginePreview?.syncEnginePreviewNumber === syncEnginePreviewNumber) returnPapelizSyncEnginePreviewToLive()
  }
  const isThisPreviewStillHeld = () => usePapelizSyncEnginePreviewStore.getState().heldSyncEnginePreview?.syncEnginePreviewNumber === syncEnginePreviewNumber
  const { papelizVaultId } = previewOpenVault
  // The look's action, on the held record, before the screen that starts from it opens.
  const holdSyncActionLook = (previewSyncActionLookExtras: Pick<PapelizSyncActionPreviewLook, 'previewSyncAccountVault'> = {}) => {
    const syncActionLook = papelizEyePreviewerSyncActionLooks[vaultSyncLook]
    const heldSyncEnginePreview = usePapelizSyncEnginePreviewStore.getState().heldSyncEnginePreview
    if (syncActionLook === undefined || heldSyncEnginePreview === null || heldSyncEnginePreview.syncEnginePreviewNumber !== syncEnginePreviewNumber) return
    const removedSyncVaultName = previewSyncActionLookExtras.previewSyncAccountVault?.syncVaultName ?? previewOpenVault.papelizVaultDisplayName
    const syncActionPreviewFailureWords = !syncActionLook.isSyncActionFailed
      ? null
      : syncActionLook.syncActionPreviewKind === 'account-vault-removal'
        ? `Couldn’t remove “${removedSyncVaultName}” from Sync. ${papelizEyePreviewerSyncOfflineFailureWords}`
        : papelizEyePreviewerSyncOfflineFailureWords
    usePapelizSyncEnginePreviewStore.setState({
      heldSyncEnginePreview: {
        ...heldSyncEnginePreview,
        previewSyncActionLook: { syncActionPreviewKind: syncActionLook.syncActionPreviewKind, syncActionPreviewFailureWords, ...previewSyncActionLookExtras },
      },
    })
  }

  const handSetSyncStatus = papelizEyePreviewerVaultSyncStatusesByLook[vaultSyncLook]
  if (handSetSyncStatus !== undefined) previewSyncEngine.setFakeSyncVaultStatus(papelizVaultId, handSetSyncStatus)
  // The first upload part of the way.
  if (vaultSyncLook === 'turn-on-uploading') {
    previewSyncEngine.setFakeSyncVaultStatus(papelizVaultId, { syncStatusKind: 'syncing', syncingFileCount: 28 }, { syncVaultTransferKind: 'first-upload', syncTransferredFileCount: 12, syncTransferFileCount: 40 })
  }
  const syncDialogLook = papelizEyePreviewerSyncDialogLooks[vaultSyncLook]
  if (syncDialogLook !== undefined) setSyncDialogPreview({ ...papelizEyePreviewerFirstSyncDialogLook, ...syncDialogLook })
  return { putVaultSyncBackToLive, whenVaultSyncLookShown: openVaultSyncDialog() }

  async function openVaultSyncDialog(): Promise<void> {
    switch (vaultSyncLook) {
      case 'turn-on':
      case 'turn-on-end-to-end':
      case 'turn-on-passphrase':
      case 'turn-on-running':
      case 'turn-on-failed':
      case 'turn-on-confirm':
      case 'turn-on-end-to-end-on-disk':
      case 'turn-on-uploading':
      case 'turn-on-up-to-date':
        setFlowStateForPreview({ syncSetUpDialogRequest: { syncSetUpDialogKind: 'turn-on-vault-sync' } })
        break
      case 'change-passphrase':
      case 'change-passphrase-wrong':
      case 'change-passphrase-confirm':
      case 'change-passphrase-done': {
        const previewSyncVaultId = await waitForPreviewSyncSnapshot(
          previewSyncEngine,
          (syncEngineSnapshot) => syncEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)?.papelizSyncVaultId ?? null,
        )
        if (!isThisPreviewStillHeld() || previewSyncVaultId === null) break
        setFlowStateForPreview({
          syncSetUpDialogRequest: { syncSetUpDialogKind: 'change-vault-passphrase', papelizSyncVaultId: previewSyncVaultId, syncVaultName: previewOpenVault.papelizVaultDisplayName },
        })
        break
      }
      case 'conflicts':
      case 'conflict-note':
      case 'conflict-note-reading':
      case 'conflict-note-keeping':
      case 'conflict-note-keep-failed': {
        const previewClashIds = await waitForPreviewSyncSnapshot(previewSyncEngine, (syncEngineSnapshot) => {
          const vaultClashIds = syncEngineSnapshot.syncNoteClashesToSettle
            .filter((syncNoteClash) => syncNoteClash.papelizVaultId === papelizVaultId)
            .map((syncNoteClash) => syncNoteClash.papelizSyncClashId)
          return vaultClashIds.length === 0 ? null : vaultClashIds
        })
        const firstPreviewClashId = previewClashIds?.[0]
        if (!isThisPreviewStillHeld() || previewClashIds === null || firstPreviewClashId === undefined) break
        // Its versions never read, or Keep running or failed.
        if (vaultSyncLook === 'conflict-note-reading') previewSyncEngine.holdFakeSyncNoteClashTextsReadForPreview(true)
        holdSyncActionLook()
        setFlowStateForPreview({
          syncNoteConflictFlow: {
            papelizVaultId,
            conflictFlowStep: vaultSyncLook === 'conflicts' ? { conflictFlowStepKind: 'list' } : { conflictFlowStepKind: 'note', papelizSyncClashId: firstPreviewClashId },
            conflictFlowSyncClashIds: previewClashIds,
            resolvedSyncNoteConflicts: [],
          },
        })
        break
      }
      // The gear's Sync page with one of its actions held part of the way, on the made-up vault's row.
      case 'page-sync-now-running':
      case 'page-sync-now-failed':
      case 'page-sync-mode-changing':
      case 'page-sync-mode-failed':
      case 'page-vaults-reading':
      case 'page-vaults-failed':
      case 'page-vault-removing':
      case 'page-vault-remove-confirm':
      case 'page-vault-remove-sign-in-waiting':
      case 'page-vault-remove-sign-in-tab-blocked':
      case 'page-vault-remove-failed':
      case 'page-free-up-space-deleting': {
        const previewSyncVaultId = await waitForPreviewSyncSnapshot(
          previewSyncEngine,
          (syncEngineSnapshot) => syncEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)?.papelizSyncVaultId ?? null,
        )
        if (!isThisPreviewStillHeld() || previewSyncVaultId === null) break
        const previewAccountVaultsOutcome = await previewSyncEngine.listSyncedVaultsOnAccount()
        if (!isThisPreviewStillHeld()) break
        const previewSyncAccountVault =
          previewAccountVaultsOutcome.syncActionOutcome === 'done'
            ? previewAccountVaultsOutcome.syncActionDoneValue.find((accountVault) => accountVault.papelizSyncVaultId === previewSyncVaultId)
            : undefined
        if (vaultSyncLook === 'page-vaults-reading') previewSyncEngine.holdFakeSyncAccountVaultsForPreview('never-answered')
        if (vaultSyncLook === 'page-vaults-failed') previewSyncEngine.holdFakeSyncAccountVaultsForPreview('failed')
        if (vaultSyncLook === 'page-vault-remove-sign-in-waiting' || vaultSyncLook === 'page-vault-remove-sign-in-tab-blocked') {
          setFlowStateForPreview({
            waitingSyncSignInPageUrl: papelizEyePreviewerSyncSignInPageUrl,
            blockedSyncSignInPageUrl: vaultSyncLook === 'page-vault-remove-sign-in-tab-blocked' ? papelizEyePreviewerSyncSignInPageUrl : null,
          })
        }
        holdSyncActionLook(previewSyncAccountVault === undefined ? {} : { previewSyncAccountVault })
        requestPapelizSettingsGearPage('sync')
        break
      }
      // The closed account's page, with Sign Out running or failed.
      case 'account-closed-sign-out-running':
      case 'account-closed-sign-out-failed':
        holdSyncActionLook()
        requestPapelizSettingsGearPage('sync')
        break
      case 'version-history':
        setFlowStateForPreview({ shownSyncOldVersionsVaultNote: { papelizVaultId, vaultNoteRelativePath: 'Projects/Garden plan.md' } })
        break
      // A vault encrypted on this device, which the made-up engine never links: its refusal, under a made-up Sync ID.
      case 'change-encryption-refused-on-disk':
        setFlowStateForPreview({
          syncSetUpDialogRequest: {
            syncSetUpDialogKind: 'change-vault-encryption',
            papelizVaultId,
            papelizSyncVaultId: 'papeliz-eye-previewer-sync-vault-encrypted-on-disk',
            syncVaultName: previewOpenVault.papelizVaultDisplayName,
            currentSyncVaultEncryptionKind: 'standard',
          },
        })
        break
      case 'change-encryption':
      case 'change-encryption-passphrase':
      case 'change-encryption-confirm':
      case 'change-encryption-running':
      case 'change-encryption-done':
      case 'change-encryption-failed': {
        const previewSyncVaultId = await waitForPreviewSyncSnapshot(
          previewSyncEngine,
          (syncEngineSnapshot) => syncEngineSnapshot.syncLocalVaults.find((syncLocalVault) => syncLocalVault.papelizVaultId === papelizVaultId)?.papelizSyncVaultId ?? null,
        )
        if (!isThisPreviewStillHeld() || previewSyncVaultId === null) break
        setFlowStateForPreview({
          syncSetUpDialogRequest: {
            syncSetUpDialogKind: 'change-vault-encryption',
            papelizVaultId,
            papelizSyncVaultId: previewSyncVaultId,
            syncVaultName: previewOpenVault.papelizVaultDisplayName,
            currentSyncVaultEncryptionKind: 'standard',
          },
        })
        break
      }
      default:
        break
    }
  }
}

let nextStartScreenSyncPreviewNumber = 1

// A made-up engine in `fakeEngineScenario`, which the screens read in place of the live one (New Vault's Sync part on the
// start screen). Gives back a function that puts the screens back on the live engine.
export function holdPapelizEyePreviewerSyncEngine(fakeEngineScenario: PapelizSyncFakeEngineScenario): () => void {
  returnPapelizSyncEnginePreviewToLive()
  const syncEnginePreviewNumber = nextStartScreenSyncPreviewNumber++
  usePapelizSyncEnginePreviewStore.setState({
    heldSyncEnginePreview: {
      syncEnginePreviewNumber,
      syncEnginePreviewChoiceKey: `eye-previewer-start-screen-${fakeEngineScenario}`,
      previewPapelizSyncEngine: createPapelizSyncFakeEngine({ fakeEngineScenario, fakeCallDelayMilliseconds: 350, fakeOtherTabFinishMilliseconds: null, fakeEngineKeptStateStorage: null }),
      previewSyncDeviceSwapHandleToConfirm: null,
    },
  })
  return () => {
    if (usePapelizSyncEnginePreviewStore.getState().heldSyncEnginePreview?.syncEnginePreviewNumber === syncEnginePreviewNumber) returnPapelizSyncEnginePreviewToLive()
  }
}
