import { completionStatus } from '@codemirror/autocomplete'
import { isolateHistory } from '@codemirror/commands'
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import {
  EditorSelection,
  EditorState,
  findClusterBreak,
  Prec,
  StateEffect,
  StateField,
  type Extension,
  type Line,
  type Range,
  type SelectionRange,
} from '@codemirror/state'
import { Decoration, Direction, EditorView, keymap, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { createElement } from 'react'
import { createRoot, type Root as ReactRoot } from 'react-dom/client'
import { getPapelizWikilinkDisplayText, parsePapelizWikilinkInnerText } from '../links/papeliz-wikilink-targets'
import { papelizNoteEditorFrontmatterTag } from '../note-editor/papeliz-note-editor-markdown-syntax'
import {
  isPapelizEditorViewMatchingSessionIdentity,
  readPapelizEditorViewSessionIdentity,
  type PapelizEditorViewSessionIdentity,
} from '../note-editor/papeliz-note-editor-session-identity'
import { buildPapelizCodeBlockFence } from '../note-editor/papeliz-note-insert-blocks'
import { parsePapelizHexColor } from '../ui/papeliz-color-values'
import { describePapelizTextStyleCss, matchPapelizTextStyleOpenTag } from '../note-editor/papeliz-note-text-style'
import { papelizUnderlineCloseTag, papelizUnderlineOpenTag } from '../note-editor/papeliz-note-inline-formatting'
import { requestPapelizFileExplorerSearch } from '../workspace/papeliz-file-explorer-search-request-store'
import { isPapelizKeyBindingPressed } from '../workspace/papeliz-key-bindings-store'
import { PapelizNoteFrontmatterPropertyChips } from './papeliz-note-frontmatter-property-chips'
import { readPapelizNoteFrontmatterProperties, type PapelizNoteFrontmatterProperty } from './papeliz-note-frontmatter-properties'
import { PapelizMdViewMedia } from './papeliz-md-view-media'
import type { PapelizMdViewMediaSource } from './papeliz-md-view-media-sources'
import {
  describePapelizMdViewPictureWidthChange,
  readPapelizMdViewImageSyntax,
  readPapelizMdViewLoneYouTubeLinkSyntax,
  readPapelizMdViewWikilinkEmbedSyntax,
} from './papeliz-md-view-media-syntax'
import { PapelizMdViewResizablePicture } from './papeliz-md-view-resizable-picture'
import { readPapelizMdViewActiveVaultNoteRelativePath } from './papeliz-md-view-vault-media-files'
import { mountPapelizMermaidDiagram, unmountPapelizMermaidDiagram } from './papeliz-md-view-mermaid-diagrams'
import { findPapelizMdViewRenderedBlocks } from './papeliz-md-view-rendered-blocks'
import { convertPapelizClipboardHtmlToMarkdown, writePapelizMarkdownToClipboard, writePapelizMdViewCopyToClipboardEvent } from './papeliz-md-view-clipboard'
import { openPapelizMdViewDiagramEditWindow } from './papeliz-md-view-diagram-edit-window'
import {
  closePapelizMdViewTableCellEditor,
  focusActivePapelizMdViewTableCellEditor,
  isPapelizMdViewTableCellEditorIn,
  openPapelizMdViewTableCellAt,
  openPapelizMdViewTableCellEditor,
  papelizMdViewTableCellEditorHostFacet,
  readActivePapelizMdViewTableCellAddress,
  readPapelizMdViewTableInNote,
  readPapelizMdViewTableOfElement,
  replacePapelizMdViewTableText,
  syncPapelizMdViewTableCellEditorFromNote,
  type PapelizMdViewTableCellAddress,
  type PapelizMdViewTableCellEditorHost,
} from './papeliz-md-view-table-cell-editor'
import { openPapelizMdViewTableCellMenu, type PapelizMdViewTableCellMenuAction } from './papeliz-md-view-table-cell-menu'
import {
  countPapelizMarkdownTableColumns,
  deletePapelizMarkdownTableColumn,
  deletePapelizMarkdownTableRow,
  insertPapelizMarkdownTableColumn,
  insertPapelizMarkdownTableRow,
  papelizMarkdownTableFirstBodyLineIndex,
  papelizMarkdownTableHeaderLineIndex,
  readPapelizMarkdownTableColumnAlignmentAt,
  setPapelizMarkdownTableColumnAlignment,
} from './papeliz-md-view-table-edits'
import {
  collectPapelizMdViewTableWikilinkTargets,
  parsePapelizMdViewInlineMarkdown,
  readPapelizMdViewTableModel,
  type PapelizMdViewInlineContent,
  type PapelizMdViewTableModel,
} from './papeliz-md-view-table-model'

type PapelizMdViewSyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolveInner']>

// MD View: the note shown rendered, and still editable. It is the same Markdown text as MD Code,
// drawn with decorations: marks such as `#`, `**` and `[[ ]]` are hidden and the result styled,
// wherever the cursor is and whatever is selected. Each hidden mark is one unit: the cursor steps
// over it, and Backspace and Delete take the text beside it, never half a mark. The raw Markdown
// shows in MD Code. Tables, diagrams and the properties, which can't be typed into as drawn, show
// their Markdown while the cursor is in them. Nothing is converted, so the file stays exactly the
// Markdown that was typed.

export interface PapelizMdViewWikilinkHandlers {
  isWikilinkTargetResolved: (wikilinkTargetNoteName: string) => boolean
  activateWikilinkTarget: (wikilinkTargetNoteName: string) => void
}

const papelizMdViewHighlightStyle = HighlightStyle.define([
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.link, tags.url], color: 'var(--color-papeliz-blue)' },
  { tag: tags.monospace, fontFamily: 'var(--font-mono)' },
  { tag: [tags.processingInstruction, tags.labelName, tags.contentSeparator], color: 'var(--color-papeliz-ink-subtle)' },
  { tag: papelizNoteEditorFrontmatterTag, color: 'var(--color-papeliz-ink-muted)' },
])

const papelizMdViewTheme = EditorView.theme({
  // The note's text settings, from the "Aa" button.
  '.cm-scroller': {
    fontFamily: 'var(--papeliz-note-font-family)',
    fontSize: 'var(--papeliz-note-font-size)',
    lineHeight: '1.7',
  },
  '.cm-content': { padding: '0 0 160px' },
  '.cm-line': { padding: '0 2px' },
})

