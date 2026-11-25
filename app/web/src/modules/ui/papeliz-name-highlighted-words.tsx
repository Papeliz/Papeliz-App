// Words that name a note, file, folder or vault in curly quotes (“Welcome.md” was changed…), drawn with each name in a
// soft highlight instead of its quotes: semibold, on a light tint (the app's blue on a plain surface; a coloured part's
// own ink inside a notice or the steps' card, set in the CSS). A name never breaks inside, and a very long one ends in
// "…", its whole name in a tooltip. Plain text, such as a log's lines and Copy's words, keeps the quotes.

const papelizQuotedNamePattern = /“([^”]+)”/

export function PapelizNameHighlightedWords({ highlightedWords }: { highlightedWords: string }) {
  const wordParts = highlightedWords.split(papelizQuotedNamePattern)
  return (
    <>
      {wordParts.map((wordPart, wordPartIndex) =>
        // The pattern's one group puts every name at an odd place.
        wordPartIndex % 2 === 1 ? (
          <span key={wordPartIndex} className="papeliz-name-highlight" title={wordPart}>
            {wordPart}
          </span>
        ) : (
          wordPart
        ),
      )}
    </>
  )
}

// The names a line holds, in order: the bell's and Settings › Logs' rows show them under their titles.
export function listPapelizQuotedNames(highlightedWords: string): string[] {
  return highlightedWords.split(papelizQuotedNamePattern).filter((_wordPart, wordPartIndex) => wordPartIndex % 2 === 1)
}
