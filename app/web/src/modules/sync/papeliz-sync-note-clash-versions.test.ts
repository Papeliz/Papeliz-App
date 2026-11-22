import { describe, expect, it } from 'vitest'
import {
  buildPapelizSyncKeptNoteClashText,
  findPapelizSyncNewestNoteClashVersion,
  findPapelizSyncNoteClashVersionPlaces,
  type PapelizSyncNoteClashVersionForKeeping,
} from './papeliz-sync-note-clash-versions'

const baseNoteText = '# Welcome\nPlans for the launch:\n- Invite the first testers\n- Launch the beta.\n- Write the notes.\n- Tidy the site.\n'

function noteClashVersion(papelizSyncNoteClashVersionId: string, syncNoteClashVersionMadeAt: number, syncNoteClashVersionText: string): PapelizSyncNoteClashVersionForKeeping {
  return { papelizSyncNoteClashVersionId, syncNoteClashVersionMadeAt, syncNoteClashVersionText }
}

describe('Keep on several versions', () => {
  it('gives the kept version exactly when the versions differ only where they overlap', () => {
    const noteClashVersions = [
      noteClashVersion('phone', 3, baseNoteText.replace('Launch the beta.', 'Launch the beta in the second week.')),
      noteClashVersion('this-device', 2, baseNoteText.replace('Launch the beta.', 'Launch the beta after the security review.')),
      noteClashVersion('work-laptop', 1, baseNoteText.replace('Launch the beta.', 'Launch the beta next month.')),
    ]
    for (const keptVersion of noteClashVersions) {
      expect(buildPapelizSyncKeptNoteClashText(baseNoteText, noteClashVersions, keptVersion.papelizSyncNoteClashVersionId)).toBe(keptVersion.syncNoteClashVersionText)
    }
  })

  it('combines the changes that do not overlap, whichever version is kept', () => {
    const noteClashVersions = [
      noteClashVersion('phone', 3, baseNoteText.replace('Launch the beta.', 'Launch the beta in the second week.').replace('Invite the first testers', 'Invite the first 20 testers')),
      noteClashVersion('this-device', 2, baseNoteText.replace('Launch the beta.', 'Launch the beta after the security review.').replace('Tidy the site.', 'Tidy the site and the docs.')),
      noteClashVersion('work-laptop', 1, baseNoteText.replace('Launch the beta.', 'Launch the beta next month.')),
    ]
    expect(buildPapelizSyncKeptNoteClashText(baseNoteText, noteClashVersions, 'work-laptop')).toBe(
      '# Welcome\nPlans for the launch:\n- Invite the first 20 testers\n- Launch the beta next month.\n- Write the notes.\n- Tidy the site and the docs.\n',
    )
  })

  it('gives a place the kept version is not part of to the newest of the others', () => {
    const noteClashVersions = [
      noteClashVersion('phone', 3, baseNoteText.replace('Write the notes.', 'Write the release notes.')),
      noteClashVersion('tablet', 2, baseNoteText.replace('Write the notes.', 'Write the short notes.')),
      noteClashVersion('work-laptop', 1, baseNoteText.replace('Tidy the site.', 'Tidy the site today.')),
    ]
    const keptNoteText = buildPapelizSyncKeptNoteClashText(baseNoteText, noteClashVersions, 'work-laptop')
    expect(keptNoteText).toContain('Tidy the site today.')
    expect(keptNoteText).toContain('Write the release notes.')
    expect(keptNoteText).not.toContain('short notes')
  })

  it('gives the same text whatever order the versions come in', () => {
    const noteClashVersions = [
      noteClashVersion('phone', 3, baseNoteText.replace('Launch the beta.', 'Launch the beta in the second week.')),
      noteClashVersion('this-device', 2, baseNoteText.replace('Launch the beta.', 'Launch the beta after the security review.').replace('Tidy the site.', 'Tidy the site and the docs.')),
      noteClashVersion('work-laptop', 1, baseNoteText.replace('Launch the beta.', 'Launch the beta next month.')),
    ]
    const reorderedVersions = [noteClashVersions[2]!, noteClashVersions[0]!, noteClashVersions[1]!]
    expect(buildPapelizSyncKeptNoteClashText(baseNoteText, reorderedVersions, 'phone')).toBe(buildPapelizSyncKeptNoteClashText(baseNoteText, noteClashVersions, 'phone'))
  })

  it('keeps nothing for a version that is not there', () => {
    expect(buildPapelizSyncKeptNoteClashText(baseNoteText, [noteClashVersion('phone', 1, baseNoteText)], 'tablet')).toBeNull()
  })
})

describe('the newest version', () => {
  it('is the latest made, then the lowest version ID on a tie', () => {
    expect(findPapelizSyncNewestNoteClashVersion([noteClashVersion('b', 5, ''), noteClashVersion('a', 9, ''), noteClashVersion('c', 9, '')])?.papelizSyncNoteClashVersionId).toBe('a')
    expect(findPapelizSyncNewestNoteClashVersion([])).toBeNull()
  })
})

describe("each version's first place", () => {
  it('names the line where it differs, as the note reads with it kept', () => {
    const noteClashVersions = [
      noteClashVersion('phone', 3, baseNoteText.replace('Launch the beta.', 'Launch the beta in the second week.')),
      noteClashVersion('this-device', 2, baseNoteText.replace('Launch the beta.', 'Launch the beta after the security review.')),
      noteClashVersion('work-laptop', 1, baseNoteText.replace('Launch the beta.', 'Launch the beta next month.')),
    ]
    expect(findPapelizSyncNoteClashVersionPlaces(baseNoteText, noteClashVersions)).toEqual([
      { papelizSyncNoteClashVersionId: 'phone', syncNoteClashPlaceLineNumber: 4, syncNoteClashPlaceLineText: '- Launch the beta in the second week.', syncNoteClashMorePlaceCount: 0 },
      { papelizSyncNoteClashVersionId: 'this-device', syncNoteClashPlaceLineNumber: 4, syncNoteClashPlaceLineText: '- Launch the beta after the security review.', syncNoteClashMorePlaceCount: 0 },
      { papelizSyncNoteClashVersionId: 'work-laptop', syncNoteClashPlaceLineNumber: 4, syncNoteClashPlaceLineText: '- Launch the beta next month.', syncNoteClashMorePlaceCount: 0 },
    ])
  })

  it('counts the other places, and says when the version removed the lines', () => {
    const noteClashVersions = [
      noteClashVersion('phone', 2, baseNoteText.replace('- Launch the beta.\n', '').replace('Tidy the site.', 'Tidy the blog.')),
      noteClashVersion('tablet', 1, baseNoteText.replace('Launch the beta.', 'Launch the beta soon.').replace('Tidy the site.', 'Tidy the shop.')),
    ]
    expect(findPapelizSyncNoteClashVersionPlaces(baseNoteText, noteClashVersions)).toEqual([
      { papelizSyncNoteClashVersionId: 'phone', syncNoteClashPlaceLineNumber: 4, syncNoteClashPlaceLineText: null, syncNoteClashMorePlaceCount: 1 },
      { papelizSyncNoteClashVersionId: 'tablet', syncNoteClashPlaceLineNumber: 4, syncNoteClashPlaceLineText: '- Launch the beta soon.', syncNoteClashMorePlaceCount: 1 },
    ])
  })
})
