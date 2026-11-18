import type { Plugin } from 'vite'

// The webapp's `virtual:papeliz-sync-engine` module (papeliz-sync-engine-vite-plugin.mjs).
export declare function papelizSyncEnginePlugin(): Plugin

// The dev server's switch to the real engine against the local Workers (`webapp start sync-local`).
export declare const papelizSyncLocalWorkersOriginVariableName: 'PAPELIZ_WEBAPP_DEV_SYNC_LOCAL_WORKERS_ORIGIN'
// The local site's address, which the app opens its sign-in page on.
export declare const papelizWebappSiteOriginVariableName: 'VITE_PAPELIZ_SITE_ORIGIN'
