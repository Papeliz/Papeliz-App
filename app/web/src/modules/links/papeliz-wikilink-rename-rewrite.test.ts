import { describe, expect, it } from 'vitest'
import { rewritePapelizVaultNoteWikilinksForRenames, type PapelizVaultNotePathRename } from './papeliz-wikilink-rename-rewrite'

function applyVaultNotePathRenames(
  vaultNoteRelativePathsBeforeRename: readonly string[],
  renamedVaultNotePaths: readonly PapelizVaultNotePathRename[],
): string[] {
  const renamedPathByFromPath = new Map(
    renamedVaultNotePaths.map(({ fromVaultNoteRelativePath, toVaultNoteRelativePath }) => [fromVaultNoteRelativePath, toVaultNoteRelativePath]),
  )
  return vaultNoteRelativePathsBeforeRename.map((vaultNoteRelativePath) => renamedPathByFromPath.get(vaultNoteRelativePath) ?? vaultNoteRelativePath)
}

function rewriteNoteWikilinksInTest(
  vaultNoteText: string,
  sourceVaultNoteRelativePathBeforeRename: string,
  vaultNoteRelativePathsBeforeRename: readonly string[],
  renamedVaultNotePaths: readonly PapelizVaultNotePathRename[],
) {
  const vaultNoteRelativePathsAfterRename = applyVaultNotePathRenames(vaultNoteRelativePathsBeforeRename, renamedVaultNotePaths)
  const renamedSourcePath =
    renamedVaultNotePaths.find((renamedPath) => renamedPath.fromVaultNoteRelativePath === sourceVaultNoteRelativePathBeforeRename)
      ?.toVaultNoteRelativePath ?? sourceVaultNoteRelativePathBeforeRename
  return rewritePapelizVaultNoteWikilinksForRenames({
    vaultNoteText,
    sourceVaultNoteRelativePathBeforeRename,
    sourceVaultNoteRelativePathAfterRename: renamedSourcePath,
    vaultNoteRelativePathsBeforeRename,
    vaultNoteRelativePathsAfterRename,
    renamedVaultNotePaths,
  })
}

