// Renders the Microsoft Store listing's logos into branding/microsoft-store/logos/:
// - the 1:1 box art (2160 x 2160) and the app tile icons (300, 150 and 71 px): the app tile from branding/logo/svg/
//   filled edge to edge, as the store rounds or crops it itself, the mark placed as in the full-bleed logo PNGs;
// - the 9:16 poster art (1440 x 2160): the white app tile, the Papeliz name and the social banner's line, in white on
//   the Papeliz blue, in the social banner's style and its Figtree font.
// Run from the repository root, with `app/web` installed (Playwright, and the Figtree font the app and the social
// banner use) and Edge on the machine:
//   node branding/microsoft-store/source/papeliz-microsoft-store-logos-render.mjs
// Then strip the new pictures with build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs.
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const repositoryRoot = process.cwd()
const storeLogoFolder = path.join(repositoryRoot, 'branding', 'microsoft-store', 'logos')
const logoSvgFolder = path.join(repositoryRoot, 'branding', 'logo', 'svg')
const appTileSvgText = readFileSync(path.join(logoSvgFolder, 'papeliz-logo-scroll-spark-traced-app-tile.svg'), 'utf8')
const appTileOnBlueSvgText = readFileSync(path.join(logoSvgFolder, 'papeliz-logo-scroll-spark-traced-app-tile-on-blue.svg'), 'utf8')
const figtreeFontFolder = path.join(repositoryRoot, 'app', 'web', 'node_modules', '@fontsource', 'figtree', 'files')
const webAppRequire = createRequire(path.join(repositoryRoot, 'app', 'web', 'package.json'))

const appTileSvgSizeText = 'width="28" height="28" viewBox="0 0 28 28"'
const appTileRoundedRectText = '<rect x="1" y="1" width="26" height="26" rx="6"'
const papelizBlue = '#0064d4'

function replaceAppTileSvgText(appTileSvg, appTileSvgOldText, appTileSvgNewText) {
  if (!appTileSvg.includes(appTileSvgOldText)) throw new Error(`The app tile SVG no longer contains: ${appTileSvgOldText}`)
  return appTileSvg.replace(appTileSvgOldText, appTileSvgNewText)
}

function sizeAppTileSvg(appTileSvg, appTilePixelSize) {
  return replaceAppTileSvgText(appTileSvg, appTileSvgSizeText, `width="${appTilePixelSize}" height="${appTilePixelSize}" viewBox="0 0 28 28"`)
}

// The whole 28 grid filled square, so the mark keeps the size and place it has in the full-bleed logo PNGs.
const fullBleedAppTileSvgText = replaceAppTileSvgText(appTileSvgText, appTileRoundedRectText, '<rect x="0" y="0" width="28" height="28"')

// The font is embedded in the page, since a page set from text can't load local font files.
const figtreeFontFaces = [400, 700]
  .map((figtreeFontWeight) => {
    const figtreeFontBytes = readFileSync(path.join(figtreeFontFolder, `figtree-latin-${figtreeFontWeight}-normal.woff2`))
    return `@font-face{font-family:Figtree;font-weight:${figtreeFontWeight};src:url(data:font/woff2;base64,${figtreeFontBytes.toString('base64')}) format('woff2')}`
  })
  .join('')

function createFullBleedAppTilePage(storeLogoPixelSize) {
  return `<!doctype html><html><head><style>html,body{margin:0;background:transparent}svg{display:block}</style></head><body>${sizeAppTileSvg(fullBleedAppTileSvgText, storeLogoPixelSize)}</body></html>`
}

// The social banner's lockup stood upright for a 1440 x 2160 poster: the tile over the name and the line, centred a
// little above the middle, so a crop to a square or a wide strip still keeps all three.
function createPosterArtPage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    ${figtreeFontFaces}
    html,body{margin:0}
    .papeliz-store-poster-art{width:1440px;height:2160px;box-sizing:border-box;background:${papelizBlue};color:#fff;font-family:Figtree,sans-serif;
      -webkit-font-smoothing:antialiased;display:flex;flex-direction:column;align-items:center;justify-content:center;padding-bottom:120px}
    .papeliz-store-poster-art svg{display:block;flex:none;filter:drop-shadow(0 28px 56px rgb(0 20 60 / 0.25))}
    .papeliz-store-poster-art-name{margin-top:72px;font-size:236px;font-weight:700;letter-spacing:-0.03em;line-height:1}
    .papeliz-store-poster-art-line{margin-top:40px;font-size:84px;font-weight:400;letter-spacing:-0.01em;line-height:1.2;color:#cfe0ff}
  </style></head><body>
    <div class="papeliz-store-poster-art">
      ${sizeAppTileSvg(appTileOnBlueSvgText, 600)}
      <div class="papeliz-store-poster-art-name">Papeliz</div>
      <div class="papeliz-store-poster-art-line">Making Notes Simple.</div>
    </div></body></html>`
}

const storeAppTileIconPixelSizes = [300, 150, 71]

async function renderStoreLogos() {
  mkdirSync(storeLogoFolder, { recursive: true })
  const { chromium } = webAppRequire('@playwright/test')
  const edgeBrowser = await chromium.launch({ channel: 'msedge', headless: true })
  const renderedStoreLogoPaths = []
  const renderStoreLogoPage = async (storeLogoFileName, storeLogoPageHtml, storeLogoWidth, storeLogoHeight) => {
    const storeLogoTab = await edgeBrowser.newPage({ viewport: { width: storeLogoWidth, height: storeLogoHeight }, deviceScaleFactor: 1 })
    await storeLogoTab.setContent(storeLogoPageHtml, { waitUntil: 'load' })
    await storeLogoTab.evaluate(() => document.fonts.ready)
    const storeLogoPath = path.join(storeLogoFolder, storeLogoFileName)
    await storeLogoTab.screenshot({ path: storeLogoPath })
    await storeLogoTab.close()
    renderedStoreLogoPaths.push(storeLogoPath)
  }
  try {
    await renderStoreLogoPage('papeliz-microsoft-store-box-art-2160.png', createFullBleedAppTilePage(2160), 2160, 2160)
    for (const storeAppTileIconPixelSize of storeAppTileIconPixelSizes) {
      await renderStoreLogoPage(
        `papeliz-microsoft-store-app-tile-icon-${storeAppTileIconPixelSize}.png`,
        createFullBleedAppTilePage(storeAppTileIconPixelSize),
        storeAppTileIconPixelSize,
        storeAppTileIconPixelSize,
      )
    }
    await renderStoreLogoPage('papeliz-microsoft-store-poster-art-1440x2160.png', createPosterArtPage(), 1440, 2160)
  } finally {
    await edgeBrowser.close()
  }
  return renderedStoreLogoPaths
}

for (const renderedStoreLogoPath of await renderStoreLogos()) console.log(path.relative(repositoryRoot, renderedStoreLogoPath))
