import { AppWindow, FileText, Folder, FolderOpen, Info, Lock, TriangleAlert, type LucideIcon } from 'lucide-react'
import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'
import { isPapelizSyncEngineInThisBuild } from 'virtual:papeliz-sync-engine-availability'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PapelizSyncWaitingSignInLinks } from '../sync/papeliz-sync-blocked-sign-in-links'
import type { PapelizSyncVaultEncryptionChoice } from '../sync/papeliz-sync-engine-contract'
import { readPapelizSyncDevFakeEngineScenarioText, usePapelizSyncEngineSnapshot, usePapelizSyncEngineStore } from '../sync/papeliz-sync-engine-store'
import { describePapelizSyncSignInFromClickFailure, startPapelizSyncSignInFromClick, usePapelizSyncFlowStore } from '../sync/papeliz-sync-flow-store'
import { PapelizSyncNewPassphraseFields } from '../sync/papeliz-sync-passphrase-fields'
import { PapelizSyncSwitch } from '../sync/papeliz-sync-page-parts'
import { isPapelizSyncPassphraseLongEnough } from '../sync/papeliz-sync-screen-words'
import { papelizMainActionButtonColorClassName, papelizOutlineButtonColorClassName } from '../ui/papeliz-buttons'
import { joinPapelizClassNames } from '../ui/papeliz-class-names'
import { usePapelizFooterEqualButtonWidthRef } from '../ui/papeliz-footer-equal-button-width'
import { PapelizFormNotReadyLine } from '../ui/papeliz-form-not-ready-line'
import { PapelizInfoTip } from '../ui/papeliz-info-tip'
import { papelizBrowserVaultStorageDisplayName } from '../vault/papeliz-browser-vault-storage-display-name'
import { findPapelizBrowserVaultNameProblem, type PapelizBrowserVaultRecord } from '../vault/papeliz-browser-vaults'
import { describePapelizFailureCode } from '../vault/papeliz-failure-code-words'
import {
  describeNewFolderVaultNameTakenMessage,
  findPapelizNewFolderVaultNameProblem,
  findPapelizNewVaultFolderNameTaken,
  findPapelizNewVaultFreeFolderName,
  readPapelizNewVaultDefaultParentFolder,
  type PapelizNewVaultFolderNameTaken,
  type PapelizNewVaultParentFolder,
} from '../vault/papeliz-open-vault'
import type { PapelizVaultEncryptionKind } from '../vault/papeliz-vault-encryption'
import { findPapelizVaultOwnNameProblem } from '../vault/papeliz-vault-own-name'
import { PapelizBrowserVaultNameField } from './papeliz-browser-vault-name-field'
import {
  canPapelizSyncCarryNewVault,
  describePapelizNewVaultParentFolderPlace,
  findPapelizNewVaultCreateBlock,
  describePapelizNewVaultSyncAccountClosedLine,
  describePapelizNewVaultSyncPlanEndedLine,
  isPapelizNewVaultSyncThisVaultOn,
  readPapelizNewVaultEncryptionChoice,
  readPapelizNewVaultFolderName,
  readPapelizNewVaultParentFolderName,
  readPapelizNewVaultPartsKind,
  readPapelizNewVaultSyncSignInState,
  readPapelizNewVaultSyncVaultEncryptionChoice,
  type PapelizNewVaultCreateBlock,
  type PapelizNewVaultEncryptionChoice,
  type PapelizNewVaultEncryptionPick,
} from './papeliz-new-vault-form-rules'
import { PapelizStartCardPanelMessage } from './papeliz-start-card-panel-message'
import {
  papelizEndToEndVaultPassphraseNotRecoverableLine,
  papelizNewEndToEndVaultPassphraseFieldLabel,
  papelizNewEndToEndVaultNotSyncedYetInfoButtonLabel,
  papelizNewEndToEndVaultNotSyncedYetInfoLine,
  papelizNewEndToEndVaultNotSyncedYetLine,
  papelizNewStandardVaultSyncThisVaultLine,
  papelizVaultEncryptionKindDisplayNames,
  papelizVaultEncryptionKindLines,
} from './papeliz-vault-encryption-screen-words'

// Where a new vault is kept: a folder on the disk (Chrome, Edge and Brave) or this browser.
export type PapelizNewVaultPlace = 'folder-on-disk' | 'browser-vault-in-opfs'

// The help guide on starting, opening and importing a vault.
const papelizNewVaultHelpArticleUrl = 'https://papeliz.com/help/open-a-folder/'
const papelizNewVaultHelpLinkLabel = 'Help: start or open a vault'

// How long the name rests before Papeliz looks whether the place picked already has it.
const papelizNewVaultFolderNameTakenCheckDelayMilliseconds = 150

type PapelizNewVaultPlaceBadgeTone = 'recommended' | 'risky' | 'off'

interface PapelizNewVaultPlaceDescription {
  newVaultPlace: PapelizNewVaultPlace
  NewVaultPlaceIcon: LucideIcon
  newVaultPlaceTitle: string
  newVaultPlaceBadgeText: string
  newVaultPlaceBadgeTone: PapelizNewVaultPlaceBadgeTone
  newVaultPlaceLine: string
}

const papelizNewVaultPlaceDescriptions: readonly PapelizNewVaultPlaceDescription[] = [
  {
    newVaultPlace: 'folder-on-disk',
    NewVaultPlaceIcon: FolderOpen,
    newVaultPlaceTitle: 'Folder Storage',
    newVaultPlaceBadgeText: 'Recommended',
    newVaultPlaceBadgeTone: 'recommended',
    newVaultPlaceLine: 'A folder on your machine.',
  },
  {
    newVaultPlace: 'browser-vault-in-opfs',
    NewVaultPlaceIcon: AppWindow,
    newVaultPlaceTitle: papelizBrowserVaultStorageDisplayName,
    newVaultPlaceBadgeText: 'Risky',
    newVaultPlaceBadgeTone: 'risky',
    newVaultPlaceLine: isPapelizMobileApp ? 'Inside the app on this phone.' : 'Inside this browser.',
  },
]

// Where a browser vault is kept, in the lines under its place: this browser on the web; in the phone app, App Storage,
// inside the app on the phone.
const papelizNewVaultBrowserVaultKeptLine = isPapelizMobileApp ? 'Kept inside the app on this phone.' : 'Kept inside this browser.'
const papelizNewVaultOnlyBrowserVaultPlaceLine = isPapelizMobileApp
  ? 'Inside the app on this phone, the only place it can keep vaults. Download backups to keep your notes safe.'
  : 'Inside this browser, the only place it can keep vaults. Download backups to keep your notes safe.'
// Compare weighs a folder against this browser, so it shows on the web only: the desktop app keeps every vault in a
// folder, and the phone app keeps its vaults in App Storage.
const isPapelizNewVaultPlaceComparisonOffered = !isPapelizDesktopApp && !isPapelizMobileApp

// Standard is a page, since its files on disk aren't encrypted; End-to-end is a lock.
const papelizNewVaultEncryptionKindIcons: Record<PapelizVaultEncryptionKind, LucideIcon> = {
  standard: FileText,
  'end-to-end': Lock,
}

const papelizNewVaultPlaceBadgeToneClassNames: Record<PapelizNewVaultPlaceBadgeTone, string> = {
  recommended: 'border-papeliz-diff-added-ink/30 bg-papeliz-diff-added text-papeliz-diff-added-ink',
  risky: 'border-papeliz-diff-removed-ink/30 bg-papeliz-diff-removed text-papeliz-diff-removed-ink',
  off: 'border-papeliz-diff-removed-ink/30 bg-papeliz-diff-removed text-papeliz-diff-removed-ink',
}

// Browser Storage's words in Papeliz for Windows, where it shows beside Folder Storage but can't be chosen.
const papelizNewVaultBrowserStorageOffInDesktopAppLine = 'Only in the web app.'
const papelizNewVaultBrowserStorageOffInDesktopAppNote =
  'For your Protection, Browser Storage is disabled in the Desktop App because clearing Browser Data could erase your Stored Vaults.'
const papelizNewVaultBrowserStorageOffInDesktopAppInfoButtonLabel = 'About Browser Storage in the Desktop App'

// The note's size and place: the info tip's width, under the tile and lined up with its right edge, or above the tile
// when the window has too little room below.
const papelizNewVaultBrowserStorageOffNoteWidthPx = 288
const papelizNewVaultBrowserStorageOffNoteEdgeGapPx = 8
const papelizNewVaultBrowserStorageOffNoteTileGapPx = 6
const papelizNewVaultBrowserStorageOffNoteRoomNeededBelowPx = 120

// A tile's radio, at its right edge. The dot is a circle drawn at the radio's centre, grown from nothing when it is chosen.
const papelizNewVaultChoiceTileRadioClassName =
  'order-last mt-0.5 size-4 flex-none appearance-none rounded-full border-[1.5px] border-papeliz-line-strong bg-papeliz-surface bg-[radial-gradient(circle,var(--color-papeliz-blue)_0_45%,transparent_48%)] bg-center bg-no-repeat [background-size:0%_0%] transition-[background-size,border-color] duration-[180ms] ease-[var(--ease-papeliz-out)] checked:border-papeliz-blue checked:[background-size:100%_100%] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-papeliz-blue'

// One cell of the comparison: a short value, and its info icon's title and points.
interface PapelizNewVaultPlaceComparisonCell {
  comparisonCellText: string
  comparisonCellInfoTipTitle: string
  comparisonCellInfoTipLines: readonly string[]
}

interface PapelizNewVaultPlaceComparisonRow {
  comparisonRowLabel: string
  comparisonRowCellByPlace: Record<PapelizNewVaultPlace, PapelizNewVaultPlaceComparisonCell>
}

