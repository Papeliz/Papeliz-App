import { isPapelizDesktopApp } from 'virtual:papeliz-desktop-platform-availability'
import { isPapelizMobileApp } from 'virtual:papeliz-mobile-platform-availability'

// Where the assistant's calls start, in its own words: this browser on the web, this computer in the desktop app, this
// phone in the phone app. A call goes from there straight to the provider picked, with the person's own key.
export const papelizAssistantCallsFromPlaceName = isPapelizDesktopApp ? 'this computer' : isPapelizMobileApp ? 'this phone' : 'this browser'
