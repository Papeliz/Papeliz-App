import { Folder, FolderLock, FolderX, type LucideIcon } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { PapelizConfirmDialog } from '../ui/papeliz-confirm-dialog'
import {
  papelizRefusedAppFolderSentence,
  papelizRefusedAppFolderTitle,
  type PapelizDesktopVaultFolderQuestions,
  type PapelizDifferentDesktopFolder,
} from '../vault/papeliz-open-vault'

// Papeliz for Windows' two questions while a vault's folder is picked (papeliz-open-vault.ts), as dialogs
// in the app's look, for the start screen and the vault switcher:
// - "This Folder Can’t Be a Vault": the folder picked is inside Papeliz's own folders. Choose Another
//   Folder opens the folder window again.
// - "That’s a Different Folder": Choose Again picked a folder other than the recent vault's. Choose
//   Again opens the window again; Open <name> opens the folder picked instead.
// Each question waits for its answer; Cancel and Esc stop.

type PapelizAskedDesktopVaultFolderQuestion =
  | { desktopVaultFolderQuestionKind: 'refused-app-folder'; refusedDesktopFolderPath: string; answerRefusedAppFolder: (isAnotherFolderChosen: boolean) => void }
  | {
      desktopVaultFolderQuestionKind: 'different-folder'
      differentDesktopFolder: PapelizDifferentDesktopFolder
      answerDifferentDesktopFolder: (differentDesktopFolderAnswer: 'choose-again' | 'open-picked-folder' | 'cancel') => void
    }

// The folders a question is about: an icon, a name and the folder's path, one row each.
function PapelizDesktopVaultFolderRows({ desktopVaultFolderRows }: { desktopVaultFolderRows: { FolderRowIcon: LucideIcon; folderRowName: string; folderRowPath: string }[] }) {
  return (
    <dl className="mt-4 divide-y divide-papeliz-line rounded-2xl border border-papeliz-line text-[14px]">
      {desktopVaultFolderRows.map(({ FolderRowIcon, folderRowName, folderRowPath }, folderRowIndex) => (
        <div key={folderRowIndex} className="flex items-start gap-3 px-3.5 py-2.5">
          <FolderRowIcon className="mt-0.5 size-4 flex-none text-papeliz-ink-muted" aria-hidden="true" />
          <dt className="w-24 flex-none font-semibold text-papeliz-ink">{folderRowName}</dt>
          <dd className="min-w-0 flex-1 break-all text-papeliz-ink-muted">{folderRowPath}</dd>
        </div>
      ))}
    </dl>
  )
}

export function usePapelizDesktopVaultFolderQuestions(): {
  desktopVaultFolderQuestions: PapelizDesktopVaultFolderQuestions
  desktopVaultFolderQuestionDialog: ReactNode
} {
  const [askedDesktopVaultFolderQuestion, setAskedDesktopVaultFolderQuestion] = useState<PapelizAskedDesktopVaultFolderQuestion | null>(null)

  const desktopVaultFolderQuestions = useMemo<PapelizDesktopVaultFolderQuestions>(
    () => ({
      askAboutRefusedAppFolder: (refusedDesktopFolderPath) =>
        new Promise((resolveRefusedAppFolderAnswer) =>
          setAskedDesktopVaultFolderQuestion({
            desktopVaultFolderQuestionKind: 'refused-app-folder',
            refusedDesktopFolderPath,
            answerRefusedAppFolder: (isAnotherFolderChosen) => {
              setAskedDesktopVaultFolderQuestion(null)
              resolveRefusedAppFolderAnswer(isAnotherFolderChosen)
            },
          }),
        ),
      askAboutDifferentDesktopFolder: (differentDesktopFolder) =>
        new Promise((resolveDifferentDesktopFolderAnswer) =>
          setAskedDesktopVaultFolderQuestion({
            desktopVaultFolderQuestionKind: 'different-folder',
            differentDesktopFolder,
            answerDifferentDesktopFolder: (differentDesktopFolderAnswer) => {
              setAskedDesktopVaultFolderQuestion(null)
              resolveDifferentDesktopFolderAnswer(differentDesktopFolderAnswer)
            },
          }),
        ),
    }),
    [],
  )

  let desktopVaultFolderQuestionDialog: ReactNode = null
  if (askedDesktopVaultFolderQuestion?.desktopVaultFolderQuestionKind === 'refused-app-folder') {
    const { refusedDesktopFolderPath, answerRefusedAppFolder } = askedDesktopVaultFolderQuestion
    desktopVaultFolderQuestionDialog = (
      <PapelizConfirmDialog
        confirmDialogTitle={papelizRefusedAppFolderTitle}
        confirmDialogBody={
          <>
            <p>{papelizRefusedAppFolderSentence}</p>
            <PapelizDesktopVaultFolderRows desktopVaultFolderRows={[{ FolderRowIcon: FolderX, folderRowName: 'You Chose', folderRowPath: refusedDesktopFolderPath }]} />
          </>
        }
        confirmButtonLabel="Choose Another Folder"
        onCancel={() => answerRefusedAppFolder(false)}
        onConfirm={() => answerRefusedAppFolder(true)}
      />
    )
  }
  if (askedDesktopVaultFolderQuestion?.desktopVaultFolderQuestionKind === 'different-folder') {
    const { differentDesktopFolder, answerDifferentDesktopFolder } = askedDesktopVaultFolderQuestion
    desktopVaultFolderQuestionDialog = (
      <PapelizConfirmDialog
        confirmDialogTitle="That’s a Different Folder"
        confirmDialogBody={
          <>
            <p>
              You chose “{differentDesktopFolder.pickedDesktopFolderName}”, not “{differentDesktopFolder.recentVaultDisplayName}”.
            </p>
            <PapelizDesktopVaultFolderRows
              desktopVaultFolderRows={[
                { FolderRowIcon: FolderLock, folderRowName: differentDesktopFolder.recentVaultDisplayName, folderRowPath: differentDesktopFolder.recentDesktopVaultFolderPath },
                { FolderRowIcon: Folder, folderRowName: 'You Chose', folderRowPath: differentDesktopFolder.pickedDesktopFolderPath },
              ]}
            />
          </>
        }
        confirmButtonLabel="Choose Again"
        confirmDialogSecondaryAction={{
          secondaryActionLabel: `Open ${differentDesktopFolder.pickedDesktopFolderName}`,
          onSecondaryActionSelect: () => answerDifferentDesktopFolder('open-picked-folder'),
        }}
        onCancel={() => answerDifferentDesktopFolder('cancel')}
        onConfirm={() => answerDifferentDesktopFolder('choose-again')}
      />
    )
  }
  return { desktopVaultFolderQuestions, desktopVaultFolderQuestionDialog }
}