describe('rewriting wikilinks after renames and moves', () => {
  it('updates simple note renames, case-insensitive matches, case-only renames, and multiple links on the same line', () => {
    const rewriteResult = rewriteNoteWikilinksInTest(
      'See [[Old]] and also [[old]] before [[Other]].',
      'Start.md',
      ['Start.md', 'Old.md', 'Other.md'],
      [{ fromVaultNoteRelativePath: 'Old.md', toVaultNoteRelativePath: 'New.md' }],
    )
    expect(rewriteResult).toEqual({
      rewrittenVaultNoteText: 'See [[New]] and also [[New]] before [[Other]].',
      updatedWikilinkCount: 2,
    })

    const caseOnlyRenameResult = rewriteNoteWikilinksInTest(
      'Lower [[plan]] updates while [[Plan]] stays untouched.',
      'Start.md',
      ['Start.md', 'plan.md'],
      [{ fromVaultNoteRelativePath: 'plan.md', toVaultNoteRelativePath: 'Plan.md' }],
    )
    expect(caseOnlyRenameResult).toEqual({
      rewrittenVaultNoteText: 'Lower [[Plan]] updates while [[Plan]] stays untouched.',
      updatedWikilinkCount: 1,
    })
  })

  it('preserves headings, labels, heading + labels, table pipes, .md suffixes, inner spacing, and embeds', () => {
    const vaultNoteText = [
      'Heading: [[Old#Setup]]',
      'Label: [[Old|See plan]]',
      'Both: [[Old#Setup|See plan]]',
      'Spacing: [[ Old #Setup | See plan ]]',
      'Extension: [[Old.md]] and [[Old.MD#Setup|Read]]',
      'Embed: ![[Old#Setup]] and ![[Old|Card]] and ![[photo.png]]',
      'Same-note heading: [[#Setup]]',
      '',
      '| Note | Kind |',
      '| --- | --- |',
      '| [[Old\\|See plan]] | escaped pipe |',
      '| [[Old#Setup\\|See setup]] | escaped pipe + heading |',
      '| [[Old|First]] | [[Old#Setup|Second]] |',
      '| `[[Old|In code]]` | [[Old|After code]] |',
    ].join('\n')

    const rewriteResult = rewriteNoteWikilinksInTest(
      vaultNoteText,
      'Start.md',
      ['Start.md', 'Old.md'],
      [{ fromVaultNoteRelativePath: 'Old.md', toVaultNoteRelativePath: 'New.md' }],
    )

    expect(rewriteResult.updatedWikilinkCount).toBe(13)
    expect(rewriteResult.rewrittenVaultNoteText).toBe(
      [
        'Heading: [[New#Setup]]',
        'Label: [[New|See plan]]',
        'Both: [[New#Setup|See plan]]',
        'Spacing: [[ New #Setup | See plan ]]',
        'Extension: [[New.md]] and [[New.MD#Setup|Read]]',
        'Embed: ![[New#Setup]] and ![[New|Card]] and ![[photo.png]]',
        'Same-note heading: [[#Setup]]',
        '',
        '| Note | Kind |',
        '| --- | --- |',
        '| [[New\\|See plan]] | escaped pipe |',
        '| [[New#Setup\\|See setup]] | escaped pipe + heading |',
        '| [[New|First]] | [[New#Setup|Second]] |',
        '| `[[Old|In code]]` | [[New|After code]] |',
      ].join('\n'),
    )
  })

  it('updates path-qualified links on folder rename and note move, and keeps unambiguous bare links concise', () => {
    const folderRenameResult = rewriteNoteWikilinksInTest(
      'Path: [[Projects/Alpha]], ext: [[Projects/Alpha.md#Intro|Intro]], bare: [[Unique]], lower bare: [[unique]].',
      'Start.md',
      ['Start.md', 'Projects/Alpha.md', 'Projects/Unique.md'],
      [
        { fromVaultNoteRelativePath: 'Projects/Alpha.md', toVaultNoteRelativePath: 'Archive/Projects/Alpha.md' },
        { fromVaultNoteRelativePath: 'Projects/Unique.md', toVaultNoteRelativePath: 'Archive/Projects/Unique.md' },
      ],
    )
    expect(folderRenameResult).toEqual({
      rewrittenVaultNoteText: 'Path: [[Archive/Projects/Alpha]], ext: [[Archive/Projects/Alpha.md#Intro|Intro]], bare: [[Unique]], lower bare: [[unique]].',
      updatedWikilinkCount: 2,
    })

    const moveUniqueToSubfolderResult = rewriteNoteWikilinksInTest(
      'Only a bare link to [[Unique]].',
      'Start.md',
      ['Start.md', 'Unique.md'],
      [{ fromVaultNoteRelativePath: 'Unique.md', toVaultNoteRelativePath: 'Archive/Unique.md' }],
    )
    expect(moveUniqueToSubfolderResult).toEqual({
      rewrittenVaultNoteText: 'Only a bare link to [[Unique]].',
      updatedWikilinkCount: 0,
    })

    const relativePrefixMoveResult = rewriteNoteWikilinksInTest(
      'Relative: [[./Alpha]] and backslash: [[Projects\\Alpha]].',
      'Projects/Index.md',
      ['Projects/Index.md', 'Projects/Alpha.md'],
      [{ fromVaultNoteRelativePath: 'Projects/Alpha.md', toVaultNoteRelativePath: 'Archive/Alpha.md' }],
    )
    expect(relativePrefixMoveResult).toEqual({
      rewrittenVaultNoteText: 'Relative: [[Archive/Alpha]] and backslash: [[Archive/Alpha]].',
      updatedWikilinkCount: 2,
    })

    const moveToVaultRootResult = rewriteNoteWikilinksInTest(
      'Moved to root: [[Projects/Alpha]] and nested: [[Projects/Sub/Beta]].',
      'Start.md',
      ['Start.md', 'Projects/Alpha.md', 'Projects/Sub/Beta.md'],
      [
        { fromVaultNoteRelativePath: 'Projects/Alpha.md', toVaultNoteRelativePath: 'Alpha.md' },
        { fromVaultNoteRelativePath: 'Projects/Sub/Beta.md', toVaultNoteRelativePath: 'Archive/Sub/Beta.md' },
      ],
    )
    expect(moveToVaultRootResult).toEqual({
      rewrittenVaultNoteText: 'Moved to root: [[Alpha]] and nested: [[Archive/Sub/Beta]].',
      updatedWikilinkCount: 2,
    })
  })

  it('qualifies a bare link when moving or renaming would otherwise make it resolve to another note', () => {
    // Before move: root `Plan.md` wins over `Home/Plan.md` even from `Home/Notes.md`.
    // After moving `Plan.md` to `Work/Plan.md`, bare `[[Plan]]` in `Home/Notes.md` would resolve to `Home/Plan.md`.
    const disambiguationResult = rewriteNoteWikilinksInTest(
      'Follow [[Plan#Steps|the work steps]].',
      'Home/Notes.md',
      ['Plan.md', 'Home/Plan.md', 'Home/Notes.md'],
      [{ fromVaultNoteRelativePath: 'Plan.md', toVaultNoteRelativePath: 'Work/Plan.md' }],
    )
    expect(disambiguationResult).toEqual({
      rewrittenVaultNoteText: 'Follow [[Work/Plan#Steps|the work steps]].',
      updatedWikilinkCount: 1,
    })
  })

  it('updates only links resolving to the renamed note when two folders hold same-named notes', () => {
    const vaultNotePathsBeforeRename = ['Work/Plan.md', 'Work/Index.md', 'Home/Plan.md', 'Home/Index.md', 'Start.md']
    const renames: PapelizVaultNotePathRename[] = [{ fromVaultNoteRelativePath: 'Work/Plan.md', toVaultNoteRelativePath: 'Work/Roadmap.md' }]

    const workIndexResult = rewriteNoteWikilinksInTest(
      'Sibling: [[Plan]], explicit work: [[Work/Plan]], explicit home: [[Home/Plan]], missing: [[Missing]].',
      'Work/Index.md',
      vaultNotePathsBeforeRename,
      renames,
    )
    expect(workIndexResult).toEqual({
      rewrittenVaultNoteText: 'Sibling: [[Roadmap]], explicit work: [[Work/Roadmap]], explicit home: [[Home/Plan]], missing: [[Missing]].',
      updatedWikilinkCount: 2,
    })

    const homeIndexResult = rewriteNoteWikilinksInTest(
      'Sibling: [[Plan]] and explicit home: [[Home/Plan]].',
      'Home/Index.md',
      vaultNotePathsBeforeRename,
      renames,
    )
    expect(homeIndexResult).toEqual({
      rewrittenVaultNoteText: 'Sibling: [[Plan]] and explicit home: [[Home/Plan]].',
      updatedWikilinkCount: 0,
    })
  })

  it('never modifies fenced code, indented code, inline code, frontmatter, raw HTML blocks, or link labels, and preserves CRLF verbatim', () => {
    const vaultNoteTextWithCrlf = [
      '---',
      'title: [[Old]]',
      'related: "[[Old]]"',
      '---',
      '',
      'Real link: [[Old]]',
      '',
      'Inline code: `[[Old]]` and double ``[[Old]]``',
      '',
      'Markdown link: [read [[Old]]](https://example.com) and [Old]([[Old]])',
      'Escaped: \\[[Old]] and \\[\\[Old]]',
      '',
      '```markdown',
      '[[Old]]',
      '| [[Old|Label]] |',
      '```',
      '',
      '~~~',
      '[[Old]]',
      '~~~',
      '',
      '    [[Old]]',
      '',
      '<!-- [[Old]] -->',
      '',
      '<div>',
      '[[Old]]',
      '</div>',
      '',
      '> [!tip] Callout',
      '> Inside callout: [[Old#Tips|tips]]',
    ].join('\r\n')

    const rewriteResult = rewriteNoteWikilinksInTest(
      vaultNoteTextWithCrlf,
      'Start.md',
      ['Start.md', 'Old.md'],
      [{ fromVaultNoteRelativePath: 'Old.md', toVaultNoteRelativePath: 'New.md' }],
    )

    expect(rewriteResult.updatedWikilinkCount).toBe(2)
    expect(rewriteResult.rewrittenVaultNoteText).toBe(
      [
        '---',
        'title: [[Old]]',
        'related: "[[Old]]"',
        '---',
        '',
        'Real link: [[New]]',
        '',
        'Inline code: `[[Old]]` and double ``[[Old]]``',
        '',
        'Markdown link: [read [[Old]]](https://example.com) and [Old]([[Old]])',
        'Escaped: \\[[Old]] and \\[\\[Old]]',
        '',
        '```markdown',
        '[[Old]]',
        '| [[Old|Label]] |',
        '```',
        '',
        '~~~',
        '[[Old]]',
        '~~~',
        '',
        '    [[Old]]',
        '',
        '<!-- [[Old]] -->',
        '',
        '<div>',
        '[[Old]]',
        '</div>',
        '',
        '> [!tip] Callout',
        '> Inside callout: [[New#Tips|tips]]',
      ].join('\r\n'),
    )
  })

  it('updates self-links and cross-links between notes inside the same renamed folder', () => {
    const selfLinkResult = rewriteNoteWikilinksInTest(
      'Jump back to [[Old#Overview|top]] or [[#Overview]].',
      'Old.md',
      ['Old.md'],
      [{ fromVaultNoteRelativePath: 'Old.md', toVaultNoteRelativePath: 'New.md' }],
    )
    expect(selfLinkResult).toEqual({
      rewrittenVaultNoteText: 'Jump back to [[New#Overview|top]] or [[#Overview]].',
      updatedWikilinkCount: 1,
    })

    const movedFolderCrossLinkResult = rewriteNoteWikilinksInTest(
      'Explicit sibling: [[Projects/Beta#Next]], bare sibling: [[Beta]], self: [[Projects/Alpha]].',
      'Projects/Alpha.md',
      ['Projects/Alpha.md', 'Projects/Beta.md', 'Other/Beta.md'],
      [
        { fromVaultNoteRelativePath: 'Projects/Alpha.md', toVaultNoteRelativePath: 'Archive/Projects/Alpha.md' },
        { fromVaultNoteRelativePath: 'Projects/Beta.md', toVaultNoteRelativePath: 'Archive/Projects/Beta.md' },
      ],
    )
    // Bare `[[Beta]]` still resolves to the sibling `Archive/Projects/Beta.md` after both move together.
    expect(movedFolderCrossLinkResult).toEqual({
      rewrittenVaultNoteText: 'Explicit sibling: [[Archive/Projects/Beta#Next]], bare sibling: [[Beta]], self: [[Archive/Projects/Alpha]].',
      updatedWikilinkCount: 2,
    })
  })

  it('preserves a leading UTF-8 BOM without shifting wikilink offsets across headings, inline formatting, tables, and frontmatter', () => {
    const rename = [{ fromVaultNoteRelativePath: 'Old.md', toVaultNoteRelativePath: 'New.md' }]
    const paths = ['Start.md', 'Old.md']

    expect(rewriteNoteWikilinksInTest('\uFEFF# H\n\n[[Old]]\n', 'Start.md', paths, rename)).toEqual({
      rewrittenVaultNoteText: '\uFEFF# H\n\n[[New]]\n',
      updatedWikilinkCount: 1,
    })

    expect(rewriteNoteWikilinksInTest('\uFEFFSee [[Old]]*em*', 'Start.md', paths, rename)).toEqual({
      rewrittenVaultNoteText: '\uFEFFSee [[New]]*em*',
      updatedWikilinkCount: 1,
    })

    expect(rewriteNoteWikilinksInTest('\uFEFF| A |\n| --- |\n| [[Old]] |\n| [[Old|Label]] |\n', 'Start.md', paths, rename)).toEqual({
      rewrittenVaultNoteText: '\uFEFF| A |\n| --- |\n| [[New]] |\n| [[New|Label]] |\n',
      updatedWikilinkCount: 2,
    })

    expect(rewriteNoteWikilinksInTest('\uFEFF---\ntitle: [[Old]]\n---\n\n[[Old]]\n', 'Start.md', paths, rename)).toEqual({
      rewrittenVaultNoteText: '\uFEFF---\ntitle: [[Old]]\n---\n\n[[New]]\n',
      updatedWikilinkCount: 1,
    })
  })

  it('skips rewriting when the replacement target contains wikilink delimiter characters', () => {
    const hashTargetResult = rewriteNoteWikilinksInTest(
      'See [[Old]] and [[Old#Intro|intro]].',
      'Start.md',
      ['Start.md', 'Old.md'],
      [{ fromVaultNoteRelativePath: 'Old.md', toVaultNoteRelativePath: 'C# Guide.md' }],
    )
    expect(hashTargetResult).toEqual({
      rewrittenVaultNoteText: 'See [[Old]] and [[Old#Intro|intro]].',
      updatedWikilinkCount: 0,
    })

    const bracketTargetResult = rewriteNoteWikilinksInTest(
      'See [[Old]].',
      'Start.md',
      ['Start.md', 'Old.md'],
      [{ fromVaultNoteRelativePath: 'Old.md', toVaultNoteRelativePath: 'Plan [v2].md' }],
    )
    expect(bracketTargetResult).toEqual({
      rewrittenVaultNoteText: 'See [[Old]].',
      updatedWikilinkCount: 0,
    })

    // Path-qualified links into a folder whose new name contains `[` or `#` are also skipped,
    // while an unambiguous bare link to a safe note title inside that folder still rewrites cleanly.
    const unsafeFolderRenameResult = rewriteNoteWikilinksInTest(
      'Path link: [[Projects/Old]], bare link: [[Old]].',
      'Start.md',
      ['Start.md', 'Projects/Old.md'],
      [{ fromVaultNoteRelativePath: 'Projects/Old.md', toVaultNoteRelativePath: 'Archive [2026]/New.md' }],
    )
    expect(unsafeFolderRenameResult).toEqual({
      rewrittenVaultNoteText: 'Path link: [[Projects/Old]], bare link: [[New]].',
      updatedWikilinkCount: 1,
    })

    // When disambiguation requires a folder path containing `#`, reject the unsafe qualified target.
    const unsafeDisambiguationResult = rewriteNoteWikilinksInTest(
      'Follow [[Plan]].',
      'Home/Notes.md',
      ['Plan.md', 'Home/Plan.md', 'Home/Notes.md'],
      [{ fromVaultNoteRelativePath: 'Plan.md', toVaultNoteRelativePath: 'C# Work/Plan.md' }],
    )
    expect(unsafeDisambiguationResult).toEqual({
      rewrittenVaultNoteText: 'Follow [[Plan]].',
      updatedWikilinkCount: 0,
    })
  })

  it('rewrites aliased wikilinks in headerless-pipe GFM tables and wikilinks containing emphasis or strikethrough marks', () => {
    const headerlessTableText = [
      'Col A | Col B',
      '--- | ---',
      '[[Old|Label]] | Val',
      '`[[Old|In code]]` | [[Old#Heading|Second]]',
    ].join('\n')

    const headerlessTableResult = rewriteNoteWikilinksInTest(
      headerlessTableText,
      'Start.md',
      ['Start.md', 'Old.md'],
      [{ fromVaultNoteRelativePath: 'Old.md', toVaultNoteRelativePath: 'New.md' }],
    )
    expect(headerlessTableResult).toEqual({
      rewrittenVaultNoteText: [
        'Col A | Col B',
        '--- | ---',
        '[[New|Label]] | Val',
        '`[[Old|In code]]` | [[New#Heading|Second]]',
      ].join('\n'),
      updatedWikilinkCount: 2,
    })

    const formattedWikilinksText = [
      'Underscore target: [[_draft_]]',
      'Tilde target: [[a~b~]]',
      'Emphasis alias: [[Old|*important*]] and [[Old|**bold**]] and [[Old|~~old~~]]',
    ].join('\n')

    const formattedWikilinksResult = rewriteNoteWikilinksInTest(
      formattedWikilinksText,
      'Start.md',
      ['Start.md', '_draft_.md', 'a~b~.md', 'Old.md'],
      [
        { fromVaultNoteRelativePath: '_draft_.md', toVaultNoteRelativePath: 'Final.md' },
        { fromVaultNoteRelativePath: 'a~b~.md', toVaultNoteRelativePath: 'c~d~.md' },
        { fromVaultNoteRelativePath: 'Old.md', toVaultNoteRelativePath: 'New.md' },
      ],
    )
    expect(formattedWikilinksResult).toEqual({
      rewrittenVaultNoteText: [
        'Underscore target: [[Final]]',
        'Tilde target: [[c~d~]]',
        'Emphasis alias: [[New|*important*]] and [[New|**bold**]] and [[New|~~old~~]]',
      ].join('\n'),
      updatedWikilinkCount: 5,
    })
  })
})
