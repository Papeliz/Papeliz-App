import { Folder, FolderLock, FolderX, type LucideIcon } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { PapelizConfirmDialog } from '../ui/papeliz-confirm-dialog'
import {
  papelizRefusedAppFolderSentence,
  papelizRefusedAppFolderTitle,
  type PapelizDesktopVaultFolderQuestions,
  type PapelizDifferentDesktopFolder,
} from '../vault/papeliz-open-vault'
import { PapelizStartCardPanelMessage } from './papeliz-start-card-panel-message'

// Papeliz for Windows' two questions while a vault's folder is picked (papeliz-open-vault.ts): as dialogs in the app's
// look, for the vault switcher, and in the start card's panel, in place of its content, for the start screen:
// - "This Folder Can’t Be a Vault": the folder picked is inside Papeliz's own folders. Choose Another
//   Folder opens the folder window again.
// - "That’s a Different Folder": Choose Again picked a folder other than the recent vault's. Choose
//   Again opens the window again; Open <name> opens the folder picked instead.
// Each question waits for its answer; Cancel and Esc stop. In the panel, the refusal takes the red tile and the question
// the blue one.

type PapelizAskedDesktopVaultFolderQuestion =
  | { desktopVaultFolderQuestionKind: 'refused-app-folder'; refusedDesktopFolderPath: string; answerRefusedAppFolder: (isAnotherFolderChosen: boolean) => void }
  | {
      desktopVaultFolderQuestionKind: 'different-folder'
      differentDesktopFolder: PapelizDifferentDesktopFolder
      answerDifferentDesktopFolder: (differentDesktopFolderAnswer: 'choose-again' | 'open-picked-folder' | 'cancel') => void
    }

// The folders a question is about: an icon, a name and the folder's path, one row each.
function PapelizDesktopVaultFolderRows({
  desktopVaultFolderRows,
  desktopVaultFolderRowsClassName = 'mt-4 text-[14px]',
}: {
  desktopVaultFolderRows: { FolderRowIcon: LucideIcon; folderRowName: string; folderRowPath: string }[]
  desktopVaultFolderRowsClassName?: string
}) {
  return (
    <dl className={joinPapelizClassNames('divide-y divide-papeliz-line rounded-2xl border border-papeliz-line', desktopVaultFolderRowsClassName)}>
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
  // The same question for the start card, drawn in place of the panel's content; null while nothing is asked.
  desktopVaultFolderQuestionPanelMessage: ReactNode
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
  let desktopVaultFolderQuestionPanelMessage: ReactNode = null
  if (askedDesktopVaultFolderQuestion?.desktopVaultFolderQuestionKind === 'refused-app-folder') {
    const { refusedDesktopFolderPath, answerRefusedAppFolder } = askedDesktopVaultFolderQuestion
    const refusedFolderRows = [{ FolderRowIcon: FolderX, folderRowName: 'You Chose', folderRowPath: refusedDesktopFolderPath }]
    desktopVaultFolderQuestionPanelMessage = (
      <PapelizStartCardPanelMessage
        startCardPanelMessageTone="error"
        StartCardPanelMessageIcon={FolderX}
        startCardPanelMessageTitle={papelizRefusedAppFolderTitle}
        startCardPanelMessageLine={papelizRefusedAppFolderSentence}
        startCardPanelMessageRows={<PapelizDesktopVaultFolderRows desktopVaultFolderRows={refusedFolderRows} desktopVaultFolderRowsClassName="text-[13px]" />}
        startCardPanelMessageActions={[
          { startCardPanelMessageActionLabel: 'Choose Another Folder', startCardPanelMessageActionVariant: 'primary', onStartCardPanelMessageAction: () => answerRefusedAppFolder(true) },
        ]}
        onStartCardPanelMessageCancel={() => answerRefusedAppFolder(false)}
      />
    )
    desktopVaultFolderQuestionDialog = (
      <PapelizConfirmDialog
        confirmDialogTitle={papelizRefusedAppFolderTitle}
        confirmDialogBody={
          <>
            <p>{papelizRefusedAppFolderSentence}</p>
            <PapelizDesktopVaultFolderRows desktopVaultFolderRows={refusedFolderRows} />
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
    const differentFolderRows = [
      { FolderRowIcon: FolderLock, folderRowName: differentDesktopFolder.recentVaultDisplayName, folderRowPath: differentDesktopFolder.recentDesktopVaultFolderPath },
      { FolderRowIcon: Folder, folderRowName: 'You Chose', folderRowPath: differentDesktopFolder.pickedDesktopFolderPath },
    ]
    desktopVaultFolderQuestionPanelMessage = (
      <PapelizStartCardPanelMessage
        startCardPanelMessageTone="question"
        StartCardPanelMessageIcon={Folder}
        startCardPanelMessageTitle="That’s a Different Folder"
        startCardPanelMessageLine={`You chose “${differentDesktopFolder.pickedDesktopFolderName}”, not “${differentDesktopFolder.recentVaultDisplayName}”.`}
        startCardPanelMessageRows={<PapelizDesktopVaultFolderRows desktopVaultFolderRows={differentFolderRows} desktopVaultFolderRowsClassName="text-[13px]" />}
        startCardPanelMessageActions={[
          {
            startCardPanelMessageActionLabel: `Open ${differentDesktopFolder.pickedDesktopFolderName}`,
            startCardPanelMessageActionVariant: 'outline',
            onStartCardPanelMessageAction: () => answerDifferentDesktopFolder('open-picked-folder'),
          },
          { startCardPanelMessageActionLabel: 'Choose Again', startCardPanelMessageActionVariant: 'primary', onStartCardPanelMessageAction: () => answerDifferentDesktopFolder('choose-again') },
        ]}
        onStartCardPanelMessageCancel={() => answerDifferentDesktopFolder('cancel')}
      />
    )
    desktopVaultFolderQuestionDialog = (
      <PapelizConfirmDialog
        confirmDialogTitle="That’s a Different Folder"
        confirmDialogBody={
          <>
            <p>
              You chose “{differentDesktopFolder.pickedDesktopFolderName}”, not “{differentDesktopFolder.recentVaultDisplayName}”.
            </p>
            <PapelizDesktopVaultFolderRows desktopVaultFolderRows={differentFolderRows} />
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
  return { desktopVaultFolderQuestions, desktopVaultFolderQuestionDialog, desktopVaultFolderQuestionPanelMessage }
}
