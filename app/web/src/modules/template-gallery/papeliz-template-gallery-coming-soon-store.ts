import { create } from 'zustand'

// What needs the Templates Worker, while it is switched off (papeliz-template-gallery-worker-switch.ts). Each looks like
// any other action and stays pressable; a press shows, in place of the Templates panel's content, that it's coming.
export type PapelizTemplateGalleryComingSoonFeature = 'recheck' | 'votes' | 'report' | 'submit'

interface PapelizTemplateGalleryComingSoonState {
  // The feature whose press is being explained in the panel, or null when the panel shows its own content.
  shownTemplateGalleryComingSoonFeature: PapelizTemplateGalleryComingSoonFeature | null
}

export const usePapelizTemplateGalleryComingSoonStore = create<PapelizTemplateGalleryComingSoonState>(() => ({
  shownTemplateGalleryComingSoonFeature: null,
}))

export function showPapelizTemplateGalleryComingSoon(templateGalleryComingSoonFeature: PapelizTemplateGalleryComingSoonFeature) {
  usePapelizTemplateGalleryComingSoonStore.setState({ shownTemplateGalleryComingSoonFeature: templateGalleryComingSoonFeature })
}

export function closePapelizTemplateGalleryComingSoon() {
  usePapelizTemplateGalleryComingSoonStore.setState({ shownTemplateGalleryComingSoonFeature: null })
}

interface PapelizTemplateGalleryComingSoonWords {
  templateGalleryComingSoonTitle: string
  templateGalleryComingSoonLine: string
}

export function describePapelizTemplateGalleryComingSoon(templateGalleryComingSoonFeature: PapelizTemplateGalleryComingSoonFeature): PapelizTemplateGalleryComingSoonWords {
  switch (templateGalleryComingSoonFeature) {
    case 'recheck':
      return {
        templateGalleryComingSoonTitle: 'Recheck Is Coming Soon',
        templateGalleryComingSoonLine: 'Recheck needs the Templates server, which opens later. Until then, a template stays on the commit the gallery checked.',
      }
    case 'votes':
      return {
        templateGalleryComingSoonTitle: 'Votes Are Coming Soon',
        templateGalleryComingSoonLine: 'Votes open with the Templates server, with a free Papeliz account.',
      }
    case 'report':
      return {
        templateGalleryComingSoonTitle: 'Report Is Coming Soon',
        templateGalleryComingSoonLine: 'Reporting a template opens with the Templates server, with a free Papeliz account.',
      }
    case 'submit':
      return {
        templateGalleryComingSoonTitle: 'Submit Is Coming Soon',
        templateGalleryComingSoonLine: 'Submitting opens with the Templates server. A repository whose checks all pass is ready for it.',
      }
  }
}