// The comparison under the cards: one short value per place, so nothing wraps, each with an info icon
// that explains it.
const papelizNewVaultPlaceComparisonRows: readonly PapelizNewVaultPlaceComparisonRow[] = [
  {
    comparisonRowLabel: 'Location',
    comparisonRowCellByPlace: {
      'folder-on-disk': {
        comparisonCellText: 'Your chosen folder',
        comparisonCellInfoTipTitle: 'Your notes, your folder',
        comparisonCellInfoTipLines: [
          'Every note is saved as a Markdown file in a folder you choose.',
          'You can open, edit, move, and back up your notes outside Papeliz.',
          'Your files remain accessible through your computer’s file manager.',
        ],
      },
      'browser-vault-in-opfs': {
        comparisonCellText: 'Inside your browser',
        comparisonCellInfoTipTitle: 'Saved inside your browser',
        comparisonCellInfoTipLines: [
          'Your notes are stored in your browser’s private storage instead of a regular folder.',
          'Your vaults are kept separately in each browser profile.',
          'Other browsers and devices cannot access them automatically.',
        ],
      },
    },
  },
  {
    comparisonRowLabel: 'Duration',
    comparisonRowCellByPlace: {
      'folder-on-disk': {
        comparisonCellText: 'Until removed',
        comparisonCellInfoTipTitle: 'Independent of your browser',
        comparisonCellInfoTipLines: [
          'Your notes remain in your chosen folder until they’re moved or deleted.',
          'Clearing browser data or uninstalling your browser won’t delete your notes.',
          'Your files remain accessible even without Papeliz.',
        ],
      },
      'browser-vault-in-opfs': {
        comparisonCellText: 'Not guaranteed',
        comparisonCellInfoTipTitle: 'Your browser controls storage',
        comparisonCellInfoTipLines: [
          'Your notes remain saved when you close Papeliz or restart your browser.',
          'Clearing Papeliz’s site data permanently deletes your browser vaults.',
          'Safari may remove stored data after seven days of Safari use without interacting with Papeliz.',
          'Browsers may also remove stored data when your device runs low on space.',
          'Download backups regularly to keep your notes safe.',
        ],
      },
    },
  },
  {
    comparisonRowLabel: 'Compatibility',
    comparisonRowCellByPlace: {
      'folder-on-disk': {
        comparisonCellText: 'Chrome, Edge and Brave',
        comparisonCellInfoTipTitle: 'Requires folder access',
        comparisonCellInfoTipLines: [
          'Folder Storage works in supported desktop browsers, including Chrome, Edge, and Brave.',
          'Your browser must support opening and saving files directly in a folder.',
          'Firefox, Safari, and most mobile browsers use Browser Storage instead.',
        ],
      },
      'browser-vault-in-opfs': {
        comparisonCellText: 'Most modern browsers',
        comparisonCellInfoTipTitle: 'Works across most modern browsers',
        comparisonCellInfoTipLines: [
          'Browser Storage works in supported versions of Chrome, Edge, Brave, Firefox, and Safari.',
          'It uses OPFS (Origin Private File System), a private storage area for saving files inside your browser.',
          'Your vaults remain separate between browsers, browser profiles, and devices.',
        ],
      },
    },
  },
]

// Cancel and the action: pills of one width (the footer's ref sets it), like a dialog's. Fetch from
// Sync's page uses the same.
export const newVaultFormFooterButtonClassName =
  'inline-flex h-8 flex-none items-center justify-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium whitespace-nowrap transition-[background-color,border-color,color,filter,transform] duration-150 ease-out active:scale-[.99] disabled:pointer-events-none disabled:opacity-50'
// Their colors, every main button's (papeliz-buttons.tsx): Cancel is white with an outline and turns
// soft blue when hovered; the action is solid blue. The Synced Vaults page and the browser vault
// Rename dialog use them too.
export const newVaultFormFooterCancelButtonColorClassName = papelizOutlineButtonColorClassName
export const newVaultFormFooterActionButtonColorClassName = papelizMainActionButtonColorClassName

// What Create Vault hands on besides the name and the place.
export interface PapelizNewVaultConfirmDetails {
  // The folder the vault's folder is made in, when the form picked one (null: none picked yet, so it
  // is asked for now).
  newVaultParentFolder: PapelizNewVaultParentFolder | null
  // The name of the vault's folder, in New Vault's own form when it keeps the vault in a folder; null
  // in a browser, and in Use Template's form, which names the folder after the vault.
  newVaultFolderName: string | null
  // Standard, or End-to-end with its passphrase.
  newVaultEncryptionChoice: PapelizNewVaultEncryptionChoice
  // The kind to turn Sync on with once the vault opens, or null when it doesn't sync.
  newVaultSyncVaultEncryptionChoice: PapelizSyncVaultEncryptionChoice | null
}

interface PapelizNewVaultFormProps {
  newVaultFormHeadingId: string
  // Why this browser can't keep a vault in a folder, or in the browser, or null when it can. When one
  // can't, the other shows as the one place; when neither can, both stay, greyed, and say why.
  folderAccessOffReasonText: string | null
  browserVaultOffReasonText: string | null
  suggestedNewVaultName: string
  // The place chosen when the form opens; by default a folder where folders work.
  initialNewVaultPlace?: PapelizNewVaultPlace
  existingBrowserVaultRecords: readonly PapelizBrowserVaultRecord[]
  // Use Template opens the form on a template: it is named at the top with how reading its files is
  // going, Cancel goes back to it, and the action waits until its files are read and checked.
  newVaultFromTemplate?: { newVaultTemplateName: string; newVaultTemplateDetailLine: string; newVaultTemplateThumbnail: ReactNode; newVaultTemplateStatus: ReactNode }
  // Use Template's form: why the template can't make the vault yet (its files are still read, or they failed a check),
  // or null once it can. Create Vault stays blue, and a press says this under the template.
  newVaultTemplateNotReadyWords?: string | null
  // The vault is being made, or its folder picked: Create Vault and Browse… wait.
  isNewVaultConfirmHeld?: boolean
  // Where the vault's folder goes, picked from the form (Browse…), shown before Create Vault. Without
  // it the form shows no place row, and the place is picked once Create Vault is pressed.
  onNewVaultParentFolderPick?: () => Promise<PapelizNewVaultParentFolder | null>
  // New Vault's own form: the folder's name follows the vault's name until it is changed by hand, a
  // place not picked yet is picked at Create Vault before anything is made, and a name already taken
  // there offers the next free one. Use Template's form names the folder after the vault, as before.
  isNewVaultFolderNameEditable?: boolean
  // Open It, when the folder name is already a Papeliz vault in the place picked: that vault opens.
  onNewVaultExistingFolderVaultOpen?: (newVaultParentFolder: PapelizNewVaultParentFolder, existingVaultFolderName: string) => void
  // Encryption under Location, and "Sync This Vault" where Sync is: the start page's New Vault has
  // them; Use Template's doesn't, since it makes a Standard vault.
  areNewVaultEncryptionAndSyncPartsShown?: boolean
  // Why the last Create Vault didn't make the vault, shown under Location.
  newVaultCreateFailureMessage?: string | null
  // Papeliz for Windows fills Location with its own folder for notes, read from the disk; off in a preview, which reads
  // no disk.
  isNewVaultDefaultParentFolderRead?: boolean
  // The start card's New Vault: Browser Storage stays a place where this browser keeps no vault, and choosing it calls
  // this (which shows the start card's panel error) instead of choosing it. Without it, the place is left out.
  onNewVaultBrowserStorageOffChoose?: () => void
  onNewVaultConfirm: (typedNewVaultName: string, chosenNewVaultPlace: PapelizNewVaultPlace, newVaultConfirmDetails: PapelizNewVaultConfirmDetails) => void
  onNewVaultCancel: () => void
  // The eye previewer's first look (development builds only).
  newVaultFormPreview?: PapelizNewVaultFormPreview
}

// The form as the eye previewer (development builds only, papeliz-workspace-eye-previewer.ts) holds it: what's typed and
// open, a made-up place picked, what a check of that place found (the place itself is never read), the encryption picked,
// and Sync's part read from the previewer's made-up engine. Sign In only says it's a preview; Browse…, Open It and
// Create Vault already do, on the start screen.
export interface PapelizNewVaultFormPreview {
  firstTypedNewVaultName: string | null
  firstNewVaultParentFolder: PapelizNewVaultParentFolder | null
  firstNewVaultFolderNameTaken: PapelizNewVaultFolderNameTaken | null
  firstNewVaultFreeFolderName: string | null
  firstHandTypedNewVaultFolderName: string | null
  isNewVaultFolderNameFieldShownFirst: boolean
  isNewVaultPlaceComparisonShownFirst: boolean
  firstNewVaultEncryptionKind: PapelizVaultEncryptionKind
  firstTypedNewVaultPassphrase: string
  firstRepeatedNewVaultPassphrase: string
  firstSyncThisVaultSwitchPick: boolean | null
  firstSyncSignInFailureWords: string | null
  // Sync's part shows, on the made-up engine, though this build has no Sync.
  isSyncPartShownOnPreviewEngine: boolean
  // Create Vault was pressed before the form was ready, so what's missing says so.
  isNewVaultCreatePressedFirst?: boolean
  onNewVaultSyncSignInPressedInPreview: () => void
}

// A small heading over a part of the form.
function PapelizNewVaultFormPartHeading({ newVaultFormPartHeadingId, children, newVaultFormPartHeadingEnd }: { newVaultFormPartHeadingId: string; children: ReactNode; newVaultFormPartHeadingEnd?: ReactNode }) {
  return (
    <div className="mb-1.5 flex items-center gap-2">
      <h3 id={newVaultFormPartHeadingId} className="text-[12px] leading-snug font-semibold text-papeliz-ink">
        {children}
      </h3>
      {newVaultFormPartHeadingEnd !== undefined && <span className="ml-auto">{newVaultFormPartHeadingEnd}</span>}
    </div>
  )
}

// One choice as a tile: an icon tile, the title, a line under it, and the radio at the right edge. A tile
// with a badge (the web places' Recommended and Risky) shows it on a row of its own at the tile's lower
// left, under the icon tile, so the line reads whole beside the icon; a tile that is off shows its
// reason in place of the line, and no badge. The two web places (in Papeliz for Windows, Folder Storage)
// and the two kinds of encryption use it, side by side. Choosing one cross-fades its
// border, ground and icon tile over 180 ms while the one left behind fades back, and the radio's dot
// grows from its centre. A hover tints its border and icon tile; a press deepens that tint over 100 ms.
// Nothing about the tile moves or changes size. With reduced motion it all changes at once
// (papeliz-webapp.css).
function PapelizNewVaultChoiceTile({
  choiceTileGroupName,
  choiceTileValue,
  ChoiceTileIcon,
  choiceTileTitle,
  choiceTileLine,
  choiceTileBadge,
  isChoiceTileChosen,
  choiceTileOffReasonText = null,
  choiceTileOffReasonId,
  onChoiceTileChoose,
}: {
  choiceTileGroupName: string
  choiceTileValue: string
  ChoiceTileIcon: LucideIcon
  choiceTileTitle: string
  choiceTileLine: ReactNode
  choiceTileBadge?: ReactNode
  isChoiceTileChosen: boolean
  choiceTileOffReasonText?: string | null
  choiceTileOffReasonId?: string
  onChoiceTileChoose: () => void
}) {
  const isChoiceTileOff = choiceTileOffReasonText !== null
  const isChoiceTileBadgeShown = choiceTileBadge !== undefined && !isChoiceTileOff
  return (
    <label
      className={joinPapelizClassNames(
        'group/papeliz-new-vault-choice-tile flex items-start gap-x-2.5 gap-y-2 rounded-xl border px-2.5 py-2 transition-[background-color,border-color] duration-[180ms] ease-out',
        isChoiceTileBadgeShown && 'flex-wrap',
        isChoiceTileChosen
          ? 'cursor-pointer border-papeliz-blue-line bg-papeliz-blue-soft active:bg-papeliz-blue-soft-hover'
          : isChoiceTileOff
            ? 'cursor-not-allowed border-papeliz-line bg-papeliz-surface-soft'
            : 'cursor-pointer border-papeliz-line bg-papeliz-surface hover:border-papeliz-blue-line/60 hover:bg-papeliz-hover active:border-papeliz-blue-line active:bg-papeliz-press',
        !isChoiceTileOff && 'active:duration-100',
      )}
    >
      <span
        aria-hidden="true"
        className={joinPapelizClassNames(
          'grid size-[30px] flex-none place-items-center rounded-lg transition-[background-color,color] duration-[180ms] ease-out',
          isChoiceTileChosen
            ? 'bg-papeliz-chosen-tab-ground text-white'
            : joinPapelizClassNames(
                'bg-papeliz-surface-gray text-papeliz-ink-muted',
                !isChoiceTileOff && 'group-hover/papeliz-new-vault-choice-tile:bg-papeliz-blue-soft group-hover/papeliz-new-vault-choice-tile:text-papeliz-blue',
              ),
          isChoiceTileOff && 'opacity-55',
        )}
      >
        <ChoiceTileIcon className="size-4" />
      </span>
      <input
        type="radio"
        name={choiceTileGroupName}
        value={choiceTileValue}
        checked={isChoiceTileChosen}
        disabled={isChoiceTileOff}
        aria-describedby={isChoiceTileOff ? choiceTileOffReasonId : undefined}
        onChange={onChoiceTileChoose}
        className={joinPapelizClassNames(papelizNewVaultChoiceTileRadioClassName, isChoiceTileOff ? 'opacity-55' : 'cursor-pointer')}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={joinPapelizClassNames('text-[13.5px] leading-tight font-semibold text-papeliz-ink', isChoiceTileOff && 'opacity-55')}>{choiceTileTitle}</span>
        {isChoiceTileOff ? (
          <span id={choiceTileOffReasonId} className="text-[12px] leading-snug font-medium text-papeliz-diff-removed-ink">
            {choiceTileOffReasonText}
          </span>
        ) : (
          <span className="text-[12px] leading-snug text-papeliz-ink-subtle">{choiceTileLine}</span>
        )}
      </span>
      {/* The badge's row takes the tile's whole width and comes after the radio, which the tile also
          orders last, so the radio keeps the top row's right edge. */}
      {isChoiceTileBadgeShown && <span className="order-last flex basis-full">{choiceTileBadge}</span>}
    </label>
  )
}

