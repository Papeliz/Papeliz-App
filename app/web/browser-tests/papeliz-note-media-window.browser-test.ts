import { crc32 } from 'node:zlib'
import { expect, test, type Locator, type Page } from '@playwright/test'

// The Insert row's Media button opens the Media window. Its Image tab takes pictures from this device
// or from https links, in an order dragged in a strip, each with a description, and Add puts them in
// after the right-clicked line, one under another, as one step for Undo. A device picture is saved in
// the vault's Attachments folder only when Add is pressed, without its location and other metadata.

const editableMdView = '.papeliz-md-view .cm-content'
const rightClickedLineText = 'MD View shows the note rendered'
const webPictureUrl = 'https://pictures.example.com/fox.png'
// One blue pixel, a PNG with no metadata.
const onePixelPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

async function openSampleWritingInMdViewNote(page: Page): Promise<void> {
  // The one outside picture is answered here; nothing else leaves this computer.
  await page.context().route('**/*', (route) => {
    const requestUrl = new URL(route.request().url())
    if (requestUrl.hostname === '127.0.0.1' || requestUrl.hostname === 'localhost') return route.continue()
    if (requestUrl.href === webPictureUrl) return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(onePixelPngBase64, 'base64') })
    return route.abort()
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try Sample' }).first().click()
  await page.getByRole('navigation', { name: 'Notes' }).getByText('Writing in MD View', { exact: true }).click()
  await expect(page.locator(`${editableMdView} .cm-line`, { hasText: rightClickedLineText })).toBeVisible()
}

async function openMediaWindow(page: Page): Promise<Locator> {
  await page.locator(`${editableMdView} .cm-line`, { hasText: rightClickedLineText }).click({ button: 'right' })
  const noteMenu = page.getByRole('menu', { name: 'Note actions' })
  await noteMenu.getByRole('group', { name: 'Insert' }).getByRole('menuitem', { name: 'Media' }).click()
  await expect(noteMenu).toHaveCount(0)
  const mediaWindow = page.getByRole('dialog', { name: 'Media' })
  await expect(mediaWindow.getByRole('tab', { name: 'Image' })).toHaveAttribute('aria-selected', 'true')
  return mediaWindow
}

// The note's lines after the right-clicked one, as MD Code shows them, then back to MD View.
async function readNoteLinesAfterRightClickedLine(page: Page, noteLineCount: number): Promise<string[]> {
  const noteViewSwitch = page.getByRole('group', { name: 'Note view' })
  await noteViewSwitch.getByRole('button', { name: 'MD Code' }).click()
  await expect(page.locator('.papeliz-md-view')).toHaveCount(0)
  const noteLines = await page.locator('.cm-content .cm-line').allTextContents()
  await noteViewSwitch.getByRole('button', { name: 'MD View' }).click()
  await expect(page.locator(editableMdView)).toBeVisible()
  const rightClickedLineIndex = noteLines.findIndex((noteLine) => noteLine.includes(rightClickedLineText))
  return noteLines.slice(rightClickedLineIndex + 1, rightClickedLineIndex + 1 + noteLineCount)
}

// Made-up location words, in a text chunk the picture carries until it is saved.
const pictureLocationText = 'Location: 51.5007 N, 0.1246 W'

function buildPngChunk(pngChunkType: string, pngChunkData: Buffer): Buffer {
  const chunkTypeAndData = Buffer.concat([Buffer.from(pngChunkType, 'latin1'), pngChunkData])
  const chunkLengthBytes = Buffer.alloc(4)
  chunkLengthBytes.writeUInt32BE(pngChunkData.length)
  const chunkCrcBytes = Buffer.alloc(4)
  chunkCrcBytes.writeUInt32BE(crc32(chunkTypeAndData))
  return Buffer.concat([chunkLengthBytes, chunkTypeAndData, chunkCrcBytes])
}

