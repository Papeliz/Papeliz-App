import { afterEach, describe, expect, it, vi } from 'vitest'
import mermaid from 'mermaid'
import {
  describePapelizMermaidSettings,
  isAllowedPapelizMermaidDiagramLinkAddress,
  preparePapelizMermaidDiagramSvgForPage,
  removeEventHandlerAttributesFromMermaidDiagramSource,
} from './papeliz-md-view-mermaid-diagrams'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('taking event handlers out of a diagram source before Mermaid reads it', () => {
  it('takes out a handler in each way it can be quoted', () => {
    expect(removeEventHandlerAttributesFromMermaidDiagramSource('B["<b>bold?</b> <img src=x onerror=alert(1)>"]')).toBe('B["<b>bold?</b> <img src=x >"]')
    expect(removeEventHandlerAttributesFromMermaidDiagramSource(`A["<svg onload='alert(1)'>"]`)).toBe('A["<svg >"]')
    expect(removeEventHandlerAttributesFromMermaidDiagramSource('A[<a href="#" onclick="go()">x</a>]')).toBe('A[<a href="#" >x</a>]')
    expect(removeEventHandlerAttributesFromMermaidDiagramSource('A["<img src=x onerror=#quot;alert(1); go()#quot;>"]')).toBe('A["<img src=x >"]')
  })

  it('takes out every handler in a tag, in any case, after a slash or a closing quote', () => {
    expect(removeEventHandlerAttributesFromMermaidDiagramSource('A["<IMG SRC=x ONERROR=alert(1) onLoad = go()>"]')).toBe('A["<IMG SRC=x  >"]')
    expect(removeEventHandlerAttributesFromMermaidDiagramSource('A["<img/onerror=alert(1)>"]')).toBe('A["<img/>"]')
    expect(removeEventHandlerAttributesFromMermaidDiagramSource('A["<img src=\'x\'onerror=alert(1)>"]')).toBe('A["<img src=\'x\'>"]')
  })

  it('keeps a quoted value whole, even with a handler-like word or a > in it', () => {
    expect(removeEventHandlerAttributesFromMermaidDiagramSource('A[<a title="say onclick=hi > there" href="#">x</a>]')).toBe('A[<a title="say onclick=hi > there" href="#">x</a>]')
  })

  it('leaves alone what is not a handler inside a tag', () => {
    const untouchedMermaidSources = [
      'flowchart LR\n  A[Start] --> B{Is it?} -->|Yes| C[OK]\n  A <--> D',
      'flowchart LR\n  A["Set onerror=handler in the config"] --> B',
      'classDiagram\n  class Shape{\n    <<interface>>\n    +Map<String, onlyOne> parts\n  }',
      'flowchart LR\n  A["<span style=\'color:red\'>red</span><br/>next"] --> B',
      'sequenceDiagram\n  Alice->>Bob: x < y and onload=1',
    ]
    for (const untouchedMermaidSource of untouchedMermaidSources) {
      expect(removeEventHandlerAttributesFromMermaidDiagramSource(untouchedMermaidSource)).toBe(untouchedMermaidSource)
    }
  })

  it('cannot be bypassed by an unquoted attribute containing quotes or a stray leading quote', () => {
    const singleQuoteDesyncSource = `A["<div data-x=a' style=\\"background-image:url(https://evil.example/leak)\\" onclick=\\"alert(1)\\" data-y=b'>hi</div>"]`
    const cleanedSingleQuoteSource = removeEventHandlerAttributesFromMermaidDiagramSource(singleQuoteDesyncSource)
    expect(cleanedSingleQuoteSource).not.toContain('onclick')
    expect(cleanedSingleQuoteSource).toContain("data-x=a'")
    expect(cleanedSingleQuoteSource).toContain("data-y=b'")

    const doubleQuoteDesyncSource = `A["<div data-x=a\\" onclick='alert(1)' onerror=go() data-y=b\\">hi</div>"]`
    const cleanedDoubleQuoteSource = removeEventHandlerAttributesFromMermaidDiagramSource(doubleQuoteDesyncSource)
    expect(cleanedDoubleQuoteSource).not.toContain('onclick')
    expect(cleanedDoubleQuoteSource).not.toContain('onerror')

    const strayQuoteSource = `A["<div ' onclick=alert(1)>hi</div>"]`
    expect(removeEventHandlerAttributesFromMermaidDiagramSource(strayQuoteSource)).not.toContain('onclick')
  })
})