type PapelizNewVaultBrowserStorageOffNotePlacement = { browserStorageOffNoteLeftPx: number } & ({ browserStorageOffNoteTopPx: number } | { browserStorageOffNoteBottomPx: number })

// Browser Storage in Papeliz for Windows: shown beside Folder Storage but never chosen, since a vault kept in the app's
// browser storage would go whenever its browser data is cleared. It sits in a soft red with its Risky badge at the lower
// left. With the pointer anywhere on it, its border and ground deepen a little and the note says why, drawn over the
// whole page under the tile. The info icon after its name shows the same note on keyboard focus, and keeps it open after
// a click until a second one, Esc or a scroll. Screen readers hear the note as the radio's and the icon's description.
function PapelizNewVaultBrowserStorageOffInDesktopAppTile({
  choiceTileGroupName,
  NewVaultPlaceIcon,
  newVaultPlaceTitle,
  newVaultPlaceBadge,
}: {
  choiceTileGroupName: string
  NewVaultPlaceIcon: LucideIcon
  newVaultPlaceTitle: string
  newVaultPlaceBadge: ReactNode
}) {
  const browserStorageOffTileIdPrefix = useId()
  const browserStorageOffTitleId = `${browserStorageOffTileIdPrefix}-title`
  const browserStorageOffLineId = `${browserStorageOffTileIdPrefix}-line`
  const browserStorageOffBadgeId = `${browserStorageOffTileIdPrefix}-badge`
  const browserStorageOffNoteId = `${browserStorageOffTileIdPrefix}-note`
  const browserStorageOffTileRef = useRef<HTMLLabelElement>(null)
  const [isBrowserStorageOffTileHovered, setIsBrowserStorageOffTileHovered] = useState(false)
  const [isBrowserStorageOffNoteFocusShown, setIsBrowserStorageOffNoteFocusShown] = useState(false)
  const [isBrowserStorageOffNotePinned, setIsBrowserStorageOffNotePinned] = useState(false)
  const [browserStorageOffNotePlacement, setBrowserStorageOffNotePlacement] = useState<PapelizNewVaultBrowserStorageOffNotePlacement | null>(null)
  const isBrowserStorageOffNoteShown =
    (isBrowserStorageOffTileHovered || isBrowserStorageOffNoteFocusShown || isBrowserStorageOffNotePinned) && browserStorageOffNotePlacement !== null

  const placeBrowserStorageOffNote = () => {
    const browserStorageOffTileElement = browserStorageOffTileRef.current
    if (browserStorageOffTileElement === null) return
    const browserStorageOffTileRect = browserStorageOffTileElement.getBoundingClientRect()
    const browserStorageOffNoteLeftPx = Math.min(
      Math.max(browserStorageOffTileRect.right - papelizNewVaultBrowserStorageOffNoteWidthPx, papelizNewVaultBrowserStorageOffNoteEdgeGapPx),
      window.innerWidth - papelizNewVaultBrowserStorageOffNoteWidthPx - papelizNewVaultBrowserStorageOffNoteEdgeGapPx,
    )
    setBrowserStorageOffNotePlacement(
      window.innerHeight - browserStorageOffTileRect.bottom >= papelizNewVaultBrowserStorageOffNoteRoomNeededBelowPx
        ? { browserStorageOffNoteLeftPx, browserStorageOffNoteTopPx: browserStorageOffTileRect.bottom + papelizNewVaultBrowserStorageOffNoteTileGapPx }
        : { browserStorageOffNoteLeftPx, browserStorageOffNoteBottomPx: window.innerHeight - browserStorageOffTileRect.top + papelizNewVaultBrowserStorageOffNoteTileGapPx },
    )
  }

  const hideBrowserStorageOffNote = () => {
    setIsBrowserStorageOffTileHovered(false)
    setIsBrowserStorageOffNoteFocusShown(false)
    setIsBrowserStorageOffNotePinned(false)
  }

  // A scroll would leave the note behind, so it closes.
  useEffect(() => {
    if (!isBrowserStorageOffNoteShown) return
    window.addEventListener('scroll', hideBrowserStorageOffNote, { capture: true, passive: true })
    window.addEventListener('resize', hideBrowserStorageOffNote)
    return () => {
      window.removeEventListener('scroll', hideBrowserStorageOffNote, { capture: true })
      window.removeEventListener('resize', hideBrowserStorageOffNote)
    }
  }, [isBrowserStorageOffNoteShown])

  return (
    <>
      <label
        ref={browserStorageOffTileRef}
        data-papeliz-new-vault-browser-storage-off-tile=""
        onMouseEnter={() => {
          placeBrowserStorageOffNote()
          setIsBrowserStorageOffTileHovered(true)
        }}
        onMouseLeave={() => setIsBrowserStorageOffTileHovered(false)}
        className={joinPapelizClassNames(
          'flex cursor-not-allowed flex-wrap items-start gap-x-2.5 gap-y-2 rounded-xl border px-2.5 py-2 transition-[background-color,border-color] duration-[180ms] ease-out',
          isBrowserStorageOffNoteShown
            ? 'border-papeliz-diff-removed-ink/45 bg-[color-mix(in_srgb,var(--color-papeliz-diff-removed)_70%,var(--color-papeliz-surface))]'
            : 'border-papeliz-diff-removed-ink/28 bg-[color-mix(in_srgb,var(--color-papeliz-diff-removed)_55%,var(--color-papeliz-surface))]',
        )}
      >
        <span
          aria-hidden="true"
          className="grid size-[30px] flex-none place-items-center rounded-lg bg-[color-mix(in_srgb,var(--color-papeliz-diff-removed-ink)_12%,var(--color-papeliz-surface))] text-papeliz-diff-removed-ink opacity-80"
        >
          <NewVaultPlaceIcon className="size-4" />
        </span>
        <input
          type="radio"
          name={choiceTileGroupName}
          value="browser-vault-in-opfs"
          checked={false}
          disabled
          readOnly
          aria-labelledby={`${browserStorageOffTitleId} ${browserStorageOffLineId} ${browserStorageOffBadgeId}`}
          aria-describedby={browserStorageOffNoteId}
          className={joinPapelizClassNames(papelizNewVaultChoiceTileRadioClassName, 'opacity-55')}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center gap-1">
            <span id={browserStorageOffTitleId} className="text-[13.5px] leading-tight font-semibold text-papeliz-ink opacity-80">
              {newVaultPlaceTitle}
            </span>
            <button
              type="button"
              aria-label={papelizNewVaultBrowserStorageOffInDesktopAppInfoButtonLabel}
              aria-describedby={browserStorageOffNoteId}
              aria-expanded={isBrowserStorageOffNotePinned}
              onFocus={(focusEvent) => {
                // A keyboard user sees it on focus; a click decides for itself below.
                if (!focusEvent.currentTarget.matches(':focus-visible')) return
                placeBrowserStorageOffNote()
                setIsBrowserStorageOffNoteFocusShown(true)
              }}
              onBlur={() => {
                setIsBrowserStorageOffNoteFocusShown(false)
                setIsBrowserStorageOffNotePinned(false)
              }}
              onClick={() => {
                placeBrowserStorageOffNote()
                setIsBrowserStorageOffNotePinned(!isBrowserStorageOffNotePinned)
              }}
              onKeyDown={(keyDownEvent) => {
                if (keyDownEvent.key !== 'Escape' || !isBrowserStorageOffNoteShown) return
                // Esc closes only the note, not the form around it.
                keyDownEvent.preventDefault()
                hideBrowserStorageOffNote()
              }}
              className="inline-grid size-[18px] flex-none cursor-pointer place-items-center rounded-full text-papeliz-diff-removed-ink transition-colors hover:bg-papeliz-diff-removed aria-expanded:bg-papeliz-diff-removed"
            >
              <Info className="size-[13px]" aria-hidden="true" />
            </button>
          </span>
          <span id={browserStorageOffLineId} className="text-[12px] leading-snug text-papeliz-ink-subtle">
            {papelizNewVaultBrowserStorageOffInDesktopAppLine}
          </span>
        </span>
        <span id={browserStorageOffBadgeId} className="order-last flex basis-full">
          {newVaultPlaceBadge}
        </span>
      </label>
      <span id={browserStorageOffNoteId} className="sr-only">
        {papelizNewVaultBrowserStorageOffInDesktopAppNote}
      </span>
      {isBrowserStorageOffNoteShown &&
        createPortal(
          <div
            aria-hidden="true"
            data-papeliz-new-vault-browser-storage-off-note=""
            style={{
              left: browserStorageOffNotePlacement.browserStorageOffNoteLeftPx,
              top: 'browserStorageOffNoteTopPx' in browserStorageOffNotePlacement ? browserStorageOffNotePlacement.browserStorageOffNoteTopPx : undefined,
              bottom: 'browserStorageOffNoteBottomPx' in browserStorageOffNotePlacement ? browserStorageOffNotePlacement.browserStorageOffNoteBottomPx : undefined,
              width: papelizNewVaultBrowserStorageOffNoteWidthPx,
            }}
            className="pointer-events-none fixed z-50 rounded-xl bg-papeliz-ink px-3.5 py-3 text-left font-normal whitespace-normal text-papeliz-surface shadow-papeliz-pop"
          >
            <p className="text-[12px] leading-[1.45] text-papeliz-surface/90">{papelizNewVaultBrowserStorageOffInDesktopAppNote}</p>
          </div>,
          document.body,
        )}
    </>
  )
}

