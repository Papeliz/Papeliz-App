// The web app's own release version, for its new-version notice. A page can't read the release version files on GitHub
// (GitHub sends them with no cross-site header), so the web build carries a version file of its own, served from its
// own address:
// - the running build's version as import.meta.env.VITE_PAPELIZ_WEB_APP_RELEASE_VERSION;
// - papeliz-web-app-version.json, {"web": "<version>"}, written into the build and served by the dev server, so a
//   page that's open learns when a newer version has been deployed. The dev server always serves its own version, so
//   development never shows the notice.
// The version is the one every copy ships, Papeliz for Windows' (app/desktop/tauri.conf.json). The desktop and mobile
// builds carry the file too, and never read it: they read their channel's file on GitHub through their native side.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const papelizWebAppVersionFileName = 'papeliz-web-app-version.json'

const papelizReleaseVersionSourceFilePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'app', 'desktop', 'tauri.conf.json')

export function readPapelizWebAppReleaseVersion() {
  const releaseVersionSourceContents = JSON.parse(readFileSync(papelizReleaseVersionSourceFilePath, 'utf8'))
  const papelizReleaseVersion = releaseVersionSourceContents.version
  if (typeof papelizReleaseVersion !== 'string' || papelizReleaseVersion.length === 0) {
    throw new Error(`${papelizReleaseVersionSourceFilePath} has no version for the web app's version file.`)
  }
  return papelizReleaseVersion
}

export function papelizWebAppVersionPlugin() {
  const papelizWebAppReleaseVersion = readPapelizWebAppReleaseVersion()
  const papelizWebAppVersionFileText = `${JSON.stringify({ web: papelizWebAppReleaseVersion })}\n`
  return {
    name: 'papeliz-web-app-version',
    config() {
      return { define: { 'import.meta.env.VITE_PAPELIZ_WEB_APP_RELEASE_VERSION': JSON.stringify(papelizWebAppReleaseVersion) } }
    },
    configureServer(papelizWebappDevServer) {
      papelizWebappDevServer.middlewares.use((webappDevRequest, webappDevResponse, nextWebappDevMiddleware) => {
        const requestedPath = (webappDevRequest.url ?? '').split('?')[0]
        if (requestedPath !== `/${papelizWebAppVersionFileName}`) {
          nextWebappDevMiddleware()
          return
        }
        webappDevResponse.setHeader('Content-Type', 'application/json; charset=utf-8')
        webappDevResponse.setHeader('Cache-Control', 'no-cache')
        webappDevResponse.end(papelizWebAppVersionFileText)
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: papelizWebAppVersionFileName, source: papelizWebAppVersionFileText })
    },
  }
}
