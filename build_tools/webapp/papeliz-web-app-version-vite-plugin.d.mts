import type { Plugin } from 'vite'

// The web app's own release version and its version file (papeliz-web-app-version-vite-plugin.mjs).
export declare const papelizWebAppVersionFileName: 'papeliz-web-app-version.json'
export declare function readPapelizWebAppReleaseVersion(): string
export declare function papelizWebAppVersionPlugin(): Plugin