describe('locking print htmlLabels against diagram directives and frontmatter', () => {
  it('keeps htmlLabels locked to false when drawing for print, even when diagrams try to re-enable it', async () => {
    const printSettings = describePapelizMermaidSettings('light', (_tokenName, fallbackColor) => fallbackColor, "'Figtree', sans-serif")
    expect(printSettings.htmlLabels).toBe(false)
    expect(printSettings.secure).toContain('htmlLabels')

    const overrideAttemptSources = [
      '%%{init: {"htmlLabels": true}}%%\nflowchart LR\n  A[Hello] --> B[World]',
      '%%{init: {"flowchart": {"htmlLabels": true}}}%%\nflowchart LR\n  A[Hello] --> B[World]',
      '---\nconfig:\n  htmlLabels: true\n---\nflowchart LR\n  A[Hello] --> B[World]',
      '---\nconfig:\n  flowchart:\n    htmlLabels: true\n---\nflowchart LR\n  A[Hello] --> B[World]',
      '%%{init: {"class": {"htmlLabels": true}}}%%\nclassDiagram\n  class Shape',
    ]
    for (const overrideAttemptSource of overrideAttemptSources) {
      mermaid.initialize(printSettings)
      await mermaid.parse(overrideAttemptSource, { suppressErrors: true })
      const effectiveConfig = mermaid.mermaidAPI.getConfig()
      expect(effectiveConfig.htmlLabels, overrideAttemptSource).toBe(false)
      expect(effectiveConfig.flowchart?.htmlLabels, overrideAttemptSource).not.toBe(true)
      expect(effectiveConfig.class?.htmlLabels, overrideAttemptSource).not.toBe(true)
    }
  })

  it('does not disable htmlLabels when preparing screen settings', () => {
    vi.stubGlobal('document', { documentElement: {} })
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
    const screenSettings = describePapelizMermaidSettings('light', (_tokenName, fallbackColor) => fallbackColor, null)
    expect(screenSettings.htmlLabels).toBeUndefined()
  })
})

