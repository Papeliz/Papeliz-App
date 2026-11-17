// Renders the checkout branding pictures from the Papeliz app tile: the store logo (52 px, and 156 px for sharp
// screens) and the storefront banner (1920 x 400). Run from the repository root, with `app/web` and `site/main`
// installed (Playwright and the Figtree font) and Edge on the machine:
//   node branding/checkout/source/papeliz-checkout-branding-render.cjs
// Then strip the new pictures with build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs.
const path = require('node:path')
const fs = require('node:fs')

const repositoryRoot = process.cwd()
const { chromium } = require(require.resolve('@playwright/test', { paths: [path.join(repositoryRoot, 'app/web')] }))
const checkoutBrandingFolder = path.join(repositoryRoot, 'branding', 'checkout')
const appTileSvgText = fs.readFileSync(path.join(repositoryRoot, 'branding/logo/svg/papeliz-logo-scroll-spark-traced-app-tile.svg'), 'utf8')
const figtreeFontFolder = path.join(repositoryRoot, 'site/main/node_modules/@fontsource/figtree/files')

// The font is embedded in the page, since a page set from text can't load local font files.
const figtreeFontFaces = [500, 700]
  .map((figtreeFontWeight) => {
    const figtreeFontBytes = fs.readFileSync(path.join(figtreeFontFolder, `figtree-latin-${figtreeFontWeight}-normal.woff2`))
    return `@font-face{font-family:Figtree;font-weight:${figtreeFontWeight};src:url(data:font/woff2;base64,${figtreeFontBytes.toString('base64')}) format('woff2')}`
  })
  .join('')

// The tile's viewBox is 28 with a 1 px margin; the logo fills its square.
function sizeAppTile(appTileSize) {
  return appTileSvgText.replace('width="28" height="28" viewBox="0 0 28 28"', `width="${appTileSize}" height="${appTileSize}" viewBox="1 1 26 26"`)
}

function createStoreLogoPage(storeLogoSize) {
  return `<!doctype html><html><head><style>html,body{margin:0;background:transparent}</style></head><body>${sizeAppTile(storeLogoSize)}</body></html>`
}

// The Papeliz blue of the social banner, with the tile, the name and one line, centred so a narrow crop keeps them.
function createStoreBannerPage() {
  return `<!doctype html><html><head><style>
    ${figtreeFontFaces}
    html,body{margin:0}
    .papeliz-checkout-banner{width:1920px;height:400px;box-sizing:border-box;background:#0064d4;display:flex;align-items:center;
      justify-content:center;gap:40px;font-family:Figtree,sans-serif;color:#fff}
    .papeliz-checkout-banner-tile{flex:none;border-radius:26px;box-shadow:0 0 0 2px rgba(255,255,255,.22)}
    .papeliz-checkout-banner-name{font-size:84px;font-weight:700;letter-spacing:-1.5px;line-height:1}
    .papeliz-checkout-banner-line{font-size:34px;font-weight:500;color:#e6effb;margin-top:18px;line-height:1.2}
  </style></head><body>
    <div class="papeliz-checkout-banner">
      <div class="papeliz-checkout-banner-tile">${sizeAppTile(112)}</div>
      <div><div class="papeliz-checkout-banner-name">Papeliz Sync</div>
      <div class="papeliz-checkout-banner-line">Sync your Papeliz vaults across your devices</div></div>
    </div></body></html>`
}

;(async () => {
  const edgeBrowser = await chromium.launch({ channel: 'msedge' })
  try {
    for (const storeLogoSize of [52, 156]) {
      const storeLogoTab = await edgeBrowser.newPage({ viewport: { width: storeLogoSize, height: storeLogoSize }, deviceScaleFactor: 1 })
      await storeLogoTab.setContent(createStoreLogoPage(storeLogoSize))
      await storeLogoTab.screenshot({ path: path.join(checkoutBrandingFolder, `papeliz-checkout-store-logo-${storeLogoSize}.png`), omitBackground: true })
      await storeLogoTab.close()
    }
    const storeBannerTab = await edgeBrowser.newPage({ viewport: { width: 1920, height: 400 }, deviceScaleFactor: 1 })
    await storeBannerTab.setContent(createStoreBannerPage(), { waitUntil: 'load' })
    await storeBannerTab.evaluate(() => document.fonts.ready)
    await storeBannerTab.screenshot({ path: path.join(checkoutBrandingFolder, 'papeliz-checkout-store-banner-1920x400.png') })
    await storeBannerTab.close()
  } finally {
    await edgeBrowser.close()
  }
})()