// The one-pixel PNG, with a text chunk holding a location after its header when asked.
function pictureFile(pictureFileName: string, { withLocation = false } = {}) {
  const onePixelPngBytes = Buffer.from(onePixelPngBase64, 'base64')
  const pngHeaderEndOffset = 8 + 25
  const pictureBytes = withLocation
    ? Buffer.concat([onePixelPngBytes.subarray(0, pngHeaderEndOffset), buildPngChunk('tEXt', Buffer.from(`Comment\0${pictureLocationText}`, 'latin1')), onePixelPngBytes.subarray(pngHeaderEndOffset)])
    : onePixelPngBytes
  return { name: pictureFileName, mimeType: 'image/png', buffer: pictureBytes }
}

test('Media, Image: pictures from this device go in, in the order dragged, with their descriptions, as one Undo step', async ({ page }) => {
  await openSampleWritingInMdViewNote(page)
  const linesBefore = await readNoteLinesAfterRightClickedLine(page, 4)
  const mediaWindow = await openMediaWindow(page)
  await expect(mediaWindow.getByRole('button', { name: 'Add Pictures' })).toBeDisabled()

  const fileChooserPromise = page.waitForEvent('filechooser')
  await mediaWindow.getByRole('button', { name: 'Choose Pictures' }).click()
  await (await fileChooserPromise).setFiles([pictureFile('garden.png'), pictureFile('forest.png'), pictureFile('coast.png', { withLocation: true })])
  const pictureStrip = mediaWindow.getByRole('list', { name: 'Pictures, in order' })
  await expect(pictureStrip.getByRole('button', { name: /^Picture \d of 3/ })).toHaveCount(3)
  await expect(pictureStrip.getByRole('button', { name: /^Picture/ }).first()).toHaveAccessibleName('Picture 1 of 3: garden.png')

  // The coast dragged to the front; it is picked, so its description shows.
  await pictureStrip.getByRole('button', { name: 'Picture 3 of 3: coast.png' }).dragTo(pictureStrip.getByRole('button', { name: 'Picture 1 of 3: garden.png' }))
  await expect(pictureStrip.getByRole('button', { name: 'Picture 1 of 3: coast.png' })).toHaveAttribute('aria-pressed', 'true')
  await mediaWindow.getByRole('textbox', { name: 'Description of picture 1' }).fill('The coast at dusk')

  // Alt+← moves the forest before the garden; the × takes the garden out.
  await pictureStrip.getByRole('button', { name: 'Picture 3 of 3: forest.png' }).focus()
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(pictureStrip.getByRole('button', { name: 'Picture 2 of 3: forest.png' })).toBeFocused()
  await pictureStrip.getByRole('button', { name: 'Remove picture 3' }).click()
  await expect(pictureStrip.getByRole('button', { name: /^Picture \d of 2/ })).toHaveCount(2)

  await mediaWindow.getByRole('button', { name: 'Add 2 Pictures' }).click()
  await expect(mediaWindow).toHaveCount(0)
  const addedLines = await readNoteLinesAfterRightClickedLine(page, 5)
  expect(addedLines[0]).toBe('')
  expect(addedLines[1]).toMatch(/^!\[The coast at dusk\]\(\.\.\/Attachments\/picture-\d{4}-\d{2}-\d{2}-\d{4}-the-coast-at-dusk\.png\)$/)
  expect(addedLines[2]).toBe('')
  expect(addedLines[3]).toMatch(/^!\[\]\(\.\.\/Attachments\/picture-\d{4}-\d{2}-\d{2}-\d{4}-forest\.png\)$/)
  expect(addedLines[4]).toBe('')

  // The saved pictures show in MD View, from the vault.
  const shownCoastPicture = page.locator(`${editableMdView} img[alt="The coast at dusk"]`)
  await expect(shownCoastPicture).toHaveAttribute('src', /^blob:/)
  await expect.poll(() => shownCoastPicture.evaluate((pictureElement: HTMLImageElement) => pictureElement.complete && pictureElement.naturalWidth > 0)).toBe(true)
  await expect(page.getByRole('navigation', { name: 'Notes' }).getByText('Attachments', { exact: true })).toBeVisible()
  // The saved coast picture no longer carries its location.
  const savedCoastPictureText = await shownCoastPicture.evaluate(async (pictureElement: HTMLImageElement) => {
    const savedPictureBytes = new Uint8Array(await (await fetch(pictureElement.src)).arrayBuffer())
    return String.fromCharCode(...savedPictureBytes)
  })
  expect(savedCoastPictureText).toContain('IDAT')
  expect(savedCoastPictureText).not.toContain(pictureLocationText)
  expect(savedCoastPictureText).not.toContain('tEXt')

  // One Undo takes both pictures out.
  await page.locator(editableMdView).click()
  await page.keyboard.press('ControlOrMeta+z')
  expect(await readNoteLinesAfterRightClickedLine(page, 4)).toEqual(linesBefore)
})