describe('validating diagram link schemes before preparing SVG for the page', () => {
  it('allows only https:, http: and mailto: link addresses', () => {
    expect(isAllowedPapelizMermaidDiagramLinkAddress('https://example.com/docs')).toBe(true)
    expect(isAllowedPapelizMermaidDiagramLinkAddress('http://example.com/docs')).toBe(true)
    expect(isAllowedPapelizMermaidDiagramLinkAddress('mailto:team@example.com')).toBe(true)
    expect(isAllowedPapelizMermaidDiagramLinkAddress('javascript:alert(1)')).toBe(false)
    expect(isAllowedPapelizMermaidDiagramLinkAddress('JAVASCRIPT:alert(1)')).toBe(false)
    expect(isAllowedPapelizMermaidDiagramLinkAddress('java\tscript:alert(1)')).toBe(false)
    expect(isAllowedPapelizMermaidDiagramLinkAddress('data:text/html,<script>alert(1)</script>')).toBe(false)
    expect(isAllowedPapelizMermaidDiagramLinkAddress('vbscript:msgbox(1)')).toBe(false)
    expect(isAllowedPapelizMermaidDiagramLinkAddress('file:///etc/passwd')).toBe(false)
    expect(isAllowedPapelizMermaidDiagramLinkAddress('//evil.example/path')).toBe(false)
    expect(isAllowedPapelizMermaidDiagramLinkAddress('')).toBe(false)
  })

  it('strips disallowed href and xlink:href schemes and attaches target and rel only to allowed links', () => {
    interface FakeSvgAnchorAttribute {
      name: string
      localName: string
      value: string
    }
    const createFakeAnchor = (initialAttributes: Array<[string, string]>) => {
      const attributeList: FakeSvgAnchorAttribute[] = initialAttributes.map(([attributeName, attributeValue]) => ({
        name: attributeName,
        localName: attributeName.includes(':') ? (attributeName.split(':')[1] ?? attributeName) : attributeName,
        value: attributeValue,
      }))
      return {
        get attributes() {
          return attributeList
        },
        removeAttributeNode(attributeNode: FakeSvgAnchorAttribute) {
          const attributeIndex = attributeList.indexOf(attributeNode)
          if (attributeIndex !== -1) attributeList.splice(attributeIndex, 1)
        },
        setAttribute(attributeName: string, attributeValue: string) {
          const existingAttribute = attributeList.find((attributeCandidate) => attributeCandidate.name === attributeName)
          if (existingAttribute !== undefined) existingAttribute.value = attributeValue
          else attributeList.push({ name: attributeName, localName: attributeName, value: attributeValue })
        },
        removeAttribute(attributeName: string) {
          const attributeIndex = attributeList.findIndex((attributeCandidate) => attributeCandidate.name === attributeName)
          if (attributeIndex !== -1) attributeList.splice(attributeIndex, 1)
        },
        readAttributesRecord(): Record<string, string> {
          return Object.fromEntries(attributeList.map((attributeEntry) => [attributeEntry.name, attributeEntry.value]))
        },
      }
    }

    const safeHttpsAnchor = createFakeAnchor([['href', 'https://example.com/ok']])
    const safeMailtoXlinkAnchor = createFakeAnchor([['xlink:href', 'mailto:hi@example.com']])
    const unsafeJavascriptXlinkAnchor = createFakeAnchor([
      ['xlink:href', 'javascript:alert(1)'],
      ['target', '_self'],
      ['rel', 'opener'],
    ])
    const unsafeDataHrefAnchor = createFakeAnchor([['href', 'data:text/html,<script>alert(1)</script>']])
    const mixedAnchor = createFakeAnchor([
      ['href', 'http://example.com/page'],
      ['xlink:href', 'javascript:alert(2)'],
    ])
    const fakeAnchors = [safeHttpsAnchor, safeMailtoXlinkAnchor, unsafeJavascriptXlinkAnchor, unsafeDataHrefAnchor, mixedAnchor]
    const fakeSvgStyle = { maxWidth: '300px', minWidth: '' }
    const fakeSvgElement = {
      style: fakeSvgStyle,
      querySelectorAll(selector: string) {
        return selector === 'a' ? fakeAnchors : []
      },
    }
    vi.stubGlobal('document', {
      createElement(tagName: string) {
        if (tagName !== 'template') throw new Error(`Unexpected tag: ${tagName}`)
        return {
          innerHTML: '',
          content: {
            querySelector(selector: string) {
              return selector === 'svg' ? fakeSvgElement : null
            },
          },
        }
      },
    })

    const preparedResult = preparePapelizMermaidDiagramSvgForPage({ mermaidDiagramSvgText: '<svg style="max-width: 300px"></svg>' })
    expect('mermaidDiagramSvgText' in preparedResult).toBe(true)
    expect(fakeSvgStyle.minWidth).toBe('200px')
    expect(safeHttpsAnchor.readAttributesRecord()).toEqual({ href: 'https://example.com/ok', target: '_blank', rel: 'noopener noreferrer' })
    expect(safeMailtoXlinkAnchor.readAttributesRecord()).toEqual({ 'xlink:href': 'mailto:hi@example.com', target: '_blank', rel: 'noopener noreferrer' })
    expect(unsafeJavascriptXlinkAnchor.readAttributesRecord()).toEqual({})
    expect(unsafeDataHrefAnchor.readAttributesRecord()).toEqual({})
    expect(mixedAnchor.readAttributesRecord()).toEqual({ href: 'http://example.com/page', target: '_blank', rel: 'noopener noreferrer' })
  })
})
