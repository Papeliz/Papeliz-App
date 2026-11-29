import type { PapelizVaultAdapter } from '../vault/papeliz-vault-adapter'
import { usePapelizWorkspaceStore } from '../workspace/papeliz-workspace-store'
import {
  getVaultEntryName,
  getVaultEntryParentFolderRelativePath,
  getVaultNoteTitle,
  joinVaultRelativePath,
  papelizVaultNoteFileExtension,
  pickFreeVaultEntryName,
  replaceVaultRelativePathPrefix,
} from '../vault/papeliz-vault-relative-paths'
import { papelizChatSessionsFolderName, papelizEarlierChatSessionsFolderNames, parsePapelizChatSessionFile } from './papeliz-assistant-chat-session-files'

// Moves saved chats out of the folders Papeliz used before (`.chatsession`, and before it the
// visible "Chat Sessions") into `.csessions`, so they leave the file list. Only notes that are saved
// chats move. A folder holding nothing but chats is renamed whole when `.csessions` isn't there yet;
// otherwise its chats move one by one, and a folder they leave empty goes to the vault's trash, so
// nothing is erased. Gives back where each chat went, by its earlier path. The moves go through the
// workspace store, so Sync hears of them at once; the new folder and the emptied one's trip to the
// trash hold no file, so there is nothing for Sync to hear.
async function runChatSessionFolderMoveWrite<VaultWriteResult>(
  papelizVaultAdapter: PapelizVaultAdapter,
  vaultWrite: () => Promise<VaultWriteResult>,
): Promise<VaultWriteResult> {
  const workspaceState = usePapelizWorkspaceStore.getState()
  if (workspaceState.openVault?.papelizVaultAdapter === papelizVaultAdapter) {
    return workspaceState.runVaultWriteInWorkspaceOrder(vaultWrite)
  }
  if (papelizVaultAdapter.runVaultChangeExclusively !== undefined) {
    return papelizVaultAdapter.runVaultChangeExclusively(vaultWrite)
  }
  return vaultWrite()
}

export async function movePapelizEarlierChatSessionsIntoChatSessionsFolder(papelizVaultAdapter: PapelizVaultAdapter): Promise<Map<string, string>> {
  const { moveVaultEntryFromAssistant } = usePapelizWorkspaceStore.getState()
  const movedChatSessionPaths = new Map<string, string>()
  const vaultTreeEntries = await papelizVaultAdapter.listVaultTreeEntries({ isEveryHiddenVaultEntryListed: true })
  const takenVaultEntryPaths = new Set(vaultTreeEntries.map((vaultTreeEntry) => vaultTreeEntry.vaultEntryRelativePath.toLowerCase()))

  for (const earlierChatSessionsFolderName of papelizEarlierChatSessionsFolderNames) {
    const isEarlierFolderInVault = vaultTreeEntries.some(
      (vaultTreeEntry) => vaultTreeEntry.vaultEntryKind === 'folder' && vaultTreeEntry.vaultEntryRelativePath === earlierChatSessionsFolderName,
    )
    if (!isEarlierFolderInVault) continue
    const vaultEntriesInEarlierFolder = vaultTreeEntries.filter((vaultTreeEntry) =>
      vaultTreeEntry.vaultEntryRelativePath.startsWith(`${earlierChatSessionsFolderName}/`),
    )
    const earlierChatSessionPaths: string[] = []
    for (const vaultEntryInEarlierFolder of vaultEntriesInEarlierFolder) {
      if (vaultEntryInEarlierFolder.vaultEntryKind !== 'note') continue
      if (getVaultEntryParentFolderRelativePath(vaultEntryInEarlierFolder.vaultEntryRelativePath) !== earlierChatSessionsFolderName) continue
      const earlierNoteText = await papelizVaultAdapter.readVaultNoteText(vaultEntryInEarlierFolder.vaultEntryRelativePath).catch(() => '')
      if (parsePapelizChatSessionFile(earlierNoteText) !== null) earlierChatSessionPaths.push(vaultEntryInEarlierFolder.vaultEntryRelativePath)
    }
    if (earlierChatSessionPaths.length === 0) continue

    const doesEarlierFolderHoldOnlyChats = vaultEntriesInEarlierFolder.length === earlierChatSessionPaths.length
    const isChatSessionsFolderMissing = !takenVaultEntryPaths.has(papelizChatSessionsFolderName.toLowerCase())
    if (doesEarlierFolderHoldOnlyChats && isChatSessionsFolderMissing) {
      await moveVaultEntryFromAssistant(papelizVaultAdapter, 'folder', earlierChatSessionsFolderName, papelizChatSessionsFolderName)
      for (const earlierChatSessionPath of earlierChatSessionPaths) {
        const movedChatSessionPath = replaceVaultRelativePathPrefix(earlierChatSessionPath, earlierChatSessionsFolderName, papelizChatSessionsFolderName)
        movedChatSessionPaths.set(earlierChatSessionPath, movedChatSessionPath)
        takenVaultEntryPaths.add(movedChatSessionPath.toLowerCase())
      }
      takenVaultEntryPaths.add(papelizChatSessionsFolderName.toLowerCase())
      continue
    }

    if (isChatSessionsFolderMissing) {
      await runChatSessionFolderMoveWrite(papelizVaultAdapter, () => papelizVaultAdapter.createVaultFolder(papelizChatSessionsFolderName))
      takenVaultEntryPaths.add(papelizChatSessionsFolderName.toLowerCase())
    }
    for (const earlierChatSessionPath of earlierChatSessionPaths) {
      const earlierChatSessionNoteName = getVaultEntryName(earlierChatSessionPath)
      const movedChatSessionNoteName = pickFreeVaultEntryName(getVaultNoteTitle(earlierChatSessionNoteName), papelizVaultNoteFileExtension, (candidateVaultEntryName) =>
        takenVaultEntryPaths.has(joinVaultRelativePath(papelizChatSessionsFolderName, candidateVaultEntryName).toLowerCase()),
      )
      const movedChatSessionPath = joinVaultRelativePath(papelizChatSessionsFolderName, movedChatSessionNoteName)
      await moveVaultEntryFromAssistant(papelizVaultAdapter, 'note', earlierChatSessionPath, movedChatSessionPath)
      movedChatSessionPaths.set(earlierChatSessionPath, movedChatSessionPath)
      takenVaultEntryPaths.add(movedChatSessionPath.toLowerCase())
    }
    if (doesEarlierFolderHoldOnlyChats) {
      await runChatSessionFolderMoveWrite(papelizVaultAdapter, () => papelizVaultAdapter.moveVaultEntryToTrash(earlierChatSessionsFolderName))
    }
  }
  return movedChatSessionPaths
}