// `> [!kind]` or `> [!kind|color]`, then an optional title.
const papelizCalloutFirstLinePattern = /^(\s*>\s?)\[!([A-Za-z][\w-]*)(?:\|([A-Za-z-]+|#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3}))?\][+-]?[ \t]*(.*)$/
const papelizMdViewTagPattern = /(^|[\s(])#([\p{L}\p{N}_\-/]*[\p{L}_][\p{L}\p{N}_\-/]*)/gu
const papelizMdViewSkippedForTagNodeNames = new Set([
  'FencedCode',
  'CodeBlock',
  'InlineCode',
  'PapelizFrontmatter',
  'Link',
  'Image',
  'URL',
  'Autolink',
  'PapelizWikilink',
  'HTMLBlock',
  'HTMLTag',
])

// Where a `#tag` found on a line starts and ends in the note, and its name (trailing slashes dropped).
function locatePapelizMdViewTag(lineFrom: number, tagMatch: RegExpMatchArray): { papelizTagName: string; tagFrom: number; tagTo: number } {
  const papelizTagName = (tagMatch[2] ?? '').replace(/\/+$/, '')
  const tagFrom = lineFrom + (tagMatch.index ?? 0) + (tagMatch[1] ?? '').length
  return { papelizTagName, tagFrom, tagTo: tagFrom + 1 + papelizTagName.length }
}

// A plain click on a tag chip searches the vault for that tag, in the file list's search box.
function readClickedPapelizMdViewTagName(mouseEvent: MouseEvent): string | null {
  if (mouseEvent.button !== 0 || mouseEvent.ctrlKey || mouseEvent.metaKey || mouseEvent.shiftKey || mouseEvent.altKey) return null
  if (!(mouseEvent.target instanceof Element)) return null
  return mouseEvent.target.closest('.cm-papeliz-md-view-tag-searchable')?.getAttribute('data-papeliz-tag-name') ?? null
}

function searchPapelizMdViewTagOnClick(clickEvent: MouseEvent): boolean {
  const papelizTagName = readClickedPapelizMdViewTagName(clickEvent)
  if (papelizTagName === null) return false
  clickEvent.preventDefault()
  requestPapelizFileExplorerSearch(`#${papelizTagName}`)
  return true
}

function createPapelizMdViewWikilinkAnchor(
  wikilinkTargetNoteName: string,
  wikilinkDisplayText: string,
  isWikilinkTargetResolved: boolean,
  wikilinkHandlers: { current: PapelizMdViewWikilinkHandlers },
): HTMLAnchorElement {
  const wikilinkAnchor = document.createElement('a')
  wikilinkAnchor.href = '#'
  wikilinkAnchor.className = isWikilinkTargetResolved ? 'cm-papeliz-md-view-wikilink' : 'cm-papeliz-md-view-wikilink cm-papeliz-md-view-wikilink-unresolved'
  wikilinkAnchor.textContent = wikilinkDisplayText
  wikilinkAnchor.title = isWikilinkTargetResolved ? `Open “${wikilinkTargetNoteName}”` : `Create “${wikilinkTargetNoteName}”`
  wikilinkAnchor.addEventListener('click', (clickEvent) => {
    clickEvent.preventDefault()
    wikilinkHandlers.current.activateWikilinkTarget(wikilinkTargetNoteName)
  })
  return wikilinkAnchor
}

// Ctrl+click (Cmd+click) opens a web link in a new tab; a plain click places the cursor.
function openPapelizMdViewWebLinkOnModifiedClick(clickEvent: MouseEvent): boolean {
  if (!(clickEvent.ctrlKey || clickEvent.metaKey) || !(clickEvent.target instanceof Element)) return false
  const linkHref = clickEvent.target.closest('[data-papeliz-link-href]')?.getAttribute('data-papeliz-link-href')
  if (linkHref === null || linkHref === undefined) return false
  window.open(linkHref, '_blank', 'noopener,noreferrer')
  clickEvent.preventDefault()
  return true
}

class PapelizMdViewWikilinkWidget extends WidgetType {
  constructor(
    readonly wikilinkTargetNoteName: string,
    readonly wikilinkDisplayText: string,
    readonly isWikilinkTargetResolved: boolean,
    readonly wikilinkHandlers: { current: PapelizMdViewWikilinkHandlers },
  ) {
    super()
  }

  override eq(otherWidget: PapelizMdViewWikilinkWidget): boolean {
    return (
      otherWidget.wikilinkTargetNoteName === this.wikilinkTargetNoteName &&
      otherWidget.wikilinkDisplayText === this.wikilinkDisplayText &&
      otherWidget.isWikilinkTargetResolved === this.isWikilinkTargetResolved
    )
  }

  toDOM(): HTMLElement {
    return createPapelizMdViewWikilinkAnchor(this.wikilinkTargetNoteName, this.wikilinkDisplayText, this.isWikilinkTargetResolved, this.wikilinkHandlers)
  }

  override ignoreEvent(): boolean {
    return true
  }
}

class PapelizMdViewTaskCheckboxWidget extends WidgetType {
  constructor(readonly isTaskChecked: boolean) {
    super()
  }

  override eq(otherWidget: PapelizMdViewTaskCheckboxWidget): boolean {
    return otherWidget.isTaskChecked === this.isTaskChecked
  }

  toDOM(editorView: EditorView): HTMLElement {
    const taskCheckbox = document.createElement('input')
    taskCheckbox.type = 'checkbox'
    taskCheckbox.checked = this.isTaskChecked
    taskCheckbox.className = 'cm-papeliz-md-view-task-checkbox'
    taskCheckbox.setAttribute('aria-label', this.isTaskChecked ? 'Mark as Not Done' : 'Mark as Done')
    taskCheckbox.addEventListener('mousedown', (mouseDownEvent) => mouseDownEvent.preventDefault())
    taskCheckbox.addEventListener('click', (clickEvent) => {
      clickEvent.preventDefault()
      if (editorView.state.readOnly) return
      // Ticking a box changes just the one character between the brackets: "[ ]" <-> "[x]".
      const taskMarkerStart = editorView.posAtDOM(taskCheckbox)
      if (!/^\[[ xX]\]$/.test(editorView.state.sliceDoc(taskMarkerStart, taskMarkerStart + 3))) return
      editorView.dispatch({
        changes: { from: taskMarkerStart + 1, to: taskMarkerStart + 2, insert: this.isTaskChecked ? ' ' : 'x' },
        userEvent: 'input.toggle-task',
      })
    })
    return taskCheckbox
  }

  override ignoreEvent(): boolean {
    return true
  }
}

class PapelizMdViewTextWidget extends WidgetType {
  constructor(
    readonly widgetText: string,
    readonly widgetClassName: string,
  ) {
    super()
  }

  override eq(otherWidget: PapelizMdViewTextWidget): boolean {
    return otherWidget.widgetText === this.widgetText && otherWidget.widgetClassName === this.widgetClassName
  }

  toDOM(): HTMLElement {
    const textWidgetElement = document.createElement('span')
    textWidgetElement.className = this.widgetClassName
    textWidgetElement.textContent = this.widgetText
    return textWidgetElement
  }
}

interface PapelizMdViewMediaWidgetContent {
  mdViewMediaSource: PapelizMdViewMediaSource
  mediaAlternativeText: string
  mediaTitle: string | null
  mediaWidthPixels: number | null
  mediaHeightPixels: number | null
  fromVaultNoteRelativePath: string | null
  // The web link a picture sits in (`[![alt](picture.png)](https://…)`), opened by Ctrl+click.
  mediaLinkHref: string | null
}

// What a drawn widget keeps: its React root, what it shows, and the calls it hands its picture,
// kept the same while the widget lives so a new width never reads the vault file again.
interface PapelizMdViewMediaWidgetMount {
  mediaRoot: ReactRoot
  mountedMediaWidgetContent: PapelizMdViewMediaWidgetContent
  requestMediaWidgetMeasure: () => void
  measureNoteColumnWidthPixels: () => number
  commitPictureWidth: (pictureWidthPixels: number, isPictureWidthDragged: boolean) => void
}

const papelizMdViewMediaMountsByWidgetElement = new WeakMap<HTMLElement, PapelizMdViewMediaWidgetMount>()

function isPapelizMdViewMediaShownAsBlock(mdViewMediaSource: PapelizMdViewMediaSource): boolean {
  return mdViewMediaSource.mediaSourceKind === 'youtube-video' || mdViewMediaSource.mediaSourceKind === 'web-video' || mdViewMediaSource.mediaSourceKind === 'vault-video'
}

function isPapelizMdViewMediaResizablePicture(mdViewMediaSource: PapelizMdViewMediaSource): boolean {
  return mdViewMediaSource.mediaSourceKind === 'web-picture' || mdViewMediaSource.mediaSourceKind === 'vault-picture'
}

// The same picture or video, from the same place: only its description or size may differ.
function isSameMediaWidgetSource(mountedMediaWidgetContent: PapelizMdViewMediaWidgetContent, nextMediaWidgetContent: PapelizMdViewMediaWidgetContent): boolean {
  return (
    JSON.stringify(mountedMediaWidgetContent.mdViewMediaSource) === JSON.stringify(nextMediaWidgetContent.mdViewMediaSource) &&
    mountedMediaWidgetContent.fromVaultNoteRelativePath === nextMediaWidgetContent.fromVaultNoteRelativePath &&
    mountedMediaWidgetContent.mediaLinkHref === nextMediaWidgetContent.mediaLinkHref
  )
}

// The width a picture may grow to: its line's, inside the line's padding.
function measurePapelizMdViewNoteColumnWidthPixels(mediaWidgetElement: HTMLElement, editorView: EditorView): number {
  const mediaLineElement = mediaWidgetElement.closest('.cm-line')
  if (!(mediaLineElement instanceof HTMLElement)) return editorView.contentDOM.clientWidth
  const mediaLineStyle = getComputedStyle(mediaLineElement)
  return mediaLineElement.clientWidth - (parseFloat(mediaLineStyle.paddingLeft) || 0) - (parseFloat(mediaLineStyle.paddingRight) || 0)
}

// Writes a resized picture's width into its Markdown, found from where its widget is drawn. A drag
// is one step to undo; key presses close together undo together.
function commitPapelizMdViewPictureWidth(editorView: EditorView, mediaWidgetElement: HTMLElement, pictureWidthPixels: number, isPictureWidthDragged: boolean): void {
  const editorState = editorView.state
  if (editorState.readOnly) return
  const imagePosition = editorView.posAtDOM(mediaWidgetElement)
  for (let syntaxNode: PapelizMdViewSyntaxNode | null = syntaxTree(editorState).resolveInner(imagePosition, 1); syntaxNode !== null; syntaxNode = syntaxNode.parent) {
    if (syntaxNode.name !== 'Image' || syntaxNode.from !== imagePosition) continue
    const pictureWidthChange = describePapelizMdViewPictureWidthChange(syntaxNode, (textFrom, textTo) => editorState.sliceDoc(textFrom, textTo), pictureWidthPixels)
    if (pictureWidthChange === null) return
    editorView.dispatch({
      changes: pictureWidthChange,
      userEvent: 'input.picture-width',
      annotations: isPictureWidthDragged ? isolateHistory.of('full') : undefined,
    })
    return
  }
}

function renderPapelizMdViewMediaWidgetContent(mediaWidgetMount: PapelizMdViewMediaWidgetMount): void {
  const { mediaLinkHref: _mediaLinkHref, ...mediaProps } = mediaWidgetMount.mountedMediaWidgetContent
  if (!isPapelizMdViewMediaResizablePicture(mediaProps.mdViewMediaSource)) {
    mediaWidgetMount.mediaRoot.render(createElement(PapelizMdViewMedia, { ...mediaProps, onMediaSizeChange: mediaWidgetMount.requestMediaWidgetMeasure }))
    return
  }
  mediaWidgetMount.mediaRoot.render(
    createElement(PapelizMdViewResizablePicture, {
      ...mediaProps,
      onMediaSizeChange: mediaWidgetMount.requestMediaWidgetMeasure,
      measureNoteColumnWidthPixels: mediaWidgetMount.measureNoteColumnWidthPixels,
      onPictureWidthCommit: mediaWidgetMount.commitPictureWidth,
    }),
  )
}

// A picture, video or YouTube poster in place of its Markdown, drawn by the same component as the
// locked page (papeliz-md-view-media.tsx). A plain click puts the cursor beside it, and the picture
// stays drawn; a video's controls and the YouTube poster take their own clicks; Ctrl+click on a
// picture inside a web link opens the link. A picture has a handle to resize it
// (papeliz-md-view-resizable-picture.tsx), whose presses never move the cursor.
class PapelizMdViewMediaWidget extends WidgetType {
  constructor(readonly mediaWidgetContent: PapelizMdViewMediaWidgetContent) {
    super()
  }

  override eq(otherWidget: PapelizMdViewMediaWidget): boolean {
    return JSON.stringify(otherWidget.mediaWidgetContent) === JSON.stringify(this.mediaWidgetContent)
  }

  toDOM(editorView: EditorView): HTMLElement {
    const { mediaLinkHref, mdViewMediaSource } = this.mediaWidgetContent
    const mediaWidgetElement = document.createElement('span')
    mediaWidgetElement.className = isPapelizMdViewMediaShownAsBlock(mdViewMediaSource)
      ? 'cm-papeliz-md-view-media cm-papeliz-md-view-media-block'
      : isPapelizMdViewMediaResizablePicture(mdViewMediaSource)
        ? 'cm-papeliz-md-view-media cm-papeliz-md-view-media-resizable'
        : 'cm-papeliz-md-view-media'
    if (mediaLinkHref !== null) {
      mediaWidgetElement.dataset['papelizLinkHref'] = mediaLinkHref
      mediaWidgetElement.title = `${mediaLinkHref} (Ctrl+click to open)`
    }
    // Ctrl+press leaves the cursor where it was: the click that follows opens the link.
    mediaWidgetElement.addEventListener('mousedown', (mouseDownEvent) => {
      if (mediaLinkHref !== null && (mouseDownEvent.ctrlKey || mouseDownEvent.metaKey)) mouseDownEvent.preventDefault()
    })
    mediaWidgetElement.addEventListener('click', (clickEvent) => openPapelizMdViewWebLinkOnModifiedClick(clickEvent))
    const mediaWidgetMount: PapelizMdViewMediaWidgetMount = {
      mediaRoot: createRoot(mediaWidgetElement),
      mountedMediaWidgetContent: this.mediaWidgetContent,
      // A picture that loads is taller than its placeholder: the editor measures it again.
      requestMediaWidgetMeasure: () => editorView.requestMeasure(),
      measureNoteColumnWidthPixels: () => measurePapelizMdViewNoteColumnWidthPixels(mediaWidgetElement, editorView),
      commitPictureWidth: (pictureWidthPixels, isPictureWidthDragged) => commitPapelizMdViewPictureWidth(editorView, mediaWidgetElement, pictureWidthPixels, isPictureWidthDragged),
    }
    papelizMdViewMediaMountsByWidgetElement.set(mediaWidgetElement, mediaWidgetMount)
    renderPapelizMdViewMediaWidgetContent(mediaWidgetMount)
    return mediaWidgetElement
  }

  // A new width or description for the same picture is drawn in place, so the picture isn't read
  // again and its handle keeps the keyboard's focus.
  override updateDOM(mediaWidgetElement: HTMLElement): boolean {
    const mediaWidgetMount = papelizMdViewMediaMountsByWidgetElement.get(mediaWidgetElement)
    if (mediaWidgetMount === undefined || !isSameMediaWidgetSource(mediaWidgetMount.mountedMediaWidgetContent, this.mediaWidgetContent)) return false
    mediaWidgetMount.mountedMediaWidgetContent = this.mediaWidgetContent
    renderPapelizMdViewMediaWidgetContent(mediaWidgetMount)
    return true
  }

  override destroy(mediaWidgetElement: HTMLElement): void {
    // Unmounted after CodeMirror's update, never during a React render. Unmounting lets go of the
    // vault file's URL.
    const finishedMediaWidgetMount = papelizMdViewMediaMountsByWidgetElement.get(mediaWidgetElement)
    papelizMdViewMediaMountsByWidgetElement.delete(mediaWidgetElement)
    queueMicrotask(() => finishedMediaWidgetMount?.mediaRoot.unmount())
  }

  override ignoreEvent(widgetEvent: Event): boolean {
    // The resize handle's presses are its own; a key it doesn't use (Ctrl+Z) still reaches the note.
    if (widgetEvent.target instanceof Element && widgetEvent.target.closest('.papeliz-md-view-picture-resize-handle') !== null) return !(widgetEvent instanceof KeyboardEvent)
    if (widgetEvent.target instanceof Element && widgetEvent.target.closest('video, iframe, button, a') !== null) return true
    return this.mediaWidgetContent.mediaLinkHref !== null && widgetEvent instanceof MouseEvent && (widgetEvent.ctrlKey || widgetEvent.metaKey)
  }
}

interface PapelizMdViewDecorationSets {
  mdViewDecorations: DecorationSet
  // Every hidden mark and every widget drawn in place of Markdown, as atomic ranges, so the cursor
  // passes over each one whole instead of stopping inside it.
  atomicMarkdownDecorations: DecorationSet
  // The hidden marks inside a line (`**`, `` ` ``, a link's `](address)`, a colored text's tags), which
  // Backspace and Delete step over to reach the text beside them.
  inlineHiddenMarkDecorations: DecorationSet
}

// The note's frontmatter as property chips, as on the locked MD View page. A click on them puts the
// cursor in the frontmatter, which then shows as its raw text to be edited.
class PapelizMdViewFrontmatterPropertiesWidget extends WidgetType {
  private frontmatterPropertiesRoot: ReactRoot | null = null

  constructor(
    private readonly frontmatterText: string,
    private readonly noteFrontmatterProperties: readonly PapelizNoteFrontmatterProperty[],
  ) {
    super()
  }

  override eq(otherWidget: PapelizMdViewFrontmatterPropertiesWidget): boolean {
    return otherWidget.frontmatterText === this.frontmatterText
  }

  toDOM(): HTMLElement {
    const frontmatterPropertiesElement = document.createElement('div')
    frontmatterPropertiesElement.className = 'cm-papeliz-md-view-frontmatter-properties'
    frontmatterPropertiesElement.title = 'Click to edit the properties'
    this.frontmatterPropertiesRoot = createRoot(frontmatterPropertiesElement)
    this.frontmatterPropertiesRoot.render(createElement(PapelizNoteFrontmatterPropertyChips, { noteFrontmatterProperties: this.noteFrontmatterProperties }))
    return frontmatterPropertiesElement
  }

  override destroy(): void {
    // Unmounted after CodeMirror's update, never during a React render.
    const finishedFrontmatterPropertiesRoot = this.frontmatterPropertiesRoot
    this.frontmatterPropertiesRoot = null
    queueMicrotask(() => finishedFrontmatterPropertiesRoot?.unmount())
  }

  // Clicks reach the editor, which puts the cursor in the frontmatter.
  override ignoreEvent(): boolean {
    return false
  }
}

function appendPapelizMdViewInlineContents(
  parentElement: HTMLElement,
  inlineContents: readonly PapelizMdViewInlineContent[],
  resolvedWikilinkTargetNoteNames: ReadonlySet<string>,
  wikilinkHandlers: { current: PapelizMdViewWikilinkHandlers },
): void {
  for (const inlineContent of inlineContents) {
    switch (inlineContent.inlineContentKind) {
      case 'text': {
        parentElement.append(inlineContent.inlineText)
        break
      }
      case 'inline-code': {
        const inlineCodeElement = document.createElement('code')
        inlineCodeElement.className = 'cm-papeliz-md-view-inline-code'
        inlineCodeElement.textContent = inlineContent.inlineText
        parentElement.append(inlineCodeElement)
        break
      }
      case 'strong':
      case 'emphasis':
      case 'strikethrough': {
        const emphasisElement = document.createElement(inlineContent.inlineContentKind === 'strong' ? 'strong' : inlineContent.inlineContentKind === 'emphasis' ? 'em' : 's')
        appendPapelizMdViewInlineContents(emphasisElement, inlineContent.inlineChildren, resolvedWikilinkTargetNoteNames, wikilinkHandlers)
        parentElement.append(emphasisElement)
        break
      }
      case 'link': {
        // Drawn like links in the rest of MD View: Ctrl+click opens a web link.
        const linkElement = document.createElement('span')
        linkElement.className = 'cm-papeliz-md-view-link'
        if (/^(https?:|mailto:)/i.test(inlineContent.linkHref)) {
          linkElement.dataset['papelizLinkHref'] = inlineContent.linkHref
          linkElement.title = `${inlineContent.linkHref} (Ctrl+click to open)`
        }
        appendPapelizMdViewInlineContents(linkElement, inlineContent.inlineChildren, resolvedWikilinkTargetNoteNames, wikilinkHandlers)
        parentElement.append(linkElement)
        break
      }
      case 'wikilink': {
        parentElement.append(
          createPapelizMdViewWikilinkAnchor(
            inlineContent.wikilinkTargetNoteName,
            inlineContent.wikilinkDisplayText,
            resolvedWikilinkTargetNoteNames.has(inlineContent.wikilinkTargetNoteName),
            wikilinkHandlers,
          ),
        )
        break
      }
    }
  }
}

// Draws one table cell's inline Markdown in place, its wikilinks marked found or not.
function renderPapelizMdViewTableCellContents(
  tableCellElement: HTMLElement,
  tableCellContents: readonly PapelizMdViewInlineContent[],
  resolvedWikilinkTargetNoteNames: ReadonlySet<string>,
  wikilinkHandlers: { current: PapelizMdViewWikilinkHandlers },
): void {
  tableCellElement.replaceChildren()
  appendPapelizMdViewInlineContents(tableCellElement, tableCellContents, resolvedWikilinkTargetNoteNames, wikilinkHandlers)
}

function readTableCellAddressOfElement(pressedElement: Element): PapelizMdViewTableCellAddress | null {
  const pressedCellElement = pressedElement.closest<HTMLElement>('th, td')
  const pressedRowElement = pressedCellElement?.closest<HTMLElement>('tr')
  if (pressedCellElement === null || pressedRowElement === null || pressedRowElement === undefined) return null
  return { tableLineIndex: Number(pressedRowElement.dataset['papelizTableLineIndex'] ?? 0), tableColumnIndex: Number(pressedCellElement.dataset['papelizTableColumnIndex'] ?? 0) }
}

// A GitHub-flavored table drawn as a real table, and typed into cell by cell: a click opens the
// clicked cell (papeliz-md-view-table-cell-editor.ts) and a right-click its menu. The Markdown never
// shows. A wikilink in a cell opens its note, and Ctrl+click opens a web link.
class PapelizMdViewTableWidget extends WidgetType {
  constructor(
    readonly tableMarkdownText: string,
    readonly tableModel: PapelizMdViewTableModel,
    readonly resolvedWikilinkTargetNoteNames: ReadonlySet<string>,
    readonly wikilinkHandlers: { current: PapelizMdViewWikilinkHandlers },
    readonly tableCellEditorHost: PapelizMdViewTableCellEditorHost,
  ) {
    super()
  }

  override eq(otherWidget: PapelizMdViewTableWidget): boolean {
    return (
      otherWidget.tableMarkdownText === this.tableMarkdownText &&
      otherWidget.resolvedWikilinkTargetNoteNames.size === this.resolvedWikilinkTargetNoteNames.size &&
      [...otherWidget.resolvedWikilinkTargetNoteNames].every((wikilinkTargetNoteName) => this.resolvedWikilinkTargetNoteNames.has(wikilinkTargetNoteName))
    )
  }

  private readTableRows(): PapelizMdViewInlineContent[][][] {
    return [this.tableModel.tableHeaderCells, ...this.tableModel.tableBodyRows]
  }

  // While a cell is being typed in, the table keeps its element and the open cell; the other cells
  // are drawn again from the note, in case Undo or the Assistant changed them.
  override updateDOM(tableBlockElement: HTMLElement): boolean {
    const activeTableCellAddress = readActivePapelizMdViewTableCellAddress(tableBlockElement)
    if (activeTableCellAddress === null) return false
    const tableRows = this.readTableRows()
    const tableRowElements = [...tableBlockElement.querySelectorAll<HTMLElement>('tr')]
    const isSameShape =
      tableRowElements.length === tableRows.length && tableRowElements.every((tableRowElement, tableRowIndex) => tableRowElement.children.length === (tableRows[tableRowIndex]?.length ?? -1))
    if (!isSameShape) {
      closePapelizMdViewTableCellEditor()
      return false
    }
    tableRowElements.forEach((tableRowElement, tableRowIndex) => {
      const tableRowCells = tableRows[tableRowIndex] ?? []
      ;[...tableRowElement.children].forEach((tableCellElement, tableColumnIndex) => {
        if (!(tableCellElement instanceof HTMLElement)) return
        const tableColumnAlignment = this.tableModel.tableColumnAlignments[tableColumnIndex]
        if (tableColumnAlignment === null || tableColumnAlignment === undefined) delete tableCellElement.dataset['papelizTableColumnAlignment']
        else tableCellElement.dataset['papelizTableColumnAlignment'] = tableColumnAlignment
        const tableLineIndex = Number(tableRowElement.dataset['papelizTableLineIndex'] ?? 0)
        if (tableLineIndex === activeTableCellAddress.tableLineIndex && tableColumnIndex === activeTableCellAddress.tableColumnIndex) return
        renderPapelizMdViewTableCellContents(tableCellElement, tableRowCells[tableColumnIndex] ?? [], this.resolvedWikilinkTargetNoteNames, this.wikilinkHandlers)
      })
    })
    syncPapelizMdViewTableCellEditorFromNote()
    return true
  }

  override destroy(tableBlockElement: HTMLElement): void {
    if (isPapelizMdViewTableCellEditorIn(tableBlockElement)) closePapelizMdViewTableCellEditor()
  }

  toDOM(editorView: EditorView): HTMLElement {
    const tableBlockElement = document.createElement('div')
    tableBlockElement.className = 'cm-papeliz-md-view-table-block'
    const tableElement = document.createElement('table')
    tableElement.className = 'cm-papeliz-md-view-table'
    const appendTableRow = (rowGroupElement: HTMLElement, tableRowCells: PapelizMdViewInlineContent[][], tableCellTagName: 'th' | 'td', tableLineIndex: number) => {
      const tableRowElement = document.createElement('tr')
      tableRowElement.dataset['papelizTableLineIndex'] = String(tableLineIndex)
      tableRowCells.forEach((tableCellContents, tableColumnIndex) => {
        const tableCellElement = document.createElement(tableCellTagName)
        tableCellElement.dataset['papelizTableColumnIndex'] = String(tableColumnIndex)
        const tableColumnAlignment = this.tableModel.tableColumnAlignments[tableColumnIndex]
        if (tableColumnAlignment !== null && tableColumnAlignment !== undefined) tableCellElement.dataset['papelizTableColumnAlignment'] = tableColumnAlignment
        renderPapelizMdViewTableCellContents(tableCellElement, tableCellContents, this.resolvedWikilinkTargetNoteNames, this.wikilinkHandlers)
        tableRowElement.append(tableCellElement)
      })
      rowGroupElement.append(tableRowElement)
    }
    const tableHeadElement = document.createElement('thead')
    appendTableRow(tableHeadElement, this.tableModel.tableHeaderCells, 'th', 0)
    tableElement.append(tableHeadElement)
    if (this.tableModel.tableBodyRows.length > 0) {
      const tableBodyElement = document.createElement('tbody')
      // Line 1 of the table is its `| --- |` row, so body rows start at line 2.
      this.tableModel.tableBodyRows.forEach((tableBodyRowCells, tableBodyRowIndex) => appendTableRow(tableBodyElement, tableBodyRowCells, 'td', tableBodyRowIndex + 2))
      tableElement.append(tableBodyElement)
    }
    tableBlockElement.append(tableElement)

    tableBlockElement.addEventListener('mousedown', (mouseDownEvent) => {
      if (mouseDownEvent.button !== 0 || !(mouseDownEvent.target instanceof Element)) return
      const pressedElement = mouseDownEvent.target
      // Links act on the click that follows.
      if (pressedElement.closest('.cm-papeliz-md-view-wikilink') !== null) {
        mouseDownEvent.preventDefault()
        return
      }
      if ((mouseDownEvent.ctrlKey || mouseDownEvent.metaKey) && pressedElement.closest('[data-papeliz-link-href]') !== null) {
        mouseDownEvent.preventDefault()
        return
      }
      // The scroll bar under a wide table scrolls it.
      if (pressedElement === tableBlockElement && mouseDownEvent.offsetY >= tableBlockElement.clientHeight) return
      // A press inside the open cell is the cell editor's own.
      if (pressedElement.closest('.cm-papeliz-md-view-table-cell-editor') !== null) return
      mouseDownEvent.preventDefault()
      const pressedCellAddress = readTableCellAddressOfElement(pressedElement)
      if (pressedCellAddress === null) return
      openPapelizMdViewTableCellEditor({
        noteEditorView: editorView,
        tableBlockElement,
        tableCellAddress: pressedCellAddress,
        tableCellEditorHost: this.tableCellEditorHost,
        cursorPlacement: { pointerClientX: mouseDownEvent.clientX, pointerClientY: mouseDownEvent.clientY },
      })
    })
    tableBlockElement.addEventListener('click', (clickEvent) => openPapelizMdViewWebLinkOnModifiedClick(clickEvent))
    // Right-click on a cell: the table's menu. Shift+right-click keeps the browser's.
    tableBlockElement.addEventListener('contextmenu', (contextMenuEvent) => {
      if (contextMenuEvent.shiftKey || !(contextMenuEvent.target instanceof Element)) return
      if (contextMenuEvent.target.closest('.cm-papeliz-md-view-table-cell-editor') !== null) return
      const pressedCellAddress = readTableCellAddressOfElement(contextMenuEvent.target)
      if (pressedCellAddress === null) return
      contextMenuEvent.preventDefault()
      this.tableCellEditorHost.openTableCellMenu(editorView, tableBlockElement, pressedCellAddress, contextMenuEvent.clientX, contextMenuEvent.clientY)
    })
    return tableBlockElement
  }

  // The table handles its own clicks and keys (above, and in its open cell).
  override ignoreEvent(): boolean {
    return true
  }
}

// What a table cell's right-click menu does to the table, and the cell that is open after it.
function runPapelizMdViewTableCellMenuAction(
  noteEditorView: EditorView,
  tableBlockElement: HTMLElement,
  tableCellAddress: PapelizMdViewTableCellAddress,
  tableCellMenuAction: PapelizMdViewTableCellMenuAction,
  tableCellEditorHost: PapelizMdViewTableCellEditorHost,
  expectedSessionIdentity: PapelizEditorViewSessionIdentity | null,
): void {
  if (!isPapelizEditorViewMatchingSessionIdentity(noteEditorView, expectedSessionIdentity)) return
  const tableInNote = readPapelizMdViewTableOfElement(noteEditorView, tableBlockElement)
  if (tableInNote === null) return
  const { tableMarkdownText } = tableInNote
  const { tableLineIndex, tableColumnIndex } = tableCellAddress
  const tableColumnCount = countPapelizMarkdownTableColumns(tableMarkdownText)
  const reopenCell = (reopenedCellAddress: PapelizMdViewTableCellAddress) =>
    openPapelizMdViewTableCellAt(noteEditorView, tableInNote.tableFrom, reopenedCellAddress, tableCellEditorHost, 'end')

  if (tableCellMenuAction === 'copy-table') {
    void writePapelizMarkdownToClipboard(tableMarkdownText)
    reopenCell(tableCellAddress)
    return
  }
  if (noteEditorView.state.readOnly) return
  closePapelizMdViewTableCellEditor()
  if (tableCellMenuAction === 'delete-table') {
    const noteDocument = noteEditorView.state.doc
    const deletedTo = tableInNote.tableLastLineNumber < noteDocument.lines ? noteDocument.line(tableInNote.tableLastLineNumber + 1).from : tableInNote.tableTo
    noteEditorView.dispatch({ changes: { from: tableInNote.tableFrom, to: deletedTo }, selection: { anchor: tableInNote.tableFrom }, scrollIntoView: true, userEvent: 'delete.table' })
    noteEditorView.focus()
    return
  }
  const firstBodyLineIndex = papelizMarkdownTableFirstBodyLineIndex
  let changedTableMarkdownText: string | null = null
  let nextCellAddress: PapelizMdViewTableCellAddress = tableCellAddress
  switch (tableCellMenuAction) {
    case 'insert-row-above':
      changedTableMarkdownText = insertPapelizMarkdownTableRow(tableMarkdownText, tableLineIndex)
      break
    case 'insert-row-below': {
      const insertedLineIndex = tableLineIndex < firstBodyLineIndex ? firstBodyLineIndex : tableLineIndex + 1
      changedTableMarkdownText = insertPapelizMarkdownTableRow(tableMarkdownText, insertedLineIndex)
      nextCellAddress = { tableLineIndex: insertedLineIndex, tableColumnIndex }
      break
    }
    case 'insert-column-left':
      changedTableMarkdownText = insertPapelizMarkdownTableColumn(tableMarkdownText, tableColumnIndex)
      break
    case 'insert-column-right':
      changedTableMarkdownText = insertPapelizMarkdownTableColumn(tableMarkdownText, tableColumnIndex + 1)
      nextCellAddress = { tableLineIndex, tableColumnIndex: tableColumnIndex + 1 }
      break
    case 'align-column-left':
    case 'align-column-center':
    case 'align-column-right':
      changedTableMarkdownText = setPapelizMarkdownTableColumnAlignment(
        tableMarkdownText,
        tableColumnIndex,
        tableCellMenuAction === 'align-column-center' ? 'center' : tableCellMenuAction === 'align-column-right' ? 'right' : null,
      )
      break
    case 'delete-row': {
      changedTableMarkdownText = deletePapelizMarkdownTableRow(tableMarkdownText, tableLineIndex)
      const remainingLineCount = (changedTableMarkdownText ?? tableMarkdownText).split('\n').length
      nextCellAddress = { tableLineIndex: remainingLineCount > firstBodyLineIndex ? Math.min(tableLineIndex, remainingLineCount - 1) : 0, tableColumnIndex }
      break
    }
    case 'delete-column':
      changedTableMarkdownText = deletePapelizMarkdownTableColumn(tableMarkdownText, tableColumnIndex)
      nextCellAddress = { tableLineIndex, tableColumnIndex: Math.min(tableColumnIndex, tableColumnCount - 2) }
      break
  }
  if (changedTableMarkdownText !== null) replacePapelizMdViewTableText(noteEditorView, tableInNote, changedTableMarkdownText, 'input.table')
  reopenCell(nextCellAddress)
}

function openPapelizMdViewTableCellMenuFor(
  noteEditorView: EditorView,
  tableBlockElement: HTMLElement,
  tableCellAddress: PapelizMdViewTableCellAddress,
  menuAnchorLeft: number,
  menuAnchorTop: number,
  tableCellEditorHost: PapelizMdViewTableCellEditorHost,
): void {
  const tableInNote = readPapelizMdViewTableOfElement(noteEditorView, tableBlockElement)
  if (tableInNote === null || noteEditorView.state.readOnly) return
  const originatingSessionIdentity = readPapelizEditorViewSessionIdentity(noteEditorView)
  openPapelizMdViewTableCellMenu({
    menuAnchorLeft,
    menuAnchorTop,
    isHeaderRowCell: tableCellAddress.tableLineIndex === papelizMarkdownTableHeaderLineIndex,
    canDeleteColumn: countPapelizMarkdownTableColumns(tableInNote.tableMarkdownText) > 1,
    currentColumnAlignment: readPapelizMarkdownTableColumnAlignmentAt(tableInNote.tableMarkdownText, tableCellAddress.tableColumnIndex),
    onTableCellMenuAction: (tableCellMenuAction) =>
      runPapelizMdViewTableCellMenuAction(noteEditorView, tableBlockElement, tableCellAddress, tableCellMenuAction, tableCellEditorHost, originatingSessionIdentity),
    onTableCellMenuClose: (isActionChosen) => {
      if (!isActionChosen && !focusActivePapelizMdViewTableCellEditor()) noteEditorView.focus()
    },
  })
}

const papelizOpeningCodeFenceLinePattern = /^([ \t]*)([`~]{3,})(.*)$/
const papelizClosingCodeFenceLinePattern = /^([ \t]*)([`~]{3,})([ \t]*)$/

// Computes the document changes needed to replace a fenced Mermaid diagram's body, widening the
// enclosing fence lines whenever the updated diagram contains a fence run of equal or greater length.
export function buildPapelizMdViewMermaidDiagramReplacementChanges(
  editorState: EditorState,
  diagramFrom: number,
  mermaidDiagramSource: string,
): Array<{ from: number; to?: number; insert: string }> | null {
  if (editorState.readOnly) return null
  const diagramFirstLine = editorState.doc.lineAt(Math.min(diagramFrom, editorState.doc.length))
  for (let topLevelNode = syntaxTree(editorState).topNode.firstChild; topLevelNode !== null; topLevelNode = topLevelNode.nextSibling) {
    if (topLevelNode.from > diagramFirstLine.to) return null
    if (topLevelNode.name !== 'FencedCode' || editorState.doc.lineAt(topLevelNode.from).number !== diagramFirstLine.number) continue
    const diagramText = mermaidDiagramSource.replace(/\s+$/, '')
    const codeTextNode = topLevelNode.getChild('CodeText')
    const openingFenceMatch = papelizOpeningCodeFenceLinePattern.exec(diagramFirstLine.text)
    const fenceCharacter: '`' | '~' = openingFenceMatch?.[2]?.[0] === '~' ? '~' : '`'
    const openingFenceIndent = openingFenceMatch?.[1] ?? ''
    const openingFenceMarks = openingFenceMatch?.[2] ?? ''
    const requiredFenceMarks = buildPapelizCodeBlockFence(diagramText, fenceCharacter)
    const needsWiderFence = openingFenceMarks.length > 0 && requiredFenceMarks.length > openingFenceMarks.length

    const diagramLastLine = editorState.doc.lineAt(topLevelNode.to)
    const closingFenceMatch =
      diagramLastLine.number > diagramFirstLine.number ? papelizClosingCodeFenceLinePattern.exec(diagramLastLine.text) : null
    const hasMatchingClosingFence =
      closingFenceMatch !== null &&
      closingFenceMatch[2]?.[0] === fenceCharacter &&
      (closingFenceMatch[2]?.length ?? 0) >= openingFenceMarks.length

    const diagramChanges: Array<{ from: number; to?: number; insert: string }> = []
    if (needsWiderFence) {
      const openingFenceFrom = diagramFirstLine.from + openingFenceIndent.length
      diagramChanges.push({
        from: openingFenceFrom,
        to: openingFenceFrom + openingFenceMarks.length,
        insert: requiredFenceMarks,
      })
    }

    const closingFenceAppendText = needsWiderFence && !hasMatchingClosingFence ? `${editorState.lineBreak}${requiredFenceMarks}` : ''
    if (codeTextNode === null) {
      diagramChanges.push({
        from: diagramFirstLine.to,
        insert: `${editorState.lineBreak}${diagramText}${closingFenceAppendText}`,
      })
    } else {
      diagramChanges.push({
        from: codeTextNode.from,
        to: codeTextNode.to,
        insert: `${diagramText}${closingFenceAppendText}`,
      })
    }

    if (needsWiderFence && hasMatchingClosingFence && closingFenceMatch !== null) {
      const closingFenceIndent = closingFenceMatch[1] ?? ''
      const closingFenceMarks = closingFenceMatch[2] ?? ''
      const closingFenceFrom = diagramLastLine.from + closingFenceIndent.length
      diagramChanges.push({
        from: closingFenceFrom,
        to: closingFenceFrom + closingFenceMarks.length,
        insert: requiredFenceMarks,
      })
    }
    return diagramChanges
  }
  return null
}

// Puts a diagram's new Mermaid text into its ```mermaid block, as one step for Undo.
export function replacePapelizMdViewMermaidDiagramSource(
  editorView: EditorView,
  diagramFrom: number,
  mermaidDiagramSource: string,
  expectedSessionIdentity: PapelizEditorViewSessionIdentity | null = null,
): void {
  const editorState = editorView.state
  if (editorState.readOnly || !isPapelizEditorViewMatchingSessionIdentity(editorView, expectedSessionIdentity)) return
  const diagramChanges = buildPapelizMdViewMermaidDiagramReplacementChanges(editorState, diagramFrom, mermaidDiagramSource)
  if (diagramChanges === null) return
  editorView.dispatch({ changes: diagramChanges, userEvent: 'input.diagram', annotations: isolateHistory.of('full') })
}

// A ```mermaid block drawn as its diagram. A click, or Enter while it has focus, opens its Edit window
// (papeliz-md-view-diagram-edit-window.tsx); the note shows the drawing throughout.
class PapelizMdViewMermaidDiagramWidget extends WidgetType {
  constructor(readonly mermaidDiagramSource: string) {
    super()
  }

  override eq(otherWidget: PapelizMdViewMermaidDiagramWidget): boolean {
    return otherWidget.mermaidDiagramSource === this.mermaidDiagramSource
  }

  toDOM(editorView: EditorView): HTMLElement {
    const mermaidDiagramElement = document.createElement('div')
    mermaidDiagramElement.className = 'cm-papeliz-md-view-mermaid-block papeliz-mermaid-diagram'
    mermaidDiagramElement.title = 'Click to edit the diagram'
    mermaidDiagramElement.tabIndex = 0
    mermaidDiagramElement.setAttribute('role', 'button')
    mermaidDiagramElement.setAttribute('aria-label', 'Edit Diagram')
    const openDiagramEditWindow = () => {
      if (editorView.state.readOnly) return
      const diagramFrom = editorView.posAtDOM(mermaidDiagramElement)
      const originatingSessionIdentity = readPapelizEditorViewSessionIdentity(editorView)
      openPapelizMdViewDiagramEditWindow({
        initialMermaidDiagramSource: this.mermaidDiagramSource,
        onDiagramEditDone: (changedMermaidDiagramSource) =>
          replacePapelizMdViewMermaidDiagramSource(editorView, diagramFrom, changedMermaidDiagramSource, originatingSessionIdentity),
        focusAfterClose: () => editorView.focus(),
      })
    }
    mermaidDiagramElement.addEventListener('mousedown', (mouseDownEvent) => {
      if (mouseDownEvent.button !== 0) return
      mouseDownEvent.preventDefault()
      openDiagramEditWindow()
    })
    mermaidDiagramElement.addEventListener('keydown', (keyboardEvent) => {
      if (keyboardEvent.key !== 'Enter' && keyboardEvent.key !== ' ') return
      keyboardEvent.preventDefault()
      openDiagramEditWindow()
    })
    // A drawn diagram is taller than its placeholder: the editor measures it again.
    mountPapelizMermaidDiagram(mermaidDiagramElement, this.mermaidDiagramSource, () => editorView.requestMeasure())
    return mermaidDiagramElement
  }

  override destroy(mermaidDiagramElement: HTMLElement): void {
    unmountPapelizMermaidDiagram(mermaidDiagramElement)
  }

  override ignoreEvent(): boolean {
    return true
  }
}

// Whether the editor has focus, kept in the state so the frontmatter's chips (a block decoration,
// which only a state field may provide, like the tables and diagrams) can show the raw text while the
// cursor is in them.
const setPapelizMdViewEditorFocused = StateEffect.define<boolean>()

interface PapelizMdViewBlockWidgetsState {
  isMdViewEditorFocused: boolean
  blockWidgetDecorations: DecorationSet
}

function buildFrontmatterPropertiesDecoration(
  editorState: EditorState,
  isCursorInBlock: (blockLineFrom: number, blockLineTo: number) => boolean,
): Range<Decoration> | null {
  let frontmatterRange: { frontmatterFrom: number; frontmatterTo: number } | null = null
  syntaxTree(editorState).iterate({
    from: 0,
    to: 1,
    enter: (syntaxNode) => {
      if (syntaxNode.name !== 'PapelizFrontmatter') return
      frontmatterRange = { frontmatterFrom: syntaxNode.from, frontmatterTo: syntaxNode.to }
      return false
    },
  })
  if (frontmatterRange === null) return null
  const { frontmatterFrom, frontmatterTo } = frontmatterRange
  const noteDocument = editorState.doc
  const firstFrontmatterLine = noteDocument.lineAt(frontmatterFrom)
  const lastFrontmatterLine = noteDocument.lineAt(frontmatterTo)
  if (isCursorInBlock(firstFrontmatterLine.from, lastFrontmatterLine.to) || lastFrontmatterLine.number <= firstFrontmatterLine.number + 1) return null
  const frontmatterText = noteDocument.sliceString(noteDocument.line(firstFrontmatterLine.number + 1).from, noteDocument.line(lastFrontmatterLine.number - 1).to)
  const noteFrontmatterProperties = readPapelizNoteFrontmatterProperties(frontmatterText)
  if (noteFrontmatterProperties.length === 0) return null
  return Decoration.replace({ widget: new PapelizMdViewFrontmatterPropertiesWidget(frontmatterText, noteFrontmatterProperties), block: true }).range(
    firstFrontmatterLine.from,
    lastFrontmatterLine.to,
  )
}

function buildPapelizMdViewBlockWidgetDecorations(
  editorState: EditorState,
  isMdViewEditorFocused: boolean,
  wikilinkHandlers: { current: PapelizMdViewWikilinkHandlers },
  tableCellEditorHost: PapelizMdViewTableCellEditorHost,
): DecorationSet {
  const noteDocument = editorState.doc
  const blockWidgetRanges: Range<Decoration>[] = []
  // The cursor in the properties shows their raw text, to be edited. Tables and diagrams always stay
  // drawn: a table is typed into cell by cell, a diagram has its Edit window.
  const isCursorInBlock = (blockLineFrom: number, blockLineTo: number) =>
    isMdViewEditorFocused && editorState.selection.ranges.some((selectionRange) => selectionRange.from <= blockLineTo && selectionRange.to >= blockLineFrom)

  const frontmatterPropertiesDecoration = buildFrontmatterPropertiesDecoration(editorState, isCursorInBlock)
  if (frontmatterPropertiesDecoration !== null) blockWidgetRanges.push(frontmatterPropertiesDecoration)

  for (const renderedBlock of findPapelizMdViewRenderedBlocks(syntaxTree(editorState), (textFrom, textTo) => editorState.sliceDoc(textFrom, textTo))) {
    const blockLineFrom = noteDocument.lineAt(renderedBlock.renderedBlockFrom).from
    const blockLineTo = noteDocument.lineAt(renderedBlock.renderedBlockTo).to
    if (renderedBlock.renderedBlockKind === 'mermaid-diagram') {
      blockWidgetRanges.push(
        Decoration.replace({ widget: new PapelizMdViewMermaidDiagramWidget(renderedBlock.mermaidDiagramSource), block: true }).range(blockLineFrom, blockLineTo),
      )
      continue
    }
    const tableMarkdownText = noteDocument.sliceString(blockLineFrom, blockLineTo)
    const tableModel = readPapelizMdViewTableModel(tableMarkdownText)
    if (tableModel === null) continue
    const resolvedWikilinkTargetNoteNames = new Set(
      collectPapelizMdViewTableWikilinkTargets(tableModel).filter((wikilinkTargetNoteName) =>
        wikilinkHandlers.current.isWikilinkTargetResolved(wikilinkTargetNoteName),
      ),
    )
    blockWidgetRanges.push(
      Decoration.replace({
        widget: new PapelizMdViewTableWidget(tableMarkdownText, tableModel, resolvedWikilinkTargetNoteNames, wikilinkHandlers, tableCellEditorHost),
        block: true,
      }).range(blockLineFrom, blockLineTo),
    )
  }
  return Decoration.set(blockWidgetRanges, true)
}

// The drawn tables and diagrams, which the cursor passes over whole (the properties it may enter).
function readDrawnTableAndDiagramBlocks(blockWidgetDecorations: DecorationSet): DecorationSet {
  return blockWidgetDecorations.update({ filter: (_blockFrom, _blockTo, blockDecoration) => !(blockDecoration.spec.widget instanceof PapelizMdViewFrontmatterPropertiesWidget) })
}

// Up and Down step into a drawn block instead of over it: into a table's first or last row, opening
// its first cell, or into the properties, which then show their text. A diagram is stepped over.
function moveCursorIntoRenderedBlock(
  editorView: EditorView,
  blockWidgetsField: StateField<PapelizMdViewBlockWidgetsState>,
  isMovingDown: boolean,
  tableCellEditorHost: PapelizMdViewTableCellEditorHost,
): boolean {
  const editorState = editorView.state
  const mainSelection = editorState.selection.main
  if (editorState.selection.ranges.length > 1 || !mainSelection.empty) return false
  const cursorLine = editorState.doc.lineAt(mainSelection.head)
  const defaultCursorTarget = editorView.moveVertically(mainSelection, isMovingDown).head
  if (isMovingDown ? defaultCursorTarget <= cursorLine.to : defaultCursorTarget >= cursorLine.from) return false
  const passedBlocks: Array<{ blockFrom: number; blockTo: number; blockWidget: unknown }> = []
  editorState.field(blockWidgetsField).blockWidgetDecorations.between(
    isMovingDown ? cursorLine.to + 1 : defaultCursorTarget,
    isMovingDown ? defaultCursorTarget : cursorLine.from - 1,
    (blockFrom, blockTo, blockDecoration) => {
      if (isMovingDown ? blockFrom > cursorLine.to : blockTo < cursorLine.from) passedBlocks.push({ blockFrom, blockTo, blockWidget: blockDecoration.spec.widget })
    },
  )
  // The nearest block: the first one below, or the last one above.
  const enteredBlock = isMovingDown ? passedBlocks[0] : passedBlocks[passedBlocks.length - 1]
  if (enteredBlock === undefined) return false
  const { blockFrom, blockTo, blockWidget } = enteredBlock
  if (blockWidget instanceof PapelizMdViewMermaidDiagramWidget) return false
  if (blockWidget instanceof PapelizMdViewTableWidget) {
    const tableInNote = readPapelizMdViewTableInNote(editorState, blockFrom)
    if (tableInNote === null) return false
    const enteredLineIndex = isMovingDown ? papelizMarkdownTableHeaderLineIndex : tableInNote.tableLastLineNumber - tableInNote.tableFirstLineNumber
    openPapelizMdViewTableCellAt(editorView, tableInNote.tableFrom, { tableLineIndex: enteredLineIndex, tableColumnIndex: 0 }, tableCellEditorHost, 'start')
    return true
  }
  editorView.dispatch({ selection: { anchor: isMovingDown ? blockFrom : editorState.doc.lineAt(blockTo).from }, scrollIntoView: true, userEvent: 'select' })
  return true
}

function createPapelizMdViewBlockWidgetsField(wikilinkHandlers: { current: PapelizMdViewWikilinkHandlers }, tableCellEditorHost: PapelizMdViewTableCellEditorHost) {
  return StateField.define<PapelizMdViewBlockWidgetsState>({
    create: (editorState) => ({
      isMdViewEditorFocused: false,
      blockWidgetDecorations: buildPapelizMdViewBlockWidgetDecorations(editorState, false, wikilinkHandlers, tableCellEditorHost),
    }),
    update: (blockWidgetsState, transaction) => {
      let isMdViewEditorFocused = blockWidgetsState.isMdViewEditorFocused
      for (const transactionEffect of transaction.effects) {
        if (transactionEffect.is(setPapelizMdViewEditorFocused)) isMdViewEditorFocused = transactionEffect.value
      }
      if (
        !transaction.docChanged &&
        !transaction.selection &&
        isMdViewEditorFocused === blockWidgetsState.isMdViewEditorFocused &&
        syntaxTree(transaction.startState) === syntaxTree(transaction.state)
      ) {
        return blockWidgetsState
      }
      return {
        isMdViewEditorFocused,
        blockWidgetDecorations: buildPapelizMdViewBlockWidgetDecorations(transaction.state, isMdViewEditorFocused, wikilinkHandlers, tableCellEditorHost),
      }
    },
    provide: (blockWidgetsField) => EditorView.decorations.from(blockWidgetsField, (blockWidgetsState) => blockWidgetsState.blockWidgetDecorations),
  })
}

function buildPapelizMdViewDecorations(editorView: EditorView, wikilinkHandlers: { current: PapelizMdViewWikilinkHandlers }): PapelizMdViewDecorationSets {
  const editorState: EditorState = editorView.state
  const noteDocument = editorState.doc
  const mdViewDecorationRanges: Range<Decoration>[] = []
  const atomicMarkdownRanges: Range<Decoration>[] = []
  const inlineHiddenMarkRanges: Range<Decoration>[] = []
  const isEditorFocused = editorView.hasFocus
  const selectionRanges = editorState.selection.ranges

  // Only a `#tag` reacts to the cursor: the one being edited takes clicks like any text.
  const touchesSelection = (rangeFrom: number, rangeTo: number) =>
    isEditorFocused && selectionRanges.some((selectionRange) => selectionRange.from <= rangeTo && selectionRange.to >= rangeFrom)
  const isOnOneLine = (rangeFrom: number, rangeTo: number) => noteDocument.lineAt(rangeFrom).number === noteDocument.lineAt(rangeTo).number

  const hideMarkdown = (hiddenFrom: number, hiddenTo: number) => {
    if (hiddenTo <= hiddenFrom || !isOnOneLine(hiddenFrom, hiddenTo)) return
    const hiddenMarkdownRange = Decoration.replace({}).range(hiddenFrom, hiddenTo)
    mdViewDecorationRanges.push(hiddenMarkdownRange)
    atomicMarkdownRanges.push(hiddenMarkdownRange)
  }
  const hideInlineMarkdown = (hiddenFrom: number, hiddenTo: number) => {
    if (hiddenTo <= hiddenFrom || !isOnOneLine(hiddenFrom, hiddenTo)) return
    const hiddenMarkdownRange = Decoration.replace({}).range(hiddenFrom, hiddenTo)
    mdViewDecorationRanges.push(hiddenMarkdownRange)
    atomicMarkdownRanges.push(hiddenMarkdownRange)
    inlineHiddenMarkRanges.push(hiddenMarkdownRange)
  }
  const replaceWithWidget = (replacedFrom: number, replacedTo: number, replacingWidget: WidgetType) => {
    if (replacedTo <= replacedFrom || !isOnOneLine(replacedFrom, replacedTo)) return
    const replacedMarkdownRange = Decoration.replace({ widget: replacingWidget }).range(replacedFrom, replacedTo)
    mdViewDecorationRanges.push(replacedMarkdownRange)
    atomicMarkdownRanges.push(replacedMarkdownRange)
  }
  const markText = (markedFrom: number, markedTo: number, markClassName: string, markAttributes?: Record<string, string>) => {
    if (markedTo > markedFrom) mdViewDecorationRanges.push(Decoration.mark({ class: markClassName, attributes: markAttributes }).range(markedFrom, markedTo))
  }
  const decorateLines = (blockFrom: number, blockTo: number, lineClassName: string, lineAttributes?: Record<string, string>) => {
    const firstLineNumber = noteDocument.lineAt(blockFrom).number
    const lastLineNumber = noteDocument.lineAt(blockTo).number
    for (let blockLineNumber = firstLineNumber; blockLineNumber <= lastLineNumber; blockLineNumber += 1) {
      const blockLineClassNames = [lineClassName]
      if (blockLineNumber === firstLineNumber) blockLineClassNames.push(`${lineClassName}-first`)
      if (blockLineNumber === lastLineNumber) blockLineClassNames.push(`${lineClassName}-last`)
      mdViewDecorationRanges.push(
        Decoration.line({ class: blockLineClassNames.join(' '), attributes: lineAttributes }).range(noteDocument.line(blockLineNumber).from),
      )
    }
  }
  const followingSpaceLength = (afterPosition: number) => (editorState.sliceDoc(afterPosition, afterPosition + 1) === ' ' ? 1 : 0)

  const tagSkippedRanges: Array<{ skippedFrom: number; skippedTo: number }> = []
  // A picture's address starts from the folder of the note on screen.
  const activeVaultNoteRelativePath = readPapelizMdViewActiveVaultNoteRelativePath()
  const readNoteText = (textFrom: number, textTo: number) => editorState.sliceDoc(textFrom, textTo)
  const visibleFrom = editorView.visibleRanges[0]?.from ?? 0
  const visibleTo = editorView.visibleRanges[editorView.visibleRanges.length - 1]?.to ?? noteDocument.length

  syntaxTree(editorState).iterate({
    from: visibleFrom,
    to: visibleTo,
    enter: (syntaxNodeRef) => {
      const { name: syntaxNodeName, from: nodeFrom, to: nodeTo } = syntaxNodeRef
      const syntaxNode: PapelizMdViewSyntaxNode = syntaxNodeRef.node
      if (papelizMdViewSkippedForTagNodeNames.has(syntaxNodeName)) tagSkippedRanges.push({ skippedFrom: nodeFrom, skippedTo: nodeTo })

      const atxHeadingMatch = /^ATXHeading([1-6])$/.exec(syntaxNodeName)
      if (atxHeadingMatch) {
        decorateLines(nodeFrom, nodeFrom, `cm-papeliz-md-view-heading cm-papeliz-md-view-heading-${atxHeadingMatch[1]}`)
        return
      }

      switch (syntaxNodeName) {
        case 'HeaderMark': {
          const headingNode = syntaxNode.parent
          if (!headingNode?.name.startsWith('ATXHeading')) return
          // The opening `#`s go with the space after them; closing ones with the space before.
          if (nodeFrom === headingNode.from) hideMarkdown(nodeFrom, nodeTo + followingSpaceLength(nodeTo))
          else hideInlineMarkdown(editorState.sliceDoc(nodeFrom - 1, nodeFrom) === ' ' ? nodeFrom - 1 : nodeFrom, nodeTo)
          return
        }
        case 'Emphasis':
        case 'StrongEmphasis':
        case 'Strikethrough':
        case 'InlineCode': {
          if (syntaxNodeName === 'InlineCode') markText(nodeFrom, nodeTo, 'cm-papeliz-md-view-inline-code')
          for (let childNode = syntaxNode.firstChild; childNode !== null; childNode = childNode.nextSibling) {
            if (childNode.name === 'EmphasisMark' || childNode.name === 'StrikethroughMark' || childNode.name === 'CodeMark') {
              hideInlineMarkdown(childNode.from, childNode.to)
            }
          }
          return
        }
        case 'Link': {
          const linkUrlNode = syntaxNode.getChild('URL')
          const linkMarkNodes = syntaxNode.getChildren('LinkMark')
          const openingLinkMark = linkMarkNodes[0]
          const closingTextLinkMark = linkMarkNodes[1]
          if (linkUrlNode === null || openingLinkMark === undefined || closingTextLinkMark === undefined) return
          const linkHref = editorState.sliceDoc(linkUrlNode.from, linkUrlNode.to)
          const linkWebHref = /^(https?:|mailto:)/i.test(linkHref) ? linkHref : null
          const linkTextAttributes = linkWebHref === null ? undefined : { 'data-papeliz-link-href': linkWebHref, title: `${linkWebHref} (Ctrl+click to open)` }
          // A picture inside a link (`[![alt](picture.png)](https://…)`) shows as the picture;
          // Ctrl+click on it opens the link.
          const linkImageNodes = syntaxNode.getChildren('Image')
          const linkImageWidgets = linkImageNodes.flatMap((linkImageNode) => {
            const linkImage = readPapelizMdViewImageSyntax(linkImageNode, readNoteText)
            return linkImage === null ? [] : [{ linkImageNode, linkImage }]
          })
          if (linkImageWidgets.length > 0) {
            let linkTextFrom = openingLinkMark.to
            for (const { linkImageNode, linkImage } of linkImageWidgets) {
              markText(linkTextFrom, linkImageNode.from, 'cm-papeliz-md-view-link', linkTextAttributes)
              replaceWithWidget(
                linkImageNode.from,
                linkImageNode.to,
                new PapelizMdViewMediaWidget({ ...linkImage, fromVaultNoteRelativePath: activeVaultNoteRelativePath, mediaLinkHref: linkWebHref }),
              )
              linkTextFrom = linkImageNode.to
            }
            markText(linkTextFrom, closingTextLinkMark.from, 'cm-papeliz-md-view-link', linkTextAttributes)
            hideInlineMarkdown(openingLinkMark.from, openingLinkMark.to)
            hideInlineMarkdown(closingTextLinkMark.from, nodeTo)
            return false
          }
          markText(openingLinkMark.to, closingTextLinkMark.from, 'cm-papeliz-md-view-link', linkTextAttributes)
          hideInlineMarkdown(openingLinkMark.from, openingLinkMark.to)
          hideInlineMarkdown(closingTextLinkMark.from, nodeTo)
          // On into the link's text, so `**bold**` there is drawn too.
          return
        }
        case 'Image': {
          // `![alt](picture.png)`: the picture, video or YouTube poster.
          // `![[picture.png]]` and `![[clip.mp4|480]]`, which the Markdown parser reads as a picture
          // with no address, show the vault file. Any other embed keeps its Markdown.
          const wikilinkEmbed = readPapelizMdViewWikilinkEmbedSyntax(readNoteText(nodeFrom, nodeTo))
          if (wikilinkEmbed !== null) {
            replaceWithWidget(nodeFrom, nodeTo, new PapelizMdViewMediaWidget({ ...wikilinkEmbed, mediaTitle: null, fromVaultNoteRelativePath: activeVaultNoteRelativePath, mediaLinkHref: null }))
            return false
          }
          const shownImage = readPapelizMdViewImageSyntax(syntaxNode, readNoteText)
          if (shownImage === null) return false
          replaceWithWidget(
            nodeFrom,
            nodeTo,
            new PapelizMdViewMediaWidget({ ...shownImage, fromVaultNoteRelativePath: activeVaultNoteRelativePath, mediaLinkHref: null }),
          )
          return false
        }
        case 'Paragraph': {
          // A YouTube link alone on its line is a poster.
          if (!isOnOneLine(nodeFrom, nodeTo)) return
          const loneYouTubeLink = readPapelizMdViewLoneYouTubeLinkSyntax(syntaxNode, readNoteText)
          if (loneYouTubeLink === null) return
          replaceWithWidget(
            nodeFrom,
            nodeTo,
            new PapelizMdViewMediaWidget({
              mdViewMediaSource: { mediaSourceKind: 'youtube-video', youTubeVideoId: loneYouTubeLink.youTubeVideoId },
              mediaAlternativeText: loneYouTubeLink.youTubeLinkText,
              mediaTitle: null,
              mediaWidthPixels: null,
              mediaHeightPixels: null,
              fromVaultNoteRelativePath: null,
              mediaLinkHref: null,
            }),
          )
          return false
        }
        case 'PapelizWikilink': {
          const wikilinkParts = parsePapelizWikilinkInnerText(editorState.sliceDoc(nodeFrom + 2, nodeTo - 2))
          replaceWithWidget(
            nodeFrom,
            nodeTo,
            new PapelizMdViewWikilinkWidget(
              wikilinkParts.wikilinkTargetNoteName,
              getPapelizWikilinkDisplayText(wikilinkParts),
              wikilinkHandlers.current.isWikilinkTargetResolved(wikilinkParts.wikilinkTargetNoteName),
              wikilinkHandlers,
            ),
          )
          return false
        }
        case 'TaskMarker': {
          const isTaskChecked = /x/i.test(editorState.sliceDoc(nodeFrom, nodeTo))
          if (isTaskChecked) markText(nodeTo, noteDocument.lineAt(nodeFrom).to, 'cm-papeliz-md-view-task-done')
          replaceWithWidget(nodeFrom, nodeTo, new PapelizMdViewTaskCheckboxWidget(isTaskChecked))
          return
        }
        case 'ListMark': {
          // Wrapped lines of a list item line up under its text, not under the bullet.
          // The widths are those of the drawn bullet or checkbox (in em), plus any leading spaces.
          const listItemLine = noteDocument.lineAt(nodeFrom)
          const listMarkWidthInEm = syntaxNode.nextSibling?.name === 'Task' ? 1.55 : syntaxNode.parent?.parent?.name === 'BulletList' ? 1 : 1.4
          const listItemIndentInEm = (nodeFrom - listItemLine.from) * 0.28 + listMarkWidthInEm
          mdViewDecorationRanges.push(
            Decoration.line({
              class: 'cm-papeliz-md-view-list-line',
              attributes: { style: `--papeliz-list-hanging-indent: ${listItemIndentInEm.toFixed(2)}em` },
            }).range(listItemLine.from),
          )
          if (syntaxNode.parent?.parent?.name !== 'BulletList') return
          if (syntaxNode.nextSibling?.name === 'Task') hideMarkdown(nodeFrom, nodeTo + followingSpaceLength(nodeTo))
          else replaceWithWidget(nodeFrom, nodeTo, new PapelizMdViewTextWidget('•', 'cm-papeliz-md-view-bullet'))
          return
        }
        case 'Blockquote': {
          if (syntaxNode.parent?.name === 'Blockquote') return
          const quoteFirstLine = noteDocument.lineAt(nodeFrom)
          const calloutFirstLineMatch = papelizCalloutFirstLinePattern.exec(quoteFirstLine.text)
          if (calloutFirstLineMatch === null) {
            decorateLines(nodeFrom, nodeTo, 'cm-papeliz-md-view-quote-line')
            return
          }
          const papelizCalloutKind = (calloutFirstLineMatch[2] ?? 'note').toLowerCase()
          const papelizCalloutColor = calloutFirstLineMatch[3]?.toLowerCase()
          // A hex color is any color the picker chose; the card's shades are mixed from it.
          const papelizCalloutHexColor = papelizCalloutColor === undefined ? null : parsePapelizHexColor(papelizCalloutColor)
          decorateLines(nodeFrom, nodeTo, 'cm-papeliz-md-view-callout-line', {
            'data-papeliz-callout-kind': papelizCalloutKind,
            ...(papelizCalloutColor === undefined ? {} : { 'data-papeliz-callout-color': papelizCalloutHexColor ?? papelizCalloutColor }),
            ...(papelizCalloutHexColor === null || !papelizCalloutColor?.startsWith('#') ? {} : { style: `--papeliz-callout-custom-color: ${papelizCalloutHexColor}` }),
          })
          const calloutKindStart = quoteFirstLine.from + (calloutFirstLineMatch[1] ?? '').length
          const calloutTitleText = calloutFirstLineMatch[4] ?? ''
          const calloutTitleStart = quoteFirstLine.to - calloutTitleText.length
          if (calloutTitleText.trim().length > 0) {
            hideMarkdown(calloutKindStart, calloutTitleStart)
            markText(calloutTitleStart, quoteFirstLine.to, 'cm-papeliz-md-view-callout-title')
          } else {
            const calloutDefaultTitle = papelizCalloutKind.charAt(0).toUpperCase() + papelizCalloutKind.slice(1).replace(/-/g, ' ')
            replaceWithWidget(calloutKindStart, quoteFirstLine.to, new PapelizMdViewTextWidget(calloutDefaultTitle, 'cm-papeliz-md-view-callout-title'))
          }
          return
        }
        case 'HTMLTag': {
          // `<span style="color: …; font-size: …">words</span>` draws the words in that color and
          // size, and `<u>words</u>` underlines them. MD View never shows the tags; MD Code shows the
          // Markdown as it is.
          const htmlTagText = noteDocument.sliceString(nodeFrom, nodeTo)
          if (htmlTagText.toLowerCase() === papelizUnderlineOpenTag) {
            const underlineLine = noteDocument.lineAt(nodeFrom)
            const underlineCloseTagIndex = underlineLine.text.toLowerCase().indexOf(papelizUnderlineCloseTag, nodeTo - underlineLine.from)
            if (underlineCloseTagIndex === -1) return
            const underlineCloseTagFrom = underlineLine.from + underlineCloseTagIndex
            markText(nodeTo, underlineCloseTagFrom, 'cm-papeliz-md-view-underlined-text')
            hideInlineMarkdown(nodeFrom, nodeTo)
            hideInlineMarkdown(underlineCloseTagFrom, underlineCloseTagFrom + papelizUnderlineCloseTag.length)
            return
          }
          const textStyle = matchPapelizTextStyleOpenTag(htmlTagText)
          if (textStyle === null) return
          const tagLine = noteDocument.lineAt(nodeFrom)
          const closeTagIndex = tagLine.text.indexOf('</span>', nodeTo - tagLine.from)
          if (closeTagIndex === -1) return
          const closeTagFrom = tagLine.from + closeTagIndex
          markText(nodeTo, closeTagFrom, 'cm-papeliz-md-view-styled-text', { style: describePapelizTextStyleCss(textStyle) })
          hideInlineMarkdown(nodeFrom, nodeTo)
          hideInlineMarkdown(closeTagFrom, closeTagFrom + '</span>'.length)
          return
        }
        case 'Escape': {
          // `\*` shows as `*`: the backslash that keeps it a plain character is hidden.
          hideInlineMarkdown(nodeFrom, nodeFrom + 1)
          return
        }
        case 'QuoteMark': {
          hideMarkdown(nodeFrom, nodeTo + followingSpaceLength(nodeTo))
          return
        }
        case 'HorizontalRule': {
          decorateLines(nodeFrom, nodeFrom, 'cm-papeliz-md-view-rule-line')
          hideMarkdown(nodeFrom, nodeTo)
          return
        }
        case 'FencedCode':
        case 'CodeBlock': {
          decorateLines(nodeFrom, nodeTo, 'cm-papeliz-md-view-code-line')
          return false
        }
        case 'PapelizFrontmatter': {
          decorateLines(nodeFrom, nodeTo, 'cm-papeliz-md-view-frontmatter-line')
          return false
        }
        case 'Table': {
          decorateLines(nodeFrom, nodeTo, 'cm-papeliz-md-view-table-line')
          return
        }
        default:
          return
      }
    },
  })

  // `#tags` in running text become chips; inside code, links and frontmatter they stay text. A chip
  // the cursor isn't on searches the vault for its tag when clicked; the one being edited takes
  // clicks like any text.
  for (let visibleLineNumber = noteDocument.lineAt(visibleFrom).number; visibleLineNumber <= noteDocument.lineAt(visibleTo).number; visibleLineNumber += 1) {
    const visibleLine = noteDocument.line(visibleLineNumber)
    for (const tagMatch of visibleLine.text.matchAll(papelizMdViewTagPattern)) {
      const { papelizTagName, tagFrom, tagTo } = locatePapelizMdViewTag(visibleLine.from, tagMatch)
      const isInsideSkippedNode = tagSkippedRanges.some(({ skippedFrom, skippedTo }) => tagFrom >= skippedFrom && tagFrom < skippedTo)
      if (isInsideSkippedNode) continue
      if (touchesSelection(tagFrom, tagTo)) markText(tagFrom, tagTo, 'cm-papeliz-md-view-tag')
      else {
        markText(tagFrom, tagTo, 'cm-papeliz-md-view-tag cm-papeliz-md-view-tag-searchable', {
          'data-papeliz-tag-name': papelizTagName,
          title: `Search notes for #${papelizTagName}`,
        })
      }
    }
  }

  return {
    mdViewDecorations: Decoration.set(mdViewDecorationRanges, true),
    atomicMarkdownDecorations: Decoration.set(atomicMarkdownRanges, true),
    inlineHiddenMarkDecorations: Decoration.set(inlineHiddenMarkRanges, true),
  }
}

// The `#tag` the cursor is in or just after, unless it sits in code, a link or the frontmatter.
function findTagNameAtCursor(editorState: EditorState): string | null {
  const cursorPosition = editorState.selection.main.head
  const cursorLine = editorState.doc.lineAt(cursorPosition)
  for (const tagMatch of cursorLine.text.matchAll(papelizMdViewTagPattern)) {
    const { papelizTagName, tagFrom, tagTo } = locatePapelizMdViewTag(cursorLine.from, tagMatch)
    if (cursorPosition < tagFrom || cursorPosition > tagTo) continue
    for (let syntaxNode: PapelizMdViewSyntaxNode | null = syntaxTree(editorState).resolveInner(tagFrom, 1); syntaxNode !== null; syntaxNode = syntaxNode.parent) {
      if (papelizMdViewSkippedForTagNodeNames.has(syntaxNode.name)) return null
    }
    return papelizTagName
  }
  return null
}

function findWikilinkTargetAtCursor(editorState: EditorState): string | null {
  const cursorPosition = editorState.selection.main.head
  for (const cursorSide of [-1, 1] as const) {
    for (let syntaxNode: PapelizMdViewSyntaxNode | null = syntaxTree(editorState).resolveInner(cursorPosition, cursorSide); syntaxNode !== null; syntaxNode = syntaxNode.parent) {
      if (syntaxNode.name === 'PapelizWikilink') {
        return parsePapelizWikilinkInnerText(editorState.sliceDoc(syntaxNode.from + 2, syntaxNode.to - 2)).wikilinkTargetNoteName
      }
    }
  }
  return null
}

// A piece of Markdown that starts a line and that MD View draws as a bullet, a checkbox or nothing,
// with the space after it.
interface PapelizMdViewLinePrefixUnit {
  prefixUnitFrom: number
  prefixUnitTo: number
}

interface PapelizMdViewLinePrefix {
  linePrefixUnits: readonly PapelizMdViewLinePrefixUnit[]
  // Where the line's own text starts. An empty cursor never stops before it.
  linePrefixTo: number
}

const papelizMdViewLinePrefixSkippedNodeNames = new Set(['FencedCode', 'CodeBlock', 'PapelizFrontmatter', 'Table', 'HTMLBlock'])

// The hidden Markdown that starts a line: quote marks, a bullet, a task box, a heading's opening `#`s,
// a callout's `[!kind]` and a rule. Only an unbroken run from the line's first character counts, so a
// task box after `1.` stays an ordinary drawn piece.
function readPapelizMdViewLinePrefix(editorState: EditorState, noteLine: Line): PapelizMdViewLinePrefix | null {
  const prefixUnits: PapelizMdViewLinePrefixUnit[] = []
  const withFollowingSpace = (markTo: number) => markTo + (editorState.sliceDoc(markTo, markTo + 1) === ' ' ? 1 : 0)
  const isOnNoteLine = (documentPosition: number) => documentPosition >= noteLine.from && documentPosition <= noteLine.to
  syntaxTree(editorState).iterate({
    from: noteLine.from,
    to: noteLine.to,
    enter: (syntaxNodeRef) => {
      const { name: syntaxNodeName, from: nodeFrom, to: nodeTo } = syntaxNodeRef
      if (papelizMdViewLinePrefixSkippedNodeNames.has(syntaxNodeName)) return false
      const syntaxNode: PapelizMdViewSyntaxNode = syntaxNodeRef.node
      switch (syntaxNodeName) {
        case 'QuoteMark':
        case 'TaskMarker':
          if (isOnNoteLine(nodeFrom)) prefixUnits.push({ prefixUnitFrom: nodeFrom, prefixUnitTo: withFollowingSpace(nodeTo) })
          return
        case 'ListMark':
          if (isOnNoteLine(nodeFrom) && syntaxNode.parent?.parent?.name === 'BulletList') {
            prefixUnits.push({ prefixUnitFrom: nodeFrom, prefixUnitTo: withFollowingSpace(nodeTo) })
          }
          return
        case 'HeaderMark':
          if (isOnNoteLine(nodeFrom) && syntaxNode.parent?.name.startsWith('ATXHeading') && nodeFrom === syntaxNode.parent.from) {
            prefixUnits.push({ prefixUnitFrom: nodeFrom, prefixUnitTo: withFollowingSpace(nodeTo) })
          }
          return
        case 'HorizontalRule':
          if (isOnNoteLine(nodeFrom)) prefixUnits.push({ prefixUnitFrom: nodeFrom, prefixUnitTo: nodeTo })
          return false
        case 'Blockquote': {
          if (syntaxNode.parent?.name === 'Blockquote' || editorState.doc.lineAt(nodeFrom).number !== noteLine.number) return
          const calloutFirstLineMatch = papelizCalloutFirstLinePattern.exec(noteLine.text)
          if (calloutFirstLineMatch === null) return
          const calloutTitleText = calloutFirstLineMatch[4] ?? ''
          prefixUnits.push({
            prefixUnitFrom: noteLine.from + (calloutFirstLineMatch[1] ?? '').length,
            prefixUnitTo: calloutTitleText.trim().length > 0 ? noteLine.to - calloutTitleText.length : noteLine.to,
          })
          return
        }
        default:
          return
      }
    },
  })
  prefixUnits.sort((firstUnit, secondUnit) => firstUnit.prefixUnitFrom - secondUnit.prefixUnitFrom)
  const linePrefixUnits: PapelizMdViewLinePrefixUnit[] = []
  let linePrefixTo = noteLine.from + (noteLine.text.length - noteLine.text.trimStart().length)
  for (const prefixUnit of prefixUnits) {
    if (prefixUnit.prefixUnitFrom < linePrefixTo) continue
    if (prefixUnit.prefixUnitFrom > linePrefixTo) break
    linePrefixUnits.push(prefixUnit)
    linePrefixTo = prefixUnit.prefixUnitTo
  }
  return linePrefixUnits.length === 0 ? null : { linePrefixUnits, linePrefixTo }
}

// An empty cursor inside a line's prefix moves on to where the line's text starts, so typing never
// lands before the hidden Markdown and breaks it. A selection keeps its ends.
function moveCursorPastPapelizMdViewLinePrefix(editorState: EditorState, selectionRange: SelectionRange): SelectionRange {
  if (!selectionRange.empty) return selectionRange
  const linePrefix = readPapelizMdViewLinePrefix(editorState, editorState.doc.lineAt(selectionRange.head))
  if (linePrefix === null || selectionRange.head >= linePrefix.linePrefixTo) return selectionRange
  return EditorSelection.cursor(linePrefix.linePrefixTo)
}

function moveCursorsPastPapelizMdViewLinePrefixes(editorState: EditorState, editorSelection: EditorSelection): EditorSelection | null {
  const movedRanges = editorSelection.ranges.map((selectionRange) => moveCursorPastPapelizMdViewLinePrefix(editorState, selectionRange))
  if (movedRanges.every((movedRange, rangeIndex) => movedRange === editorSelection.ranges[rangeIndex])) return null
  return EditorSelection.create(movedRanges, editorSelection.mainIndex)
}

// Clicks, arrows, Home and Up and Down all go through here. Typing and other changes place the cursor
// themselves.
const papelizMdViewCursorPastLinePrefixFilter = EditorState.transactionFilter.of((transaction) => {
  if (transaction.selection === undefined || transaction.docChanged) return transaction
  const movedSelection = moveCursorsPastPapelizMdViewLinePrefixes(transaction.startState, transaction.selection)
  return movedSelection === null ? transaction : [transaction, { selection: movedSelection }]
})

// Left from where a line's text starts goes to the end of the line above, past the hidden prefix.
function moveCursorLeftPastPapelizMdViewLinePrefix(editorView: EditorView): boolean {
  const editorState = editorView.state
  const mainSelection = editorState.selection.main
  if (editorState.selection.ranges.length > 1 || !mainSelection.empty) return false
  const cursorLine = editorState.doc.lineAt(mainSelection.head)
  const linePrefix = readPapelizMdViewLinePrefix(editorState, cursorLine)
  if (linePrefix === null || mainSelection.head !== linePrefix.linePrefixTo) return false
  if (cursorLine.number > 1) editorView.dispatch({ selection: { anchor: cursorLine.from - 1 }, scrollIntoView: true, userEvent: 'select' })
  return true
}

// Left and Right move one character of what shows. The hidden marks beside the cursor are stepped
// over first, so the cursor never stops twice in one place at the edge of a bold word or a link.
function moveCursorByShownCharacter(editorView: EditorView, markdownDecorations: PapelizMdViewDecorationSets | null, isMovingRight: boolean): boolean {
  const editorState = editorView.state
  const mainSelection = editorState.selection.main
  if (markdownDecorations === null || editorState.selection.ranges.length > 1 || !mainSelection.empty) return false
  if (editorView.textDirectionAt(mainSelection.head) !== Direction.LTR) return false
  const visibleTextPosition = stepOverInlineHiddenMarks(markdownDecorations.inlineHiddenMarkDecorations, mainSelection.head, !isMovingRight)
  if (!isMovingRight) {
    const cursorLine = editorState.doc.lineAt(mainSelection.head)
    const linePrefix = readPapelizMdViewLinePrefix(editorState, cursorLine)
    if (linePrefix !== null && visibleTextPosition === linePrefix.linePrefixTo) {
      if (cursorLine.number > 1) editorView.dispatch({ selection: { anchor: cursorLine.from - 1 }, scrollIntoView: true, userEvent: 'select' })
      return true
    }
  }
  if (visibleTextPosition === mainSelection.head) return false
  editorView.dispatch({
    selection: editorView.moveByChar(EditorSelection.cursor(visibleTextPosition), isMovingRight),
    scrollIntoView: true,
    userEvent: 'select',
  })
  return true
}

// The inline elements a deletion may empty. An emptied one goes whole, so its marks never stay
// behind as text.
const papelizMdViewInlineElementNodeNames = new Set(['Emphasis', 'StrongEmphasis', 'Strikethrough', 'InlineCode', 'Link'])

function readPapelizMdViewInlineElementTextRange(inlineElementNode: PapelizMdViewSyntaxNode): { elementTextFrom: number; elementTextTo: number } | null {
  if (inlineElementNode.name === 'Link') {
    const [openingLinkMark, closingTextLinkMark] = inlineElementNode.getChildren('LinkMark')
    return openingLinkMark === undefined || closingTextLinkMark === undefined ? null : { elementTextFrom: openingLinkMark.to, elementTextTo: closingTextLinkMark.from }
  }
  const openingMark = inlineElementNode.firstChild
  const closingMark = inlineElementNode.lastChild
  if (openingMark === null || closingMark === null || openingMark.from === closingMark.from) return null
  return { elementTextFrom: openingMark.to, elementTextTo: closingMark.from }
}

interface PapelizMdViewDeletion {
  deletionFrom: number
  deletionTo: number
}

function widenDeletionOverEmptiedInlineElements(editorState: EditorState, deletion: PapelizMdViewDeletion): PapelizMdViewDeletion {
  let { deletionFrom, deletionTo } = deletion
  for (let syntaxNode: PapelizMdViewSyntaxNode | null = syntaxTree(editorState).resolveInner(deletionFrom, 1); syntaxNode !== null; syntaxNode = syntaxNode.parent) {
    // An escaped character goes with its hidden backslash.
    if (syntaxNode.name === 'Escape' && syntaxNode.from <= deletionFrom && syntaxNode.to >= deletionTo) {
      deletionFrom = syntaxNode.from
      deletionTo = syntaxNode.to
      continue
    }
    if (!papelizMdViewInlineElementNodeNames.has(syntaxNode.name)) continue
    const elementTextRange = readPapelizMdViewInlineElementTextRange(syntaxNode)
    if (elementTextRange?.elementTextFrom !== deletionFrom || elementTextRange.elementTextTo !== deletionTo) continue
    deletionFrom = syntaxNode.from
    deletionTo = syntaxNode.to
  }
  return { deletionFrom, deletionTo }
}

// The hidden range of `hiddenRanges` that ends at `documentPosition` (`isEnding`) or starts there.
function findHiddenRangeAt(hiddenRanges: DecorationSet, documentPosition: number, isEnding: boolean): { hiddenFrom: number; hiddenTo: number } | null {
  let foundHiddenRange: { hiddenFrom: number; hiddenTo: number } | null = null
  hiddenRanges.between(documentPosition, documentPosition, (hiddenFrom, hiddenTo) => {
    if (hiddenTo <= hiddenFrom || (isEnding ? hiddenTo !== documentPosition : hiddenFrom !== documentPosition)) return
    foundHiddenRange = { hiddenFrom, hiddenTo }
    return false
  })
  return foundHiddenRange
}

// Past the hidden marks beside the cursor (`**` after bold text, a link's `](address)`), to the
// visible text the cursor sits next to.
function stepOverInlineHiddenMarks(inlineHiddenMarkDecorations: DecorationSet, cursorPosition: number, isStepBackward: boolean): number {
  let visibleTextPosition = cursorPosition
  for (;;) {
    const hiddenMark = findHiddenRangeAt(inlineHiddenMarkDecorations, visibleTextPosition, isStepBackward)
    if (hiddenMark === null) return visibleTextPosition
    visibleTextPosition = isStepBackward ? hiddenMark.hiddenFrom : hiddenMark.hiddenTo
  }
}

function applyPapelizMdViewDeletion(editorView: EditorView, deletion: PapelizMdViewDeletion, cursorAfterDeletion: number, isDeletingBackward: boolean): boolean {
  editorView.dispatch({
    changes: { from: deletion.deletionFrom, to: deletion.deletionTo },
    selection: { anchor: cursorAfterDeletion },
    scrollIntoView: true,
    userEvent: isDeletingBackward ? 'delete.backward' : 'delete.forward',
  })
  return true
}

// Backspace deletes what shows before the cursor: a character (with its hidden marks around it when
// that empties a bold word or a link), a whole wikilink or picture, or, where a line's text starts,
// the last piece of its prefix, so a heading becomes text and a task a bullet.
function deleteBackwardInPapelizMdView(editorView: EditorView, markdownDecorations: PapelizMdViewDecorationSets | null): boolean {
  const editorState = editorView.state
  const mainSelection = editorState.selection.main
  if (markdownDecorations === null || editorState.readOnly || editorState.selection.ranges.length > 1 || !mainSelection.empty) return false
  const cursorPosition = mainSelection.head
  const cursorLine = editorState.doc.lineAt(cursorPosition)
  const visibleTextEnd = stepOverInlineHiddenMarks(markdownDecorations.inlineHiddenMarkDecorations, cursorPosition, true)
  const hasSteppedOverMarks = visibleTextEnd !== cursorPosition

  const linePrefix = readPapelizMdViewLinePrefix(editorState, cursorLine)
  if (linePrefix !== null && visibleTextEnd === linePrefix.linePrefixTo) {
    const lastPrefixUnit = linePrefix.linePrefixUnits[linePrefix.linePrefixUnits.length - 1]!
    const deletedLength = lastPrefixUnit.prefixUnitTo - lastPrefixUnit.prefixUnitFrom
    return applyPapelizMdViewDeletion(
      editorView,
      { deletionFrom: lastPrefixUnit.prefixUnitFrom, deletionTo: lastPrefixUnit.prefixUnitTo },
      cursorPosition - deletedLength,
      true,
    )
  }
  if (visibleTextEnd === cursorLine.from) {
    if (!hasSteppedOverMarks) return false
    if (cursorLine.number === 1) return true
    return applyPapelizMdViewDeletion(editorView, { deletionFrom: visibleTextEnd - 1, deletionTo: visibleTextEnd }, visibleTextEnd - 1, true)
  }
  const drawnWidget = findHiddenRangeAt(markdownDecorations.atomicMarkdownDecorations, visibleTextEnd, true)
  if (drawnWidget !== null) {
    if (!hasSteppedOverMarks) return false
    return applyPapelizMdViewDeletion(editorView, { deletionFrom: drawnWidget.hiddenFrom, deletionTo: visibleTextEnd }, drawnWidget.hiddenFrom, true)
  }
  const characterFrom = cursorLine.from + findClusterBreak(cursorLine.text, visibleTextEnd - cursorLine.from, false)
  const deletion = widenDeletionOverEmptiedInlineElements(editorState, { deletionFrom: characterFrom, deletionTo: visibleTextEnd })
  if (!hasSteppedOverMarks && deletion.deletionFrom === characterFrom && deletion.deletionTo === visibleTextEnd) return false
  // The cursor stays inside a bold word or a link whose last character went, so typing carries on in it.
  return applyPapelizMdViewDeletion(editorView, deletion, deletion.deletionFrom, true)
}

// Delete takes what shows after the cursor; at a line's end it joins the next line's text, without
// its prefix.
function deleteForwardInPapelizMdView(editorView: EditorView, markdownDecorations: PapelizMdViewDecorationSets | null): boolean {
  const editorState = editorView.state
  const mainSelection = editorState.selection.main
  if (markdownDecorations === null || editorState.readOnly || editorState.selection.ranges.length > 1 || !mainSelection.empty) return false
  const cursorPosition = mainSelection.head
  const cursorLine = editorState.doc.lineAt(cursorPosition)
  const visibleTextStart = stepOverInlineHiddenMarks(markdownDecorations.inlineHiddenMarkDecorations, cursorPosition, false)
  const hasSteppedOverMarks = visibleTextStart !== cursorPosition

  if (visibleTextStart === cursorLine.to) {
    if (cursorLine.number === editorState.doc.lines) return hasSteppedOverMarks
    const nextLine = editorState.doc.line(cursorLine.number + 1)
    const nextLinePrefix = readPapelizMdViewLinePrefix(editorState, nextLine)
    if (nextLinePrefix === null && !hasSteppedOverMarks) return false
    return applyPapelizMdViewDeletion(editorView, { deletionFrom: visibleTextStart, deletionTo: nextLinePrefix?.linePrefixTo ?? nextLine.from }, cursorPosition, false)
  }
  const drawnWidget = findHiddenRangeAt(markdownDecorations.atomicMarkdownDecorations, visibleTextStart, false)
  if (drawnWidget !== null) {
    if (!hasSteppedOverMarks) return false
    return applyPapelizMdViewDeletion(editorView, { deletionFrom: visibleTextStart, deletionTo: drawnWidget.hiddenTo }, cursorPosition, false)
  }
  const characterTo = cursorLine.from + findClusterBreak(cursorLine.text, visibleTextStart - cursorLine.from, true)
  const deletion = widenDeletionOverEmptiedInlineElements(editorState, { deletionFrom: visibleTextStart, deletionTo: characterTo })
  if (!hasSteppedOverMarks && deletion.deletionFrom === visibleTextStart && deletion.deletionTo === characterTo) return false
  return applyPapelizMdViewDeletion(editorView, deletion, Math.min(cursorPosition, deletion.deletionFrom), false)
}

// Enter where a heading's text starts moves the whole heading down a line, instead of leaving an
// empty heading above its text.
function insertLineAbovePapelizMdViewHeading(editorView: EditorView): boolean {
  const editorState = editorView.state
  const mainSelection = editorState.selection.main
  if (editorState.readOnly || editorState.selection.ranges.length > 1 || !mainSelection.empty || completionStatus(editorState) !== null) return false
  const cursorLine = editorState.doc.lineAt(mainSelection.head)
  const linePrefix = readPapelizMdViewLinePrefix(editorState, cursorLine)
  if (linePrefix === null || linePrefix.linePrefixUnits.length !== 1 || mainSelection.head !== linePrefix.linePrefixTo || mainSelection.head === cursorLine.to) return false
  const onlyPrefixUnit = linePrefix.linePrefixUnits[0]!
  if (!/^#{1,6}\s*$/.test(editorState.sliceDoc(onlyPrefixUnit.prefixUnitFrom, onlyPrefixUnit.prefixUnitTo))) return false
  editorView.dispatch({
    changes: { from: cursorLine.from, insert: editorState.lineBreak },
    selection: { anchor: mainSelection.head + editorState.lineBreak.length },
    scrollIntoView: true,
    userEvent: 'input',
  })
  return true
}

// Coming from MD Code, or opening a note, the cursor may sit before a line's hidden Markdown: it
// moves on to the line's text.
function placePapelizMdViewCursorsPastLinePrefixes(editorView: EditorView): void {
  const movedSelection = moveCursorsPastPapelizMdViewLinePrefixes(editorView.state, editorView.state.selection)
  if (movedSelection !== null) editorView.dispatch({ selection: movedSelection })
}

// Backspace and Delete beside a drawn table or diagram never pull a line of text into its Markdown.
// An empty line beside it goes; Backspace just after a table, or Delete just before one, steps into
// its nearest cell; otherwise nothing changes.
function deleteBesideDrawnBlock(
  editorView: EditorView,
  drawnBlocks: DecorationSet,
  isDeletingBackward: boolean,
  tableCellEditorHost: PapelizMdViewTableCellEditorHost,
): boolean {
  const editorState = editorView.state
  const mainSelection = editorState.selection.main
  if (editorState.readOnly || editorState.selection.ranges.length > 1 || !mainSelection.empty) return false
  const noteDocument = editorState.doc
  const cursorPosition = mainSelection.head
  const cursorLine = noteDocument.lineAt(cursorPosition)
  const openTableCellAt = (blockFrom: number, isLastCell: boolean): boolean => {
    const tableInNote = readPapelizMdViewTableInNote(editorState, blockFrom)
    if (tableInNote === null) return true
    const tableLastLineIndex = tableInNote.tableLastLineNumber - tableInNote.tableFirstLineNumber
    const tableLastColumnIndex = Math.max(0, countPapelizMarkdownTableColumns(tableInNote.tableMarkdownText) - 1)
    openPapelizMdViewTableCellAt(
      editorView,
      tableInNote.tableFrom,
      isLastCell ? { tableLineIndex: tableLastLineIndex, tableColumnIndex: tableLastColumnIndex } : { tableLineIndex: 0, tableColumnIndex: 0 },
      tableCellEditorHost,
      isLastCell ? 'end' : 'start',
    )
    return true
  }
  const removeEmptyLine = (removedFrom: number, removedTo: number, cursorAfterRemoval: number): boolean => {
    editorView.dispatch({ changes: { from: removedFrom, to: removedTo }, selection: { anchor: cursorAfterRemoval }, scrollIntoView: true, userEvent: isDeletingBackward ? 'delete.backward' : 'delete.forward' })
    return true
  }

  if (isDeletingBackward) {
    const blockStartingHere = findHiddenRangeAt(drawnBlocks, cursorPosition, false)
    if (blockStartingHere !== null) {
      const lineAbove = cursorLine.number > 1 ? noteDocument.line(cursorLine.number - 1) : null
      return lineAbove !== null && lineAbove.length === 0 ? removeEmptyLine(lineAbove.from, lineAbove.to + 1, lineAbove.from) : true
    }
    const blockEndingHere = findHiddenRangeAt(drawnBlocks, cursorPosition, true)
    if (blockEndingHere !== null) return openTableCellAt(blockEndingHere.hiddenFrom, true)
    if (cursorPosition !== cursorLine.from || cursorLine.number === 1) return false
    const blockAbove = findHiddenRangeAt(drawnBlocks, cursorLine.from - 1, true)
    if (blockAbove === null) return false
    if (cursorLine.length === 0) return cursorLine.number < noteDocument.lines ? removeEmptyLine(cursorLine.from, cursorLine.to + 1, cursorLine.from) : true
    return openTableCellAt(blockAbove.hiddenFrom, true)
  }
  const blockEndingHere = findHiddenRangeAt(drawnBlocks, cursorPosition, true)
  if (blockEndingHere !== null) {
    const lineBelow = cursorLine.number < noteDocument.lines ? noteDocument.line(cursorLine.number + 1) : null
    return lineBelow !== null && lineBelow.length === 0 ? removeEmptyLine(cursorPosition, cursorPosition + 1, cursorPosition) : true
  }
  const blockStartingHere = findHiddenRangeAt(drawnBlocks, cursorPosition, false)
  if (blockStartingHere !== null) return openTableCellAt(blockStartingHere.hiddenFrom, false)
  if (cursorPosition !== cursorLine.to || cursorLine.number === noteDocument.lines) return false
  const blockBelow = findHiddenRangeAt(drawnBlocks, cursorLine.to + 1, false)
  if (blockBelow === null) return false
  if (cursorLine.length === 0) return cursorLine.number > 1 ? removeEmptyLine(cursorLine.from - 1, cursorLine.to, cursorLine.from - 1) : true
  return true
}

// Text typed or pasted where a drawn table or diagram starts or ends goes on a line of its own, above
// or below it, with a blank line between: a line straight under a table would be read as its row.
function insertTextBesideDrawnBlock(editorView: EditorView, drawnBlocks: DecorationSet, insertFrom: number, insertTo: number, insertedText: string, userEvent: string): boolean {
  if (editorView.state.readOnly || insertFrom !== insertTo) return false
  const blankLineBreak = editorView.state.lineBreak.repeat(2)
  if (findHiddenRangeAt(drawnBlocks, insertFrom, false) !== null) {
    editorView.dispatch({ changes: { from: insertFrom, insert: `${insertedText}${blankLineBreak}` }, selection: { anchor: insertFrom + insertedText.length }, scrollIntoView: true, userEvent })
    return true
  }
  if (findHiddenRangeAt(drawnBlocks, insertFrom, true) !== null) {
    editorView.dispatch({
      changes: { from: insertFrom, insert: `${blankLineBreak}${insertedText}` },
      selection: { anchor: insertFrom + blankLineBreak.length + insertedText.length },
      scrollIntoView: true,
      userEvent,
    })
    return true
  }
  // The empty line straight under a table: a blank line stays between them.
  const insertLine = editorView.state.doc.lineAt(insertFrom)
  const blockAboveInsertLine = insertLine.length === 0 && insertLine.number > 1 ? findHiddenRangeAt(drawnBlocks, insertLine.from - 1, true) : null
  if (blockAboveInsertLine !== null && readPapelizMdViewTableInNote(editorView.state, blockAboveInsertLine.hiddenFrom) !== null) {
    const lineBreak = editorView.state.lineBreak
    editorView.dispatch({
      changes: { from: insertFrom, insert: `${lineBreak}${insertedText}` },
      selection: { anchor: insertFrom + lineBreak.length + insertedText.length },
      scrollIntoView: true,
      userEvent,
    })
    return true
  }
  return false
}

// Pasted Markdown that holds blocks (a table, a list, a heading) starts and ends on lines of its own,
// with a blank line between it and the text around it.
function insertPastedMarkdownInPapelizMdView(editorView: EditorView, pastedMarkdown: string, drawnBlocks: DecorationSet): void {
  const editorState = editorView.state
  if (editorState.readOnly) return
  const mainSelection = editorState.selection.main
  const lineBreak = editorState.lineBreak
  const isBlockMarkdown = pastedMarkdown.includes('\n') || /^(#{1,6} |[-*+] |\d+[.)] |> |```|~~~|\|)/.test(pastedMarkdown)
  let insertedMarkdown = pastedMarkdown.replace(/\n/g, lineBreak)
  if (isBlockMarkdown) {
    const startLine = editorState.doc.lineAt(mainSelection.from)
    const endLine = editorState.doc.lineAt(mainSelection.to)
    const textBefore = editorState.sliceDoc(startLine.from, mainSelection.from)
    const textAfter = editorState.sliceDoc(mainSelection.to, endLine.to)
    const lineAboveText = startLine.number > 1 ? editorState.doc.line(startLine.number - 1).text : ''
    if (textBefore.trim() !== '' || findHiddenRangeAt(drawnBlocks, mainSelection.from, true) !== null) insertedMarkdown = `${lineBreak}${lineBreak}${insertedMarkdown}`
    else if (lineAboveText.trim() !== '') insertedMarkdown = `${lineBreak}${insertedMarkdown}`
    if (textAfter.trim() !== '' || findHiddenRangeAt(drawnBlocks, mainSelection.to, false) !== null) insertedMarkdown = `${insertedMarkdown}${lineBreak}${lineBreak}`
  } else if (insertTextBesideDrawnBlock(editorView, drawnBlocks, mainSelection.from, mainSelection.to, insertedMarkdown, 'input.paste')) {
    return
  }
  editorView.dispatch(editorState.replaceSelection(insertedMarkdown), { userEvent: 'input.paste', scrollIntoView: true })
}

// Ctrl+C and Ctrl+X: the selection's Markdown and its formatted copy (papeliz-md-view-clipboard.ts).
// With nothing selected the editor's own copy of the whole line runs.
function copyPapelizMdViewSelection(clipboardEvent: ClipboardEvent, editorView: EditorView, isCutting: boolean): boolean {
  const editorState = editorView.state
  const selectedRanges = editorState.selection.ranges.filter((selectionRange) => !selectionRange.empty)
  if (selectedRanges.length === 0) return false
  const selectedMarkdown = selectedRanges.map((selectionRange) => editorState.sliceDoc(selectionRange.from, selectionRange.to)).join(editorState.lineBreak)
  if (!writePapelizMdViewCopyToClipboardEvent(clipboardEvent, selectedMarkdown)) return false
  if (isCutting && !editorState.readOnly) editorView.dispatch(editorState.replaceSelection(''), { userEvent: 'delete.cut', scrollIntoView: true })
  return true
}

export interface PapelizMdViewPresentationOptions {
  // A table cell's own small editor (papeliz-md-view-table-cell-editor.ts): one line of inline
  // Markdown, where a paste stays plain text.
  isTableCellPresentation?: boolean
}

export function createPapelizMdViewPresentation(
  wikilinkHandlers: { current: PapelizMdViewWikilinkHandlers },
  presentationOptions: PapelizMdViewPresentationOptions = {},
): Extension {
  const isTableCellPresentation = presentationOptions.isTableCellPresentation === true
  const tableCellEditorHost: PapelizMdViewTableCellEditorHost = {
    createTableCellPresentation: () => createPapelizMdViewPresentation(wikilinkHandlers, { isTableCellPresentation: true }),
    renderTableCellContents: (tableCellElement, tableCellText) => {
      const tableCellContents = parsePapelizMdViewInlineMarkdown(tableCellText)
      const resolvedWikilinkTargetNoteNames = new Set(
        collectPapelizMdViewTableWikilinkTargets({ tableColumnAlignments: [], tableHeaderCells: [tableCellContents], tableBodyRows: [] }).filter((wikilinkTargetNoteName) =>
          wikilinkHandlers.current.isWikilinkTargetResolved(wikilinkTargetNoteName),
        ),
      )
      renderPapelizMdViewTableCellContents(tableCellElement, tableCellContents, resolvedWikilinkTargetNoteNames, wikilinkHandlers)
    },
    openTableCellMenu: (noteEditorView, tableBlockElement, tableCellAddress, menuAnchorLeft, menuAnchorTop) =>
      openPapelizMdViewTableCellMenuFor(noteEditorView, tableBlockElement, tableCellAddress, menuAnchorLeft, menuAnchorTop, tableCellEditorHost),
  }
  const papelizMdViewDecorationsPlugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      markdownDecorationSets: PapelizMdViewDecorationSets

      constructor(editorView: EditorView) {
        this.markdownDecorationSets = buildPapelizMdViewDecorations(editorView, wikilinkHandlers)
        this.decorations = this.markdownDecorationSets.mdViewDecorations
        // After this update, once the editor can take another.
        queueMicrotask(() => {
          if (editorView.plugin(papelizMdViewDecorationsPlugin) !== null) placePapelizMdViewCursorsPastLinePrefixes(editorView)
        })
      }

      update(viewUpdate: ViewUpdate) {
        if (
          viewUpdate.docChanged ||
          viewUpdate.viewportChanged ||
          viewUpdate.selectionSet ||
          viewUpdate.focusChanged ||
          syntaxTree(viewUpdate.startState) !== syntaxTree(viewUpdate.state)
        ) {
          this.markdownDecorationSets = buildPapelizMdViewDecorations(viewUpdate.view, wikilinkHandlers)
          this.decorations = this.markdownDecorationSets.mdViewDecorations
        }
      }
    },
    { decorations: (decorationsPlugin) => decorationsPlugin.decorations },
  )
  const papelizMdViewBlockWidgetsField = createPapelizMdViewBlockWidgetsField(wikilinkHandlers, tableCellEditorHost)
  const readMarkdownDecorationSets = (editorView: EditorView) => editorView.plugin(papelizMdViewDecorationsPlugin)?.markdownDecorationSets ?? null
  const readDrawnBlocks = (editorState: EditorState) => readDrawnTableAndDiagramBlocks(editorState.field(papelizMdViewBlockWidgetsField).blockWidgetDecorations)

  return [
    syntaxHighlighting(papelizMdViewHighlightStyle),
    papelizMdViewTheme,
    EditorView.editorAttributes.of({ class: 'papeliz-md-view' }),
    papelizMdViewDecorationsPlugin,
    papelizMdViewBlockWidgetsField,
    isTableCellPresentation ? [] : papelizMdViewTableCellEditorHostFacet.of(tableCellEditorHost),
    EditorView.focusChangeEffect.of((_editorState, isFocusing) => setPapelizMdViewEditorFocused.of(isFocusing)),
    EditorView.atomicRanges.of((editorView) => readMarkdownDecorationSets(editorView)?.atomicMarkdownDecorations ?? Decoration.none),
    // Tables and diagrams are passed over whole by the cursor.
    EditorView.atomicRanges.of((editorView) => readDrawnBlocks(editorView.state)),
    papelizMdViewCursorPastLinePrefixFilter,
    EditorView.inputHandler.of((editorView, insertFrom, insertTo, insertedText) =>
      insertTextBesideDrawnBlock(editorView, readDrawnBlocks(editorView.state), insertFrom, insertTo, insertedText, 'input.type'),
    ),
    // Ahead of the Markdown keymap's own Backspace and Enter, which would show or split hidden marks.
    Prec.highest(
      keymap.of([
        {
          key: 'Backspace',
          run: (editorView) =>
            deleteBesideDrawnBlock(editorView, readDrawnBlocks(editorView.state), true, tableCellEditorHost) ||
            deleteBackwardInPapelizMdView(editorView, readMarkdownDecorationSets(editorView)),
        },
        {
          key: 'Delete',
          run: (editorView) =>
            deleteBesideDrawnBlock(editorView, readDrawnBlocks(editorView.state), false, tableCellEditorHost) ||
            deleteForwardInPapelizMdView(editorView, readMarkdownDecorationSets(editorView)),
        },
        { key: 'Enter', run: insertLineAbovePapelizMdViewHeading },
        { key: 'ArrowLeft', run: (editorView) => moveCursorByShownCharacter(editorView, readMarkdownDecorationSets(editorView), false) },
        { key: 'ArrowRight', run: (editorView) => moveCursorByShownCharacter(editorView, readMarkdownDecorationSets(editorView), true) },
        { key: 'Mod-ArrowLeft', mac: 'Alt-ArrowLeft', run: moveCursorLeftPastPapelizMdViewLinePrefix },
      ]),
    ),
    // Ctrl+Enter opens the `[[wikilink]]` under the cursor, or searches the vault for the `#tag`
    // there; Up and Down step into drawn blocks.
    Prec.high(
      keymap.of([
        {
          // Ctrl+Enter by default; checked against the current Key Binding as the key is pressed.
          any: (editorView, keyboardEvent) => {
            if (!isPapelizKeyBindingPressed(keyboardEvent, 'md-view-wikilink-open')) return false
            const wikilinkTargetNoteName = findWikilinkTargetAtCursor(editorView.state)
            if (wikilinkTargetNoteName !== null) {
              wikilinkHandlers.current.activateWikilinkTarget(wikilinkTargetNoteName)
              return true
            }
            const papelizTagName = findTagNameAtCursor(editorView.state)
            if (papelizTagName === null) return false
            requestPapelizFileExplorerSearch(`#${papelizTagName}`)
            return true
          },
        },
        { key: 'ArrowDown', run: (editorView) => moveCursorIntoRenderedBlock(editorView, papelizMdViewBlockWidgetsField, true, tableCellEditorHost) },
        { key: 'ArrowUp', run: (editorView) => moveCursorIntoRenderedBlock(editorView, papelizMdViewBlockWidgetsField, false, tableCellEditorHost) },
      ]),
    ),
    EditorView.domEventHandlers({
      // Pressing a tag chip leaves the cursor where it was: the click searches instead.
      mousedown: (mouseDownEvent) => {
        if (readClickedPapelizMdViewTagName(mouseDownEvent) === null) return false
        mouseDownEvent.preventDefault()
        return true
      },
      click: (clickEvent) => openPapelizMdViewWebLinkOnModifiedClick(clickEvent) || searchPapelizMdViewTagOnClick(clickEvent),
      copy: (clipboardEvent, editorView) => copyPapelizMdViewSelection(clipboardEvent, editorView, false),
      cut: (clipboardEvent, editorView) => copyPapelizMdViewSelection(clipboardEvent, editorView, true),
      // Formatted text from outside comes in as Markdown; in a table cell a paste stays plain text.
      paste: (clipboardEvent, editorView) => {
        if (editorView.state.readOnly || clipboardEvent.clipboardData === null) return false
        const clipboardHtml = isTableCellPresentation ? '' : clipboardEvent.clipboardData.getData('text/html')
        const convertedMarkdown = clipboardHtml === '' ? null : convertPapelizClipboardHtmlToMarkdown(clipboardHtml)
        const drawnBlocks = readDrawnBlocks(editorView.state)
        if (convertedMarkdown !== null) {
          clipboardEvent.preventDefault()
          insertPastedMarkdownInPapelizMdView(editorView, convertedMarkdown, drawnBlocks)
          return true
        }
        const mainSelection = editorView.state.selection.main
        const clipboardText = clipboardEvent.clipboardData.getData('text/plain')
        if (clipboardText === '' || editorView.state.selection.ranges.length > 1) return false
        if (findHiddenRangeAt(drawnBlocks, mainSelection.from, false) === null && findHiddenRangeAt(drawnBlocks, mainSelection.from, true) === null) return false
        clipboardEvent.preventDefault()
        insertPastedMarkdownInPapelizMdView(editorView, clipboardText.replace(/\r\n?/g, '\n'), drawnBlocks)
        return true
      },
    }),
  ]
}
