import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'

// What people call the place a browser vault is kept. On the web it is Browser Storage. Papeliz for Android and iOS
// keeps the same vault in its own web view's storage, inside the app on the phone, which the phone removes with the
// app: there it is App Storage, as the phone's own vaults are, and no word about it names a browser.
export const papelizBrowserVaultStorageDisplayName = isPapelizMobileApp ? 'App Storage' : 'Browser Storage'