test('Media, Image: a picture link goes in; a video link is turned away; a link pasted in Embed moves to Image; Cancel adds nothing', async ({ page }) => {
  await openSampleWritingInMdViewNote(page)
  const linesBefore = await readNoteLinesAfterRightClickedLine(page, 4)
  let mediaWindow = await openMediaWindow(page)

  await mediaWindow.getByRole('radio', { name: 'A Link' }).click()
  const pictureLinkField = mediaWindow.getByRole('textbox', { name: 'Link to a picture' })
  await expect(pictureLinkField).toBeFocused()
  await pictureLinkField.fill('https://youtu.be/dQw4w9WgXcQ')
  await pictureLinkField.press('Enter')
  await expect(mediaWindow.getByText('That’s a video link. Adding videos from here comes in a later update.')).toBeVisible()
  await expect(mediaWindow.getByRole('list', { name: 'Pictures, in order' })).toHaveCount(0)

  await pictureLinkField.fill(webPictureUrl)
  await pictureLinkField.press('Enter')
  await expect(pictureLinkField).toHaveValue('')
  await expect(mediaWindow.getByRole('button', { name: 'Picture 1 of 1: fox.png' })).toBeVisible()
  await mediaWindow.getByRole('button', { name: 'Cancel' }).click()
  await expect(mediaWindow).toHaveCount(0)
  expect(await readNoteLinesAfterRightClickedLine(page, 4)).toEqual(linesBefore)

  // A picture link pasted while Embed shows moves the window to Image.
  mediaWindow = await openMediaWindow(page)
  await mediaWindow.getByRole('tab', { name: 'Embed' }).click()
  await expect(mediaWindow.getByRole('button', { name: 'Embed' })).toBeDisabled()
  await mediaWindow.getByRole('tab', { name: 'Embed' }).evaluate((embedTabElement, pastedPictureLink) => {
    const pastedClipboard = new DataTransfer()
    pastedClipboard.setData('text/plain', pastedPictureLink)
    embedTabElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: pastedClipboard, bubbles: true, cancelable: true }))
  }, webPictureUrl)
  await expect(mediaWindow.getByRole('tab', { name: 'Image' })).toHaveAttribute('aria-selected', 'true')
  await expect(mediaWindow.getByText('You pasted a picture link, so the window moved to Image.')).toBeVisible()
  await mediaWindow.getByRole('textbox', { name: 'Description of picture 1' }).fill('A red fox')
  await mediaWindow.getByRole('button', { name: 'Add Picture' }).click()
  await expect(mediaWindow).toHaveCount(0)
  expect(await readNoteLinesAfterRightClickedLine(page, 3)).toEqual(['', `![A red fox](${webPictureUrl})`, ''])
  await expect(page.locator(`${editableMdView} img[alt="A red fox"]`)).toHaveAttribute('src', webPictureUrl)
})
