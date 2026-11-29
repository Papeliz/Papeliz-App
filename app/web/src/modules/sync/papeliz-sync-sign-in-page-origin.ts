// Where Sync's `/account/` sign-in page lives. The app and the website are on two addresses: the app
// calls Sync's API on its own address, and opens the sign-in page on the website's, which hands the
// sign-in back to the app's address. A local preview gets the local site's address from the launcher
// as `VITE_PAPELIZ_SITE_ORIGIN`; anything else uses the website itself.
export const papelizWebsiteOrigin = 'https://papeliz.com'

// The configured address's origin, when it is an http or https address; otherwise the website's.
export function readPapelizSyncSignInPageOrigin(configuredSiteOrigin: unknown = import.meta.env.VITE_PAPELIZ_SITE_ORIGIN): string {
  if (typeof configuredSiteOrigin !== 'string' || configuredSiteOrigin.trim() === '') return papelizWebsiteOrigin
  try {
    const configuredSiteUrl = new URL(configuredSiteOrigin.trim())
    return configuredSiteUrl.protocol === 'https:' || configuredSiteUrl.protocol === 'http:' ? configuredSiteUrl.origin : papelizWebsiteOrigin
  } catch {
    return papelizWebsiteOrigin
  }
}

// Where Sync's `/api/account/v1/` and `/api/sync/v1/` endpoints live when the app runs on its own
// desktop WebView origin rather than beside the API: `VITE_PAPELIZ_SYNC_SERVICE_ORIGIN` when set to an
// http or https address, otherwise the sign-in page's origin (`https://papeliz.com`, or the local
// preview origin in development).
export function readPapelizSyncServiceOrigin(
  configuredServiceOrigin: unknown = import.meta.env.VITE_PAPELIZ_SYNC_SERVICE_ORIGIN,
  configuredSiteOrigin: unknown = import.meta.env.VITE_PAPELIZ_SITE_ORIGIN,
): string {
  if (typeof configuredServiceOrigin === 'string' && configuredServiceOrigin.trim() !== '') {
    try {
      const configuredServiceUrl = new URL(configuredServiceOrigin.trim())
      if (configuredServiceUrl.protocol === 'https:' || configuredServiceUrl.protocol === 'http:') return configuredServiceUrl.origin
    } catch {
      // Fall back to the sign-in page origin when the override is unusable.
    }
  }
  return readPapelizSyncSignInPageOrigin(configuredSiteOrigin)
}
