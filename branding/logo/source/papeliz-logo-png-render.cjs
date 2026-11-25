// Renders the Papeliz logo as large square PNGs from the app tile, at 512 and 1080 px: the rounded tile with clear
// corners, and the tile filled edge to edge for places that round or crop the picture themselves. Run from the
// repository root, with `app/web` installed (Playwright) and Edge on the machine:
//   node branding/logo/source/papeliz-logo-png-render.cjs
// Then strip the new pictures with build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs.
const path = require('node:path')
const fs = require('node:fs')

const repositoryRoot = process.cwd()
const logoPngFolder = path.join(repositoryRoot, 'branding', 'logo', 'png')
const appTileSvgText = fs.readFileSync(path.join(repositoryRoot, 'branding/logo/svg/papeliz-logo-scroll-spark-traced-app-tile.svg'), 'utf8')
const logoPngSizes = [512, 1080]

const appTileSvgSizeText = 'width="28" height="28" viewBox="0 0 28 28"'
const appTileRoundedRectText = '<rect x="1" y="1" width="26" height="26" rx="6"'

function replaceAppTileSvgText(appTileSvg, appTileSvgOldText, appTileSvgNewText) {
  if (!appTileSvg.includes(appTileSvgOldText)) {
    throw new Error(`The app tile SVG no longer contains: ${appTileSvgOldText}`)
  }
  return appTileSvg.replace(appTileSvgOldText, appTileSvgNewText)
}

function sizeAppTileSvg(appTileSvg, logoPngViewBox, logoPngSize) {
  return replaceAppTileSvgText(appTileSvg, appTileSvgSizeText, `width="${logoPngSize}" height="${logoPngSize}" viewBox="${logoPngViewBox}"`)
}

// The full-bleed tile is the whole 28 grid filled square, as in the 180 px home-screen PNG, so the mark keeps the
// same size and place as there.
function createFullBleedAppTileSvg() {
  return replaceAppTileSvgText(appTileSvgText, appTileRoundedRectText, '<rect x="0" y="0" width="28" height="28"')
}

function createLogoPngPage(appTileSvg, logoPngViewBox, logoPngSize) {
  return `<!doctype html><html><head><style>html,body{margin:0;background:transparent}svg{display:block}</style></head><body>${sizeAppTileSvg(appTileSvg, logoPngViewBox, logoPngSize)}</body></html>`
}

// The rounded tile sits on the 28 grid with a 1 unit margin; its viewBox drops the margin so the tile fills its
// square, as the checkout's store logo does.
const logoPngKinds = [
  { logoPngFileNameStem: 'papeliz-logo-scroll-spark-app-tile', logoPngAppTileSvg: appTileSvgText, logoPngViewBox: '1 1 26 26' },
  { logoPngFileNameStem: 'papeliz-logo-scroll-spark-app-tile-full-bleed', logoPngAppTileSvg: createFullBleedAppTileSvg(), logoPngViewBox: '0 0 28 28' },
]

async function renderLogoPngs(logoPngOutputFolder = logoPngFolder, renderedLogoPngSizes = logoPngSizes) {
  const { chromium } = require(require.resolve('@playwright/test', { paths: [path.join(repositoryRoot, 'app/web')] }))
  const edgeBrowser = await chromium.launch({ channel: 'msedge', headless: true })
  const renderedLogoPngPaths = []
  try {
    for (const { logoPngFileNameStem, logoPngAppTileSvg, logoPngViewBox } of logoPngKinds) {
      for (const logoPngSize of renderedLogoPngSizes) {
        const logoPngTab = await edgeBrowser.newPage({ viewport: { width: logoPngSize, height: logoPngSize }, deviceScaleFactor: 1 })
        await logoPngTab.setContent(createLogoPngPage(logoPngAppTileSvg, logoPngViewBox, logoPngSize))
        const logoPngPath = path.join(logoPngOutputFolder, `${logoPngFileNameStem}-${logoPngSize}.png`)
        await logoPngTab.screenshot({ path: logoPngPath, omitBackground: true })
        await logoPngTab.close()
        renderedLogoPngPaths.push(logoPngPath)
      }
    }
  } finally {
    await edgeBrowser.close()
  }
  return renderedLogoPngPaths
}

module.exports = { renderLogoPngs }

if (require.main === module) {
  renderLogoPngs().then((renderedLogoPngPaths) => {
    for (const renderedLogoPngPath of renderedLogoPngPaths) console.log(path.relative(repositoryRoot, renderedLogoPngPath))
  })
}
