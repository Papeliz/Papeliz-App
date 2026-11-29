// The words people read in a piece of markup: its text, and the names and hints screen readers and tooltips give
// (aria-label, title, placeholder, alt). Values only code reads, such as a radio's value or an element's id, are left
// out, so a check for a word looks only where someone could see or hear it.
export function readPapelizMarkupReadableWords(renderedMarkup: string): string {
  const readableAttributeValues = [...renderedMarkup.matchAll(/\s(?:aria-label|title|placeholder|alt)="([^"]*)"/g)].map((attributeMatch) => attributeMatch[1] ?? '')
  const readableText = renderedMarkup.replace(/<[^>]*>/g, ' ')
  return [readableText, ...readableAttributeValues].join('\n')
}