// A place's badge as a small pill: on a tile's own row, or, in the one place's plain line, inline before its words.
function PapelizNewVaultPlaceBadge({
  newVaultPlaceBadgeTone,
  isNewVaultPlaceBadgeBeforeWords = false,
  children,
}: {
  newVaultPlaceBadgeTone: PapelizNewVaultPlaceBadgeTone
  isNewVaultPlaceBadgeBeforeWords?: boolean
  children: ReactNode
}) {
  return (
    <span
      className={joinPapelizClassNames(
        'inline-block rounded-full border px-1.5 text-[10px] leading-snug font-semibold',
        isNewVaultPlaceBadgeBeforeWords && 'mr-1',
        papelizNewVaultPlaceBadgeToneClassNames[newVaultPlaceBadgeTone],
      )}
    >
      {children}
    </span>
  )
}

// A red line under Location: the name taken in the place picked, or why Create Vault didn't work.
function PapelizNewVaultFailureLine({ children, newVaultFailureLineId }: { children: ReactNode; newVaultFailureLineId?: string }) {
  return (
    <p id={newVaultFailureLineId} role="alert" className="mt-1.5 flex items-start gap-2 rounded-lg bg-papeliz-diff-removed px-2.5 py-1.5 text-[12px] leading-snug font-medium text-papeliz-diff-removed-ink">
      <TriangleAlert className="mt-px size-3.5 flex-none" aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}

// New Vault, in the start card in place of Recent Vaults, the same on the web and in Papeliz for
// Windows: the vault's name, then Location, then Encryption, then (in a build with Sync) "Sync This
// Vault", each under a small heading, with Cancel at the footer's left edge and Create Vault at its
// right. Location shows the storage places as two tiles: on the web the ones this browser has (or,
// where only one works, that one as a plain line), then for Folder Storage the folder it goes in, with
// Browse…; in Papeliz for Windows Folder Storage, chosen, beside Browser Storage, which it can't use and
// says why, then the folder the vault's folder will be made in, as its whole path, with Browse… to pick
// another. Compare, on the web, shows how the places differ. Encryption is Standard or End-to-end,
// Standard first; End-to-end asks its passphrase in place, twice, with the warning that it can't be
// recovered. "Sync This Vault" syncs the vault with the kind picked above it. Create Vault stays off
// until the vault can be made, and says why. Esc cancels.
export function PapelizNewVaultForm({
  newVaultFormHeadingId,
  folderAccessOffReasonText,
  browserVaultOffReasonText,
  suggestedNewVaultName,
  initialNewVaultPlace,
  existingBrowserVaultRecords,
  newVaultFromTemplate,
  newVaultTemplateNotReadyWords = null,
  isNewVaultConfirmHeld = false,
  onNewVaultParentFolderPick,
  isNewVaultFolderNameEditable = false,
  onNewVaultExistingFolderVaultOpen,
  areNewVaultEncryptionAndSyncPartsShown = false,
  newVaultCreateFailureMessage = null,
  isNewVaultDefaultParentFolderRead = true,
  onNewVaultBrowserStorageOffChoose,
  onNewVaultConfirm,
  onNewVaultCancel,
  newVaultFormPreview,
}: PapelizNewVaultFormProps) {
  const newVaultNameInputRef = useRef<HTMLInputElement>(null)
  const newVaultFormFooterRef = usePapelizFooterEqualButtonWidthRef(128)
  const newVaultFormIdPrefix = useId()
  const newVaultPlaceOffReasonTexts: Record<PapelizNewVaultPlace, string | null> = {
    'folder-on-disk': folderAccessOffReasonText,
    'browser-vault-in-opfs': browserVaultOffReasonText,
  }
  const isFolderVaultOn = isPapelizDesktopApp || folderAccessOffReasonText === null
  // The start card's own form keeps Browser Storage where this browser keeps no vault: it looks like any place, and
  // choosing it shows the start card's panel error, while Folder Storage stays chosen.
  const isBrowserStorageKeptWhileOff = onNewVaultBrowserStorageOffChoose !== undefined && !isPapelizDesktopApp && isFolderVaultOn && browserVaultOffReasonText !== null
  const shownNewVaultPlaceOffReasonTexts: Record<PapelizNewVaultPlace, string | null> = isBrowserStorageKeptWhileOff
    ? { ...newVaultPlaceOffReasonTexts, 'browser-vault-in-opfs': null }
    : newVaultPlaceOffReasonTexts
  const [typedNewVaultName, setTypedNewVaultName] = useState(newVaultFormPreview?.firstTypedNewVaultName ?? suggestedNewVaultName)
  // The name suggested can change after the form opens (the vaults are read a moment later, and "Notes"
  // turns out to be taken): until the person types in the field, the field follows it.
  const [isNewVaultNameTyped, setIsNewVaultNameTyped] = useState((newVaultFormPreview?.firstTypedNewVaultName ?? null) !== null)
  const [shownSuggestedNewVaultName, setShownSuggestedNewVaultName] = useState(suggestedNewVaultName)
  if (shownSuggestedNewVaultName !== suggestedNewVaultName) {
    setShownSuggestedNewVaultName(suggestedNewVaultName)
    if (!isNewVaultNameTyped) setTypedNewVaultName(suggestedNewVaultName)
  }
  const [chosenNewVaultPlace, setChosenNewVaultPlace] = useState<PapelizNewVaultPlace>(
    isPapelizDesktopApp
      ? 'folder-on-disk'
      : initialNewVaultPlace !== undefined && newVaultPlaceOffReasonTexts[initialNewVaultPlace] === null
        ? initialNewVaultPlace
        : isFolderVaultOn
          ? 'folder-on-disk'
          : 'browser-vault-in-opfs',
  )
  const isFolderVaultChosen = chosenNewVaultPlace === 'folder-on-disk'
  // A folder vault's name is its own when its folder has a name of its own; otherwise the folder takes
  // the vault's name, so it follows a folder's rule.
  const isNewVaultFolderNameOwn = isNewVaultFolderNameEditable && isFolderVaultChosen
  const newVaultNameProblem = isFolderVaultChosen
    ? isNewVaultFolderNameOwn
      ? findPapelizVaultOwnNameProblem(typedNewVaultName)
      : findPapelizNewFolderVaultNameProblem(typedNewVaultName)
    : findPapelizBrowserVaultNameProblem(typedNewVaultName, existingBrowserVaultRecords, null)
  const trimmedNewVaultName = typedNewVaultName.trim()

  // The vault's folder name: the vault's name made a folder's, until it is typed by hand (Folder Name,
  // or a free name pressed), when it stops following.
  const newVaultFolderNameInputRef = useRef<HTMLInputElement>(null)
  const [handTypedNewVaultFolderName, setHandTypedNewVaultFolderName] = useState<string | null>(newVaultFormPreview?.firstHandTypedNewVaultFolderName ?? null)
  const [isNewVaultFolderNameFieldShown, setIsNewVaultFolderNameFieldShown] = useState(newVaultFormPreview?.isNewVaultFolderNameFieldShownFirst ?? false)
  const shownNewVaultFolderName = isNewVaultFolderNameOwn ? readPapelizNewVaultFolderName(typedNewVaultName, handTypedNewVaultFolderName) : typedNewVaultName
  const newVaultFolderName = shownNewVaultFolderName.trim()
  const newVaultFolderNameProblem = isNewVaultFolderNameOwn ? findPapelizNewFolderVaultNameProblem(newVaultFolderName) : null
  // While it follows, an empty vault name leaves the folder unnamed too.
  const isNewVaultFolderNameUnnamed = newVaultFolderName === '' || (handTypedNewVaultFolderName === null && trimmedNewVaultName === '')
  useEffect(() => {
    if (isNewVaultFolderNameFieldShown) newVaultFolderNameInputRef.current?.focus()
  }, [isNewVaultFolderNameFieldShown])

  // The web shows its places as tiles while both can be used, or neither can (each then says why); a
  // browser with only one shows it as a plain line. Papeliz for Windows keeps every vault in a folder: it shows both
  // tiles, with Browser Storage off.
  const usableNewVaultPlaces = papelizNewVaultPlaceDescriptions.filter((newVaultPlaceDescription) => shownNewVaultPlaceOffReasonTexts[newVaultPlaceDescription.newVaultPlace] === null)
  const onlyUsableNewVaultPlaceDescription = !isPapelizDesktopApp && usableNewVaultPlaces.length === 1 ? usableNewVaultPlaces[0] : undefined
  const areNewVaultPlaceTilesShown = onlyUsableNewVaultPlaceDescription === undefined
  const [isNewVaultPlaceComparisonShown, setIsNewVaultPlaceComparisonShown] = useState(newVaultFormPreview?.isNewVaultPlaceComparisonShownFirst ?? false)

  // Where the vault's folder goes. Papeliz for Windows starts at `<Documents>\Papeliz`; the web, which
  // can't reach a folder until one is picked, starts with none.
  const isNewVaultParentFolderRowShown = isFolderVaultChosen && onNewVaultParentFolderPick !== undefined
  const [newVaultParentFolder, setNewVaultParentFolder] = useState<PapelizNewVaultParentFolder | null>(newVaultFormPreview?.firstNewVaultParentFolder ?? null)
  const [isNewVaultParentFolderPicking, setIsNewVaultParentFolderPicking] = useState(false)
  const isNewVaultParentFolderPicked = useRef((newVaultFormPreview?.firstNewVaultParentFolder ?? null) !== null)
  const isNewVaultParentFolderPickable = onNewVaultParentFolderPick !== undefined
  useEffect(() => {
    if (!isPapelizDesktopApp || !isNewVaultParentFolderPickable || !isNewVaultDefaultParentFolderRead) return
    let isNewVaultFormLeft = false
    void readPapelizNewVaultDefaultParentFolder().then((newVaultDefaultParentFolder) => {
      if (!isNewVaultFormLeft && !isNewVaultParentFolderPicked.current) setNewVaultParentFolder(newVaultDefaultParentFolder)
    })
    return () => {
      isNewVaultFormLeft = true
    }
  }, [isNewVaultParentFolderPickable, isNewVaultDefaultParentFolderRead])
  // The place picked, or null when nothing was.
  const pickNewVaultParentFolder = async (): Promise<PapelizNewVaultParentFolder | null> => {
    if (onNewVaultParentFolderPick === undefined) return null
    setIsNewVaultParentFolderPicking(true)
    try {
      const pickedNewVaultParentFolder = await onNewVaultParentFolderPick()
      if (pickedNewVaultParentFolder === null) return null
      isNewVaultParentFolderPicked.current = true
      setNewVaultParentFolder(pickedNewVaultParentFolder)
      return pickedNewVaultParentFolder
    } finally {
      setIsNewVaultParentFolderPicking(false)
    }
  }

  // Whether the place picked already has the folder's name: looked at a moment after the name or place
  // changes. In New Vault's own form a name taken comes with the next free one.
  const [newVaultFolderNameTakenReading, setNewVaultFolderNameTakenReading] = useState<{
    readNewVaultParentFolder: PapelizNewVaultParentFolder
    readNewVaultFolderName: string
    newVaultFolderNameTaken: PapelizNewVaultFolderNameTaken | null
    newVaultFreeFolderName: string | null
  } | null>(() =>
    newVaultParentFolder === null || newVaultFormPreview === undefined
      ? null
      : {
          readNewVaultParentFolder: newVaultParentFolder,
          readNewVaultFolderName: newVaultFolderName,
          newVaultFolderNameTaken: newVaultFormPreview.firstNewVaultFolderNameTaken,
          newVaultFreeFolderName: newVaultFormPreview.firstNewVaultFreeFolderName,
        },
  )
  const isNewVaultFolderNameCheckable = isNewVaultParentFolderRowShown && newVaultParentFolder !== null && findPapelizNewFolderVaultNameProblem(newVaultFolderName) === null
  // A preview's made-up place is never read: its first reading stands.
  const isNewVaultFormPreview = newVaultFormPreview !== undefined
  useEffect(() => {
    if (!isNewVaultFolderNameCheckable || newVaultParentFolder === null || isNewVaultFormPreview) return
    let isCheckOutdated = false
    const newVaultFolderNameTakenCheckTimer = setTimeout(() => {
      void (async () => {
        const newVaultFolderNameTaken = await findPapelizNewVaultFolderNameTaken(newVaultParentFolder, newVaultFolderName)
        const newVaultFreeFolderName =
          newVaultFolderNameTaken !== null && isNewVaultFolderNameEditable ? await findPapelizNewVaultFreeFolderName(newVaultParentFolder, newVaultFolderName) : null
        if (!isCheckOutdated) {
          setNewVaultFolderNameTakenReading({ readNewVaultParentFolder: newVaultParentFolder, readNewVaultFolderName: newVaultFolderName, newVaultFolderNameTaken, newVaultFreeFolderName })
        }
      })()
    }, papelizNewVaultFolderNameTakenCheckDelayMilliseconds)
    return () => {
      isCheckOutdated = true
      clearTimeout(newVaultFolderNameTakenCheckTimer)
    }
  }, [isNewVaultFolderNameCheckable, isNewVaultFolderNameEditable, newVaultParentFolder, newVaultFolderName, isNewVaultFormPreview])
  const shownNewVaultFolderNameTakenReading =
    isNewVaultFolderNameCheckable &&
    newVaultFolderNameTakenReading !== null &&
    newVaultFolderNameTakenReading.readNewVaultParentFolder === newVaultParentFolder &&
    newVaultFolderNameTakenReading.readNewVaultFolderName === newVaultFolderName
      ? newVaultFolderNameTakenReading
      : null
  const newVaultFolderNameTaken = shownNewVaultFolderNameTakenReading?.newVaultFolderNameTaken ?? null
  const newVaultFreeFolderName = shownNewVaultFolderNameTakenReading?.newVaultFreeFolderName ?? null

  // Encryption, in every build, and "Sync This Vault" in a build with Sync. The switch is off until the
  // person is signed in to Sync, then on unless they turn it off. A closed account keeps it off and says
  // so, with no Sign In.
  const isPapelizSyncInThisBuild = useMemo(
    () => isPapelizSyncEngineInThisBuild || readPapelizSyncDevFakeEngineScenarioText() !== null || newVaultFormPreview?.isSyncPartShownOnPreviewEngine === true,
    [newVaultFormPreview],
  )
  const newVaultPartsKind = readPapelizNewVaultPartsKind(areNewVaultEncryptionAndSyncPartsShown, isPapelizSyncInThisBuild)
  const [chosenNewVaultEncryptionKind, setChosenNewVaultEncryptionKind] = useState<PapelizVaultEncryptionKind>(newVaultFormPreview?.firstNewVaultEncryptionKind ?? 'standard')
  const [typedNewVaultPassphrase, setTypedNewVaultPassphrase] = useState(newVaultFormPreview?.firstTypedNewVaultPassphrase ?? '')
  const [repeatedNewVaultPassphrase, setRepeatedNewVaultPassphrase] = useState(newVaultFormPreview?.firstRepeatedNewVaultPassphrase ?? '')
  const newVaultEncryptionPick: PapelizNewVaultEncryptionPick | null =
    newVaultPartsKind === 'none' ? null : { chosenNewVaultEncryptionKind, typedNewVaultPassphrase, repeatedNewVaultPassphrase }
  const loadPapelizSyncEngine = usePapelizSyncEngineStore((syncEngineState) => syncEngineState.loadPapelizSyncEngine)
  const syncEngineLoadState = usePapelizSyncEngineStore((syncEngineState) => syncEngineState.syncEngineLoadState)
  const syncEngineReading = usePapelizSyncEngineSnapshot()
  const blockedSyncSignInPageUrl = usePapelizSyncFlowStore((syncFlowState) => syncFlowState.blockedSyncSignInPageUrl)
  // A preview reads the previewer's made-up engine and never loads the live one.
  useEffect(() => {
    if (newVaultPartsKind === 'encryption-and-sync-switch' && !isNewVaultFormPreview) void loadPapelizSyncEngine()
  }, [newVaultPartsKind, loadPapelizSyncEngine, isNewVaultFormPreview])
  const newVaultSyncSignInState = syncEngineReading === null ? 'not-signed-in' : readPapelizNewVaultSyncSignInState(syncEngineReading.syncEngineSnapshot)
  const isSignedInToSync = newVaultSyncSignInState === 'signed-in'
  const [syncThisVaultSwitchPick, setSyncThisVaultSwitchPick] = useState<boolean | null>(newVaultFormPreview?.firstSyncThisVaultSwitchPick ?? null)
  const [isSyncSignInRunning, setIsSyncSignInRunning] = useState(false)
  const [syncSignInFailureWords, setSyncSignInFailureWords] = useState<string | null>(newVaultFormPreview?.firstSyncSignInFailureWords ?? null)
  const isSyncThisVaultOn = newVaultPartsKind === 'encryption-and-sync-switch' && isPapelizNewVaultSyncThisVaultOn(newVaultSyncSignInState, syncThisVaultSwitchPick, chosenNewVaultEncryptionKind)
  const signInToSyncFromNewVault = () => {
    if (newVaultFormPreview !== undefined) {
      newVaultFormPreview.onNewVaultSyncSignInPressedInPreview()
      return
    }
    if (syncEngineReading === null) return
    setSyncSignInFailureWords(null)
    setIsSyncSignInRunning(true)
    void startPapelizSyncSignInFromClick(syncEngineReading.papelizSyncEngine, null)
      .then((signInFromClickOutcome) => setSyncSignInFailureWords(describePapelizSyncSignInFromClickFailure(signInFromClickOutcome)))
      .finally(() => setIsSyncSignInRunning(false))
  }

  // Create Vault waits only while the vault is being made or its folder picked. Before the form is ready it stays blue: a
  // press puts focus on what's missing, which says why next to it, until something in the form changes.
  const isNewVaultCreateBusy = isNewVaultConfirmHeld || isNewVaultParentFolderPicking
  const newVaultCreateBlock = findPapelizNewVaultCreateBlock({
    newVaultNameProblem,
    newVaultFolderNameProblem,
    newVaultFolderNameTaken,
    newVaultEncryptionPick,
    isNewVaultConfirmHeld: isNewVaultCreateBusy || newVaultTemplateNotReadyWords !== null,
  })
  const [isNewVaultCreatePressedBeforeReady, setIsNewVaultCreatePressedBeforeReady] = useState(newVaultFormPreview?.isNewVaultCreatePressedFirst === true)
  const shownNewVaultCreateBlock = isNewVaultCreatePressedBeforeReady && !isNewVaultCreateBusy ? newVaultCreateBlock : null
  const newVaultPassphraseNotReadyField =
    shownNewVaultCreateBlock !== 'passphrase-not-ready' ? null : isPapelizSyncPassphraseLongEnough(typedNewVaultPassphrase) ? 'repeated-passphrase' : 'new-passphrase'
  const newVaultFormScrollAreaRef = useRef<HTMLDivElement>(null)
  const showWhyNewVaultCantBeMadeYet = (pressedNewVaultCreateBlock: PapelizNewVaultCreateBlock) => {
    setIsNewVaultCreatePressedBeforeReady(true)
    const newVaultFormScrollArea = newVaultFormScrollAreaRef.current
    if (pressedNewVaultCreateBlock === 'name-problem') newVaultNameInputRef.current?.focus()
    else if (pressedNewVaultCreateBlock === 'folder-name-problem') (newVaultFolderNameInputRef.current ?? newVaultNameInputRef.current)?.focus()
    else if (pressedNewVaultCreateBlock === 'passphrase-not-ready') {
      const newVaultPassphraseInputs = newVaultFormScrollArea?.querySelectorAll<HTMLInputElement>('input[autocomplete="new-password"]')
      newVaultPassphraseInputs?.[isPapelizSyncPassphraseLongEnough(typedNewVaultPassphrase) ? 1 : 0]?.focus()
    } else if (pressedNewVaultCreateBlock === 'folder-name-taken') {
      newVaultFormScrollArea?.querySelector(`[id="${newVaultFormIdPrefix}-parent-folder-line"]`)?.scrollIntoView({ block: 'nearest' })
    } else newVaultFormScrollArea?.querySelector('[data-papeliz-new-vault-template-card]')?.scrollIntoView({ block: 'nearest' })
  }

  // The Name field opens with the name chosen, ready to type over.
  useEffect(() => {
    newVaultNameInputRef.current?.focus()
    newVaultNameInputRef.current?.select()
  }, [])

  // Why the last Create Vault failed shows in place of the form until Cancel brings the form back.
  const [cancelledNewVaultCreateFailureMessage, setCancelledNewVaultCreateFailureMessage] = useState<string | null>(null)
  const shownNewVaultCreateFailureMessage =
    newVaultCreateFailureMessage !== null && newVaultCreateFailureMessage !== cancelledNewVaultCreateFailureMessage ? newVaultCreateFailureMessage : null

  const confirmNewVault = async () => {
    if (newVaultCreateBlock !== null) {
      if (!isNewVaultCreateBusy) showWhyNewVaultCantBeMadeYet(newVaultCreateBlock)
      return
    }
    setCancelledNewVaultCreateFailureMessage(null)
    let confirmedNewVaultParentFolder = isNewVaultParentFolderRowShown ? newVaultParentFolder : null
    // New Vault's own form picks the place first when none is picked yet (the folder window needs this
    // click), and stops there when the folder's name is taken in it: the line under Location then says
    // so, with its fixes, and nothing is made.
    if (isNewVaultFolderNameOwn && isNewVaultParentFolderRowShown && confirmedNewVaultParentFolder === null) {
      confirmedNewVaultParentFolder = await pickNewVaultParentFolder()
      if (confirmedNewVaultParentFolder === null) return
      if ((await findPapelizNewVaultFolderNameTaken(confirmedNewVaultParentFolder, newVaultFolderName)) !== null) return
    }
    const newVaultEncryptionChoice = readPapelizNewVaultEncryptionChoice(newVaultEncryptionPick)
    onNewVaultConfirm(trimmedNewVaultName, chosenNewVaultPlace, {
      newVaultParentFolder: confirmedNewVaultParentFolder,
      newVaultFolderName: isNewVaultFolderNameOwn ? newVaultFolderName : null,
      newVaultEncryptionChoice,
      newVaultSyncVaultEncryptionChoice: readPapelizNewVaultSyncVaultEncryptionChoice(isSyncThisVaultOn, newVaultEncryptionChoice),
    })
  }

  const locationHeadingId = `${newVaultFormIdPrefix}-location-heading`
  const syncHeadingId = `${newVaultFormIdPrefix}-sync-heading`
  const encryptionHeadingId = `${newVaultFormIdPrefix}-encryption-heading`
  const newVaultParentFolderLineId = `${newVaultFormIdPrefix}-parent-folder-line`
  const newVaultPlaceComparisonId = `${newVaultFormIdPrefix}-place-comparison`
  const keptPlaceWords = isPapelizDesktopApp ? 'on this computer' : isFolderVaultChosen ? 'in your folder' : isPapelizMobileApp ? 'in App Storage' : 'in this browser'

  return (
    <div
      onKeyDown={(keyDownEvent) => {
        if (keyDownEvent.key !== 'Escape' || keyDownEvent.defaultPrevented) return
        keyDownEvent.preventDefault()
        onNewVaultCancel()
      }}
      className="papeliz-welcome-enter flex min-h-0 flex-1 flex-col"
    >
      <div className="px-3 pt-[11px] pb-1">
        <div className="flex items-center gap-2">
          <h2 id={newVaultFormHeadingId} className="text-[18px] font-semibold tracking-[-0.01em]">
            New Vault
          </h2>
          <a
            href={papelizNewVaultHelpArticleUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={papelizNewVaultHelpLinkLabel}
            title={papelizNewVaultHelpLinkLabel}
            className="grid size-[22px] flex-none place-items-center rounded-full border border-papeliz-line text-[12.5px] leading-none font-bold text-papeliz-ink-muted transition-colors hover:border-papeliz-blue-line hover:bg-papeliz-blue-soft hover:text-papeliz-blue"
          >
            ?
          </a>
        </div>
      </div>

      {shownNewVaultCreateFailureMessage !== null ? (
        <PapelizStartCardPanelMessage
          startCardPanelMessageTone="error"
          startCardPanelMessageTitle="Couldn’t Make the Vault"
          startCardPanelMessageLine={shownNewVaultCreateFailureMessage}
          startCardPanelMessageActions={[{ startCardPanelMessageActionLabel: 'Try Again', startCardPanelMessageActionVariant: 'primary', onStartCardPanelMessageAction: () => void confirmNewVault() }]}
          onStartCardPanelMessageCancel={() => setCancelledNewVaultCreateFailureMessage(shownNewVaultCreateFailureMessage)}
        />
      ) : syncSignInFailureWords !== null ? (
        <PapelizStartCardPanelMessage
          startCardPanelMessageTone="error"
          startCardPanelMessageTitle="Sign-In Didn’t Finish"
          startCardPanelMessageLine={syncSignInFailureWords}
          startCardPanelMessageActions={[{ startCardPanelMessageActionLabel: 'Try Again', startCardPanelMessageActionVariant: 'primary', onStartCardPanelMessageAction: signInToSyncFromNewVault }]}
          onStartCardPanelMessageCancel={() => setSyncSignInFailureWords(null)}
        />
      ) : (
        // The form and its footer; in place of both, why the last Create Vault or Sign In didn't work.
        <>
          <div ref={newVaultFormScrollAreaRef} className="papeliz-start-card-panel-scroller flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-2 pb-3">
            {newVaultFromTemplate !== undefined && (
              <div data-papeliz-new-vault-template-card="" className="flex flex-none flex-col gap-2 rounded-xl border border-papeliz-line bg-papeliz-surface-soft px-2.5 py-2">
                <div className="flex items-center gap-3">
                  {newVaultFromTemplate.newVaultTemplateThumbnail}
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-[13.5px] font-semibold">From {newVaultFromTemplate.newVaultTemplateName}</span>
                    <span className="truncate text-[11.5px] text-papeliz-ink-subtle">{newVaultFromTemplate.newVaultTemplateDetailLine}</span>
                  </span>
                </div>
                {newVaultFromTemplate.newVaultTemplateStatus}
                {shownNewVaultCreateBlock === 'held' && newVaultTemplateNotReadyWords !== null && <PapelizFormNotReadyLine formNotReadyLineWords={newVaultTemplateNotReadyWords} />}
              </div>
            )}
            <div>
              <PapelizBrowserVaultNameField
                browserVaultNameInputRef={newVaultNameInputRef}
                typedBrowserVaultName={typedNewVaultName}
                browserVaultNameProblem={newVaultNameProblem}
                browserVaultNameProblemId={`${newVaultFormIdPrefix}-name-problem`}
                browserVaultNameNotReadyWords={shownNewVaultCreateBlock === 'name-problem' ? 'Type a name for the vault first.' : null}
                onBrowserVaultNameType={(typedBrowserVaultName) => {
                  setIsNewVaultNameTyped(true)
                  setTypedNewVaultName(typedBrowserVaultName)
                  setIsNewVaultCreatePressedBeforeReady(false)
                }}
                onBrowserVaultNameSubmit={() => void confirmNewVault()}
              />
            </div>

            <section aria-labelledby={locationHeadingId}>
              <PapelizNewVaultFormPartHeading
                newVaultFormPartHeadingId={locationHeadingId}
                newVaultFormPartHeadingEnd={
                  isPapelizNewVaultPlaceComparisonOffered && (
                    <button
                      type="button"
                      aria-expanded={isNewVaultPlaceComparisonShown}
                      aria-controls={newVaultPlaceComparisonId}
                      onClick={() => setIsNewVaultPlaceComparisonShown(!isNewVaultPlaceComparisonShown)}
                      className="rounded-full px-1.5 text-[12px] font-medium text-papeliz-blue hover:bg-papeliz-blue-soft"
                    >
                      {isNewVaultPlaceComparisonShown ? 'Hide Comparison' : 'Compare'}
                    </button>
                  )
                }
              >
                Location
              </PapelizNewVaultFormPartHeading>

              {areNewVaultPlaceTilesShown && (
                <div role="radiogroup" aria-labelledby={locationHeadingId} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {papelizNewVaultPlaceDescriptions.map((newVaultPlaceDescription) => {
                    const newVaultPlaceBadge = (
                      <PapelizNewVaultPlaceBadge newVaultPlaceBadgeTone={newVaultPlaceDescription.newVaultPlaceBadgeTone}>{newVaultPlaceDescription.newVaultPlaceBadgeText}</PapelizNewVaultPlaceBadge>
                    )
                    if (isPapelizDesktopApp && newVaultPlaceDescription.newVaultPlace === 'browser-vault-in-opfs') {
                      return (
                        <PapelizNewVaultBrowserStorageOffInDesktopAppTile
                          key={newVaultPlaceDescription.newVaultPlace}
                          choiceTileGroupName={`${newVaultFormIdPrefix}-new-vault-place`}
                          NewVaultPlaceIcon={newVaultPlaceDescription.NewVaultPlaceIcon}
                          newVaultPlaceTitle={newVaultPlaceDescription.newVaultPlaceTitle}
                          newVaultPlaceBadge={newVaultPlaceBadge}
                        />
                      )
                    }
                    const newVaultPlaceOffReasonText = isPapelizDesktopApp ? null : shownNewVaultPlaceOffReasonTexts[newVaultPlaceDescription.newVaultPlace]
                    return (
                      <PapelizNewVaultChoiceTile
                        key={newVaultPlaceDescription.newVaultPlace}
                        choiceTileGroupName={`${newVaultFormIdPrefix}-new-vault-place`}
                        choiceTileValue={newVaultPlaceDescription.newVaultPlace}
                        ChoiceTileIcon={newVaultPlaceDescription.NewVaultPlaceIcon}
                        choiceTileTitle={newVaultPlaceDescription.newVaultPlaceTitle}
                        choiceTileLine={newVaultPlaceDescription.newVaultPlaceLine}
                        choiceTileBadge={newVaultPlaceBadge}
                        isChoiceTileChosen={newVaultPlaceDescription.newVaultPlace === chosenNewVaultPlace}
                        choiceTileOffReasonText={newVaultPlaceOffReasonText}
                        choiceTileOffReasonId={`${newVaultFormIdPrefix}-${newVaultPlaceDescription.newVaultPlace}-off-reason`}
                        onChoiceTileChoose={() => {
                          if (isBrowserStorageKeptWhileOff && newVaultPlaceDescription.newVaultPlace === 'browser-vault-in-opfs') {
                            onNewVaultBrowserStorageOffChoose()
                            return
                          }
                          setChosenNewVaultPlace(newVaultPlaceDescription.newVaultPlace)
                        }}
                      />
                    )
                  })}
                </div>
              )}
              {onlyUsableNewVaultPlaceDescription !== undefined && (
                <div className="flex items-center gap-2.5 rounded-xl border border-papeliz-line bg-papeliz-surface px-2.5 py-2">
                  <span aria-hidden="true" className="grid size-[30px] flex-none place-items-center rounded-lg bg-papeliz-surface-gray text-papeliz-ink-muted">
                    <onlyUsableNewVaultPlaceDescription.NewVaultPlaceIcon className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-[13.5px] leading-tight font-semibold text-papeliz-ink">{onlyUsableNewVaultPlaceDescription.newVaultPlaceTitle}</span>
                    <span className="text-[12px] leading-snug text-papeliz-ink-subtle">
                      <PapelizNewVaultPlaceBadge newVaultPlaceBadgeTone={onlyUsableNewVaultPlaceDescription.newVaultPlaceBadgeTone} isNewVaultPlaceBadgeBeforeWords>
                        {onlyUsableNewVaultPlaceDescription.newVaultPlaceBadgeText}
                      </PapelizNewVaultPlaceBadge>
                      {onlyUsableNewVaultPlaceDescription.newVaultPlace === 'browser-vault-in-opfs'
                        ? papelizNewVaultOnlyBrowserVaultPlaceLine
                        : onlyUsableNewVaultPlaceDescription.newVaultPlaceLine}
                    </span>
                  </span>
                </div>
              )}

              {isNewVaultParentFolderRowShown && (
                <div className="mt-2">
                  <div className="flex items-center gap-2">
                    <p
                      className={joinPapelizClassNames(
                        'flex h-[34px] min-w-0 flex-1 items-center gap-2 rounded-lg border px-2.5 text-[12.5px] whitespace-nowrap',
                        newVaultFolderNameTaken !== null ? 'border-papeliz-diff-removed-ink/35 bg-papeliz-diff-removed' : 'border-papeliz-line bg-papeliz-surface-soft',
                      )}
                      title={newVaultParentFolder === null ? undefined : `${describePapelizNewVaultParentFolderPlace(newVaultParentFolder)}${newVaultFolderName}`}
                    >
                      <Folder className="size-4 flex-none text-papeliz-blue" aria-hidden="true" />
                      <span className="sr-only">Where the vault’s folder goes: </span>
                      {newVaultParentFolder === null ? (
                        <span className="truncate text-papeliz-ink-subtle italic">No folder picked yet</span>
                      ) : (
                        <span className="truncate text-papeliz-ink-muted" dir="ltr">
                          {describePapelizNewVaultParentFolderPlace(newVaultParentFolder)}
                          {isNewVaultFolderNameUnnamed ? (
                            <span className="text-papeliz-ink-subtle italic">{isNewVaultFolderNameOwn ? 'folder name' : 'vault name'}</span>
                          ) : (
                            <span className="font-semibold text-papeliz-ink">{newVaultFolderName}</span>
                          )}
                        </span>
                      )}
                    </p>
                    <button
                      type="button"
                      disabled={isNewVaultParentFolderPicking || isNewVaultConfirmHeld}
                      onClick={() => void pickNewVaultParentFolder()}
                      aria-describedby={newVaultParentFolderLineId}
                      aria-label="Browse for the Folder It Goes In"
                      className={joinPapelizClassNames(newVaultFormFooterButtonClassName, newVaultFormFooterCancelButtonColorClassName, 'h-[34px]')}
                    >
                      Browse…
                    </button>
                  </div>
                  {newVaultFolderNameTaken !== null && isNewVaultFolderNameOwn ? (
                    <>
                      <PapelizNewVaultFailureLine newVaultFailureLineId={newVaultParentFolderLineId}>
                        {describeNewFolderVaultNameTakenMessage(newVaultFolderNameTaken, newVaultFolderName)} Nothing in it is changed.
                      </PapelizNewVaultFailureLine>
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        {newVaultFreeFolderName !== null && (
                          <button
                            type="button"
                            disabled={isNewVaultConfirmHeld}
                            onClick={() => setHandTypedNewVaultFolderName(newVaultFreeFolderName)}
                            className={joinPapelizClassNames(newVaultFormFooterButtonClassName, newVaultFormFooterCancelButtonColorClassName, 'h-7')}
                          >
                            Use “{newVaultFreeFolderName}”
                          </button>
                        )}
                        {newVaultFolderNameTaken === 'folder-is-a-vault' && newVaultParentFolder !== null && onNewVaultExistingFolderVaultOpen !== undefined && (
                          <button
                            type="button"
                            disabled={isNewVaultConfirmHeld}
                            onClick={() => onNewVaultExistingFolderVaultOpen(newVaultParentFolder, newVaultFolderName)}
                            className={joinPapelizClassNames(newVaultFormFooterButtonClassName, newVaultFormFooterCancelButtonColorClassName, 'h-7')}
                          >
                            Open It
                          </button>
                        )}
                        {!isNewVaultFolderNameFieldShown && (
                          <button
                            type="button"
                            onClick={() => setIsNewVaultFolderNameFieldShown(true)}
                            className="rounded-full px-1 text-[12px] font-medium text-papeliz-blue hover:bg-papeliz-blue-soft"
                          >
                            Change Folder Name
                          </button>
                        )}
                      </div>
                    </>
                  ) : newVaultFolderNameTaken !== null ? (
                    <PapelizNewVaultFailureLine newVaultFailureLineId={newVaultParentFolderLineId}>
                      {describeNewFolderVaultNameTakenMessage(newVaultFolderNameTaken, newVaultFolderName)} Or open it with Open Vault.
                    </PapelizNewVaultFailureLine>
                  ) : (
                    <p id={newVaultParentFolderLineId} className="mt-1 text-[12px] leading-snug text-papeliz-ink-subtle">
                      {newVaultParentFolder === null ? (
                        'Choose where to keep the vault, now or at Create Vault.'
                      ) : isNewVaultFolderNameUnnamed || newVaultNameProblem !== null || newVaultFolderNameProblem !== null ? (
                        'Papeliz makes the vault’s folder here.'
                      ) : (
                        <>
                          Papeliz makes the folder <b className="font-semibold text-papeliz-ink-muted">{newVaultFolderName}</b> in “{readPapelizNewVaultParentFolderName(newVaultParentFolder)}”, with every note
                          in it {chosenNewVaultEncryptionKind === 'end-to-end' && newVaultEncryptionPick !== null ? 'encrypted' : 'as a Markdown file'}.
                        </>
                      )}
                      {isNewVaultFolderNameOwn && !isNewVaultFolderNameFieldShown && (
                        <>
                          {' '}
                          <button
                            type="button"
                            onClick={() => setIsNewVaultFolderNameFieldShown(true)}
                            className="rounded-full px-1 font-medium text-papeliz-blue hover:bg-papeliz-blue-soft"
                          >
                            Change Folder Name
                          </button>
                        </>
                      )}
                    </p>
                  )}
                  {isNewVaultFolderNameOwn && isNewVaultFolderNameFieldShown && (
                    <div className="mt-2">
                      <label className="block text-[12px] leading-snug font-semibold whitespace-nowrap text-papeliz-ink">
                        Folder Name
                        <input
                          ref={newVaultFolderNameInputRef}
                          value={shownNewVaultFolderName}
                          maxLength={200}
                          onChange={(changeEvent) => {
                            setHandTypedNewVaultFolderName(changeEvent.target.value)
                            setIsNewVaultCreatePressedBeforeReady(false)
                          }}
                          onKeyDown={(keyDownEvent) => {
                            if (keyDownEvent.key !== 'Enter') return
                            keyDownEvent.preventDefault()
                            void confirmNewVault()
                          }}
                          aria-invalid={newVaultFolderNameProblem !== null || undefined}
                          aria-describedby={newVaultFolderNameProblem === null ? undefined : `${newVaultFormIdPrefix}-folder-name-problem`}
                          autoComplete="off"
                          spellCheck={false}
                          className="mt-1 block h-[30px] w-full rounded-md border border-papeliz-line bg-papeliz-surface px-2.5 text-[13px] font-normal text-papeliz-ink focus:border-papeliz-blue-line focus:ring-2 focus:ring-papeliz-blue-line/55 focus:outline-none"
                        />
                      </label>
                      {shownNewVaultCreateBlock === 'folder-name-problem' && shownNewVaultFolderName.length === 0 ? (
                        <PapelizFormNotReadyLine formNotReadyLineId={`${newVaultFormIdPrefix}-folder-name-problem`} formNotReadyLineWords="Type a name for the folder first." />
                      ) : newVaultFolderNameProblem !== null && shownNewVaultFolderName.length > 0 ? (
                        <p id={`${newVaultFormIdPrefix}-folder-name-problem`} role="alert" className="mt-1 text-[12px] leading-snug font-medium text-papeliz-diff-removed-ink">
                          {describePapelizFailureCode(newVaultFolderNameProblem, { failedEntryName: newVaultFolderName, failedEntryKind: 'folder' })}
                        </p>
                      ) : (
                        <p className="mt-1 text-[12px] leading-snug text-papeliz-ink-subtle">
                          {handTypedNewVaultFolderName === null ? 'It follows the vault’s name until you change it.' : 'The vault keeps its own name; only the folder has this one.'}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
              {!isNewVaultParentFolderRowShown && chosenNewVaultPlace === 'browser-vault-in-opfs' && areNewVaultPlaceTilesShown && (
                <p className="mt-1.5 text-[12px] leading-snug text-papeliz-ink-subtle">{papelizNewVaultBrowserVaultKeptLine} Download backups to keep your notes safe.</p>
              )}

              {isPapelizNewVaultPlaceComparisonOffered && isNewVaultPlaceComparisonShown && (
                <div id={newVaultPlaceComparisonId} className="mt-2">
                  <PapelizNewVaultPlaceComparison chosenNewVaultPlace={chosenNewVaultPlace} newVaultPlaceOffReasonTexts={shownNewVaultPlaceOffReasonTexts} />
                </div>
              )}
            </section>

            {newVaultEncryptionPick !== null && (
              <PapelizNewVaultEncryptionPart
                newVaultEncryptionHeadingId={encryptionHeadingId}
                newVaultEncryptionPick={newVaultEncryptionPick}
                onNewVaultEncryptionKindChoose={setChosenNewVaultEncryptionKind}
                newVaultPassphraseNotReadyField={newVaultPassphraseNotReadyField}
                onNewVaultPassphraseType={(typedPassphrase) => {
                  setTypedNewVaultPassphrase(typedPassphrase)
                  setIsNewVaultCreatePressedBeforeReady(false)
                }}
                onNewVaultPassphraseRepeat={(repeatedPassphrase) => {
                  setRepeatedNewVaultPassphrase(repeatedPassphrase)
                  setIsNewVaultCreatePressedBeforeReady(false)
                }}
              />
            )}

            {newVaultPartsKind === 'encryption-and-sync-switch' && (
              <section aria-labelledby={syncHeadingId} className="flex flex-col gap-3">
                <div className="flex items-center gap-2.5 rounded-xl border border-papeliz-line px-2.5 py-2">
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <h3 id={syncHeadingId} className="text-[13.5px] leading-tight font-semibold text-papeliz-ink">
                      Sync This Vault
                    </h3>
                    <span className="text-[12px] leading-snug text-papeliz-ink-subtle">
                      {syncEngineLoadState === 'failed-to-load' ? (
                        'Papeliz Sync didn’t load. Turn it on later in Settings › Sync.'
                      ) : syncEngineReading === null ? (
                        'Checking Sync…'
                      ) : newVaultSyncSignInState === 'account-closed' ? (
                        describePapelizNewVaultSyncAccountClosedLine(keptPlaceWords)
                      ) : newVaultSyncSignInState === 'plan-ended' ? (
                        describePapelizNewVaultSyncPlanEndedLine(keptPlaceWords)
                      ) : !isSignedInToSync ? (
                        <>
                          Sign in to Sync to keep it on your other devices.{' '}
                          <button type="button" disabled={isSyncSignInRunning} onClick={signInToSyncFromNewVault} className="font-semibold text-papeliz-blue hover:underline disabled:opacity-60">
                            {isSyncSignInRunning ? 'Waiting for the sign-in…' : 'Sign In'}
                          </button>
                        </>
                      ) : !canPapelizSyncCarryNewVault(chosenNewVaultEncryptionKind) ? (
                        <>
                          {papelizNewEndToEndVaultNotSyncedYetLine}{' '}
                          <PapelizInfoTip
                            infoTipButtonLabel={papelizNewEndToEndVaultNotSyncedYetInfoButtonLabel}
                            infoTipLines={[papelizNewEndToEndVaultNotSyncedYetInfoLine]}
                            infoTipButtonClassName="-my-0.5"
                          />
                        </>
                      ) : isSyncThisVaultOn ? (
                        papelizNewStandardVaultSyncThisVaultLine
                      ) : (
                        `It stays ${keptPlaceWords}. Turn Sync on later in Settings › Sync.`
                      )}
                    </span>
                  </span>
                  <PapelizSyncSwitch
                    syncSwitchLabel="Sync This Vault"
                    isSyncSwitchOn={isSyncThisVaultOn}
                    isSyncSwitchDisabled={!isSignedInToSync || !canPapelizSyncCarryNewVault(chosenNewVaultEncryptionKind) || isNewVaultConfirmHeld}
                    onSyncSwitchToggle={() => setSyncThisVaultSwitchPick(!isSyncThisVaultOn)}
                  />
                </div>
                {newVaultSyncSignInState === 'not-signed-in' && (blockedSyncSignInPageUrl !== null || isSyncSignInRunning) && <PapelizSyncWaitingSignInLinks signInLinksAlignment="from-left-edge" />}
              </section>
            )}
          </div>

          {/* Cancel at the left edge, the action at the right, so the two never sit side by side. */}
          <div ref={newVaultFormFooterRef} className="flex items-center justify-between gap-2 border-t border-papeliz-line p-3">
            <button type="button" onClick={onNewVaultCancel} className={joinPapelizClassNames(newVaultFormFooterButtonClassName, newVaultFormFooterCancelButtonColorClassName)}>
              Cancel
            </button>
            <button
              type="button"
              disabled={isNewVaultCreateBusy}
              onClick={() => void confirmNewVault()}
              className={joinPapelizClassNames(newVaultFormFooterButtonClassName, newVaultFormFooterActionButtonColorClassName)}
            >
              Create Vault
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// Encryption, under Location: Standard or End-to-end as two tiles, Standard first, each with its one
// line. End-to-end asks its passphrase in place, twice, with the strength bars and the warning that
// it can't be recovered.
export function PapelizNewVaultEncryptionPart({
  newVaultEncryptionHeadingId,
  newVaultEncryptionPick,
  newVaultPassphraseNotReadyField = null,
  onNewVaultEncryptionKindChoose,
  onNewVaultPassphraseType,
  onNewVaultPassphraseRepeat,
}: {
  newVaultEncryptionHeadingId: string
  newVaultEncryptionPick: PapelizNewVaultEncryptionPick
  // Create Vault pressed before the passphrase was ready: the field that isn't says why.
  newVaultPassphraseNotReadyField?: 'new-passphrase' | 'repeated-passphrase' | null
  onNewVaultEncryptionKindChoose: (chosenNewVaultEncryptionKind: PapelizVaultEncryptionKind) => void
  onNewVaultPassphraseType: (typedNewVaultPassphrase: string) => void
  onNewVaultPassphraseRepeat: (repeatedNewVaultPassphrase: string) => void
}) {
  const isNewVaultPassphrasePartOpen = newVaultEncryptionPick.chosenNewVaultEncryptionKind === 'end-to-end'
  const newVaultPassphrasePartRef = useRef<HTMLDivElement>(null)
  // Choosing End-to-end puts the focus in the passphrase, once it is no longer inert.
  const wasNewVaultPassphrasePartOpen = useRef(isNewVaultPassphrasePartOpen)
  useEffect(() => {
    if (isNewVaultPassphrasePartOpen && !wasNewVaultPassphrasePartOpen.current) newVaultPassphrasePartRef.current?.querySelector('input')?.focus()
    wasNewVaultPassphrasePartOpen.current = isNewVaultPassphrasePartOpen
  }, [isNewVaultPassphrasePartOpen])
  return (
    <section aria-labelledby={newVaultEncryptionHeadingId}>
      <PapelizNewVaultFormPartHeading newVaultFormPartHeadingId={newVaultEncryptionHeadingId}>Encryption</PapelizNewVaultFormPartHeading>
      <div role="radiogroup" aria-labelledby={newVaultEncryptionHeadingId} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {(['standard', 'end-to-end'] as const).map((newVaultEncryptionKind) => (
          <PapelizNewVaultChoiceTile
            key={newVaultEncryptionKind}
            choiceTileGroupName={`${newVaultEncryptionHeadingId}-kind`}
            choiceTileValue={newVaultEncryptionKind}
            ChoiceTileIcon={papelizNewVaultEncryptionKindIcons[newVaultEncryptionKind]}
            choiceTileTitle={papelizVaultEncryptionKindDisplayNames[newVaultEncryptionKind]}
            choiceTileLine={papelizVaultEncryptionKindLines[newVaultEncryptionKind]}
            isChoiceTileChosen={newVaultEncryptionKind === newVaultEncryptionPick.chosenNewVaultEncryptionKind}
            onChoiceTileChoose={() => onNewVaultEncryptionKindChoose(newVaultEncryptionKind)}
          />
        ))}
      </div>
      {/* End-to-end's passphrase opens under the tiles: it grows from no height and fades in over about
          220 ms, and shuts the same way when Standard is chosen again, while the form below moves with it.
          Shut, it is inert, so nothing in it takes focus. The strength bars fill with a short fade as the
          passphrase is typed. */}
      <div
        ref={newVaultPassphrasePartRef}
        inert={!isNewVaultPassphrasePartOpen}
        data-papeliz-new-vault-passphrase-part-open={isNewVaultPassphrasePartOpen}
        className={joinPapelizClassNames(
          'grid transition-[grid-template-rows,opacity] duration-[220ms] ease-[var(--ease-papeliz-out)]',
          isNewVaultPassphrasePartOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        <div className="-mx-1 min-h-0 overflow-hidden px-1 [&_[aria-hidden=true]>span]:transition-[background-color] [&_[aria-hidden=true]>span]:duration-200">
          <PapelizSyncNewPassphraseFields
            newSyncPassphrase={newVaultEncryptionPick.typedNewVaultPassphrase}
            onNewSyncPassphraseChange={onNewVaultPassphraseType}
            repeatedSyncPassphrase={newVaultEncryptionPick.repeatedNewVaultPassphrase}
            onRepeatedSyncPassphraseChange={onNewVaultPassphraseRepeat}
            newSyncPassphraseFieldLabel={papelizNewEndToEndVaultPassphraseFieldLabel}
            isNewSyncPassphraseFieldFocusedFirst={false}
            newSyncPassphraseNotReadyField={newVaultPassphraseNotReadyField}
          />
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-papeliz-warning px-3 py-2.5 text-[12.5px] leading-[1.45] text-papeliz-warning-ink">
            <TriangleAlert className="mt-0.5 size-[15px] flex-none" aria-hidden="true" />
            <span>{papelizEndToEndVaultPassphraseNotRecoverableLine}</span>
          </p>
        </div>
      </div>
    </section>
  )
}

// What each place means, side by side, behind Compare; the chosen place's column lights up. Every cell
// stays on one line. Too narrow for that (a phone), each place gets its own short list, one under the
// other, the chosen one lit.
function PapelizNewVaultPlaceComparison({
  chosenNewVaultPlace,
  newVaultPlaceOffReasonTexts,
}: {
  chosenNewVaultPlace: PapelizNewVaultPlace
  newVaultPlaceOffReasonTexts: Record<PapelizNewVaultPlace, string | null>
}) {
  return (
    <>
      <div className="flex flex-none flex-col gap-2 sm:hidden">
      {papelizNewVaultPlaceDescriptions.map(({ newVaultPlace, NewVaultPlaceIcon, newVaultPlaceTitle }) => (
        <div
          key={newVaultPlace}
          className={joinPapelizClassNames(
            'rounded-xl border border-papeliz-line text-[12px] leading-snug transition-colors duration-300',
            newVaultPlace === chosenNewVaultPlace ? 'bg-papeliz-blue-soft' : 'bg-papeliz-surface-soft',
            newVaultPlaceOffReasonTexts[newVaultPlace] !== null && 'opacity-55',
          )}
        >
          <h3 className="px-2.5 py-[5px] font-semibold text-papeliz-ink">
            <NewVaultPlaceIcon
              className={joinPapelizClassNames('mr-1.5 inline size-[13px] align-[-2px]', newVaultPlace === chosenNewVaultPlace ? 'text-papeliz-blue' : 'text-papeliz-ink-muted')}
              aria-hidden="true"
            />
            {newVaultPlaceTitle}
          </h3>
          <dl>
            {papelizNewVaultPlaceComparisonRows.map((comparisonRow) => {
              const comparisonCell = comparisonRow.comparisonRowCellByPlace[newVaultPlace]
              return (
                <div key={comparisonRow.comparisonRowLabel} className="flex items-center justify-between gap-3 border-t border-papeliz-line px-2.5 py-[5px]">
                  <dt className="font-medium whitespace-nowrap text-papeliz-ink-subtle">{comparisonRow.comparisonRowLabel}</dt>
                  <dd className={joinPapelizClassNames('flex min-w-0 items-center text-right', newVaultPlace === chosenNewVaultPlace ? 'text-papeliz-ink' : 'text-papeliz-ink-muted')}>
                    {comparisonCell.comparisonCellText}
                    <PapelizInfoTip
                      infoTipButtonLabel={`About “${comparisonCell.comparisonCellText}” in ${newVaultPlaceTitle}`}
                      infoTipTitle={comparisonCell.comparisonCellInfoTipTitle}
                      infoTipLines={comparisonCell.comparisonCellInfoTipLines}
                      infoTipButtonClassName="-my-0.5 ml-1.5"
                    />
                  </dd>
                </div>
              )
            })}
          </dl>
        </div>
      ))}
    </div>
    <div className="relative flex-none overflow-x-auto rounded-xl border border-papeliz-line bg-papeliz-surface-soft max-sm:hidden">
      <table className="w-full border-collapse text-[12px] leading-snug">
        <caption className="sr-only">How the two places compare</caption>
        <thead>
          <tr>
            <td className="w-px" />
            {papelizNewVaultPlaceDescriptions.map(({ newVaultPlace, NewVaultPlaceIcon, newVaultPlaceTitle }) => (
              <th
                key={newVaultPlace}
                scope="col"
                className={joinPapelizClassNames(
                  'px-2.5 py-[5px] text-left font-semibold whitespace-nowrap text-papeliz-ink transition-colors duration-300',
                  newVaultPlace === chosenNewVaultPlace && 'bg-papeliz-blue-soft',
                  newVaultPlaceOffReasonTexts[newVaultPlace] !== null && 'opacity-55',
                )}
              >
                <NewVaultPlaceIcon
                  className={joinPapelizClassNames('mr-1.5 inline size-[13px] align-[-2px]', newVaultPlace === chosenNewVaultPlace ? 'text-papeliz-blue' : 'text-papeliz-ink-muted')}
                  aria-hidden="true"
                />
                {newVaultPlaceTitle}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {papelizNewVaultPlaceComparisonRows.map((comparisonRow) => (
            <tr key={comparisonRow.comparisonRowLabel} className="border-t border-papeliz-line">
              <th scope="row" className="w-px px-2.5 py-[5px] text-left font-medium whitespace-nowrap text-papeliz-ink-subtle">
                {comparisonRow.comparisonRowLabel}
              </th>
              {papelizNewVaultPlaceDescriptions.map(({ newVaultPlace, newVaultPlaceTitle }) => {
                const comparisonCell = comparisonRow.comparisonRowCellByPlace[newVaultPlace]
                return (
                  <td
                    key={newVaultPlace}
                    className={joinPapelizClassNames(
                      'px-2.5 py-[5px] whitespace-nowrap transition-colors duration-300',
                      newVaultPlace === chosenNewVaultPlace ? 'bg-papeliz-blue-soft text-papeliz-ink' : 'text-papeliz-ink-muted',
                      newVaultPlaceOffReasonTexts[newVaultPlace] !== null && 'opacity-55',
                    )}
                  >
                    {comparisonCell.comparisonCellText}
                    <PapelizInfoTip
                      infoTipButtonLabel={`About “${comparisonCell.comparisonCellText}” in ${newVaultPlaceTitle}`}
                      infoTipTitle={comparisonCell.comparisonCellInfoTipTitle}
                      infoTipLines={comparisonCell.comparisonCellInfoTipLines}
                      infoTipButtonClassName="-my-0.5 ml-1.5"
                    />
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  )
}
