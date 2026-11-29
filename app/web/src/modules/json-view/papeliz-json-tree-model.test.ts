import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  buildPapelizJsonTree,
  describePapelizJsonTreeBranchSize,
  papelizJsonTreeMaxDepth,
  papelizJsonTreeMaxNodeCount,
  type PapelizJsonTreeNode,
} from './papeliz-json-tree-model'
import { countPapelizJsonTreeValues, papelizJsonTreeInitialRenderChildSliceSize, PapelizJsonTreeView } from './papeliz-json-tree-view'

function buildBuiltJsonTree(jsonFileText: string): PapelizJsonTreeNode {
  const jsonTreeBuildResult = buildPapelizJsonTree(jsonFileText)
  if (jsonTreeBuildResult.jsonTreeBuildOutcome !== 'built') throw new Error('The JSON did not parse')
  return jsonTreeBuildResult.jsonTreeTopNode
}

// Each node as "label: kind value", indented by depth.
function describeJsonTree(jsonTreeNode: PapelizJsonTreeNode, jsonTreeDepth = 0): string[] {
  const jsonTreeNodeLine = `${'  '.repeat(jsonTreeDepth)}${jsonTreeNode.jsonTreeNodeLabel ?? '(top)'}: ${jsonTreeNode.jsonTreeValueKind}${jsonTreeNode.jsonTreeValueSourceText === '' ? '' : ` ${jsonTreeNode.jsonTreeValueSourceText}`}`
  return [jsonTreeNodeLine, ...jsonTreeNode.jsonTreeChildNodes.flatMap((jsonTreeChildNode) => describeJsonTree(jsonTreeChildNode, jsonTreeDepth + 1))]
}

describe('the JSON tree', () => {
  it('shows every value with its key or index and its kind, in the file’s order and as written', () => {
    const jsonTreeTopNode = buildBuiltJsonTree(
      '{\n  "name": "P1-Workflow",\n  "2": "a number-like key stays where it is",\n  "hooks": { "Stop": [ { "command": "echo \\"done\\"" } ] },\n  "id": 12345678901234567890,\n  "ratio": 1.50,\n  "on": true,\n  "off": false,\n  "none": null,\n  "list": []\n}',
    )
    expect(describeJsonTree(jsonTreeTopNode)).toEqual([
      '(top): object',
      '  name: string "P1-Workflow"',
      '  2: string "a number-like key stays where it is"',
      '  hooks: object',
      '    Stop: array',
      '      0: object',
      '        command: string "echo \\"done\\""',
      '  id: number 12345678901234567890',
      '  ratio: number 1.50',
      '  on: boolean true',
      '  off: boolean false',
      '  none: null null',
      '  list: array',
    ])
    expect(jsonTreeTopNode.jsonTreeChildNodes.map((jsonTreeChildNode) => jsonTreeChildNode.jsonTreeNodeLabelKind)).toContain('property')
    // hooks › Stop › 0
    expect(jsonTreeTopNode.jsonTreeChildNodes[2]?.jsonTreeChildNodes[0]?.jsonTreeChildNodes[0]?.jsonTreeNodeLabelKind).toBe('array-index')
  })

  it('reads escapes in a key, and assigns compact unique incremental node keys without duplicate-key collisions', () => {
    const jsonTreeTopNode = buildBuiltJsonTree('{"tab\\tkey": {"inner": [10, 20]}}')
    const tabKeyNode = jsonTreeTopNode.jsonTreeChildNodes[0]
    expect(tabKeyNode?.jsonTreeNodeLabel).toBe('tab\tkey')
    expect(jsonTreeTopNode.jsonTreeNodePathKey).toBe('0')
    expect(tabKeyNode?.jsonTreeNodePathKey).toBe('0/0')
    expect(tabKeyNode?.jsonTreeChildNodes[0]?.jsonTreeChildNodes[1]?.jsonTreeNodePathKey).toBe('0/0/0/1')

    const duplicateKeysTree = buildBuiltJsonTree('{"a":[1],"a":[2]}')
    const firstDuplicateBranch = duplicateKeysTree.jsonTreeChildNodes[0]
    const secondDuplicateBranch = duplicateKeysTree.jsonTreeChildNodes[1]
    expect(firstDuplicateBranch?.jsonTreeNodeLabel).toBe('a')
    expect(secondDuplicateBranch?.jsonTreeNodeLabel).toBe('a')
    expect(firstDuplicateBranch?.jsonTreeNodePathKey).not.toBe(secondDuplicateBranch?.jsonTreeNodePathKey)
    expect(firstDuplicateBranch?.jsonTreeChildNodes[0]?.jsonTreeNodePathKey).not.toBe(secondDuplicateBranch?.jsonTreeChildNodes[0]?.jsonTreeNodePathKey)
  })

  it('bounds depth and node count iteratively without stack overflow or quadratic key amplification', () => {
    const deeplyNestedJsonText = `${'['.repeat(3000)}${']'.repeat(3000)}`
    const deeplyNestedTree = buildBuiltJsonTree(deeplyNestedJsonText)
    expect(countPapelizJsonTreeValues(deeplyNestedTree)).toBe(papelizJsonTreeMaxDepth + 1)

    let deepestLoadedNode = deeplyNestedTree
    let walkedDepth = 0
    while (deepestLoadedNode.jsonTreeChildNodes.length > 0) {
      deepestLoadedNode = deepestLoadedNode.jsonTreeChildNodes[0]!
      walkedDepth += 1
    }
    expect(walkedDepth).toBe(papelizJsonTreeMaxDepth)
    expect(deepestLoadedNode.jsonTreeBranchTruncationReason).toBe('max-depth')
    expect(deepestLoadedNode.jsonTreeBranchOmittedChildCount).toBe(1)
    expect(describePapelizJsonTreeBranchSize(deepestLoadedNode)).toBe('1 item')

    // Deeply nested object with long keys keeps compact path keys instead of repeating key text.
    const longPropertyKey = 'k'.repeat(200)
    const deepLongKeyJsonText = `${`{"${longPropertyKey}":`.repeat(150)}1${'}'.repeat(150)}`
    const deepLongKeyTree = buildBuiltJsonTree(deepLongKeyJsonText)
    let deepCursorNode = deepLongKeyTree
    while (deepCursorNode.jsonTreeChildNodes.length > 0) deepCursorNode = deepCursorNode.jsonTreeChildNodes[0]!
    expect(deepCursorNode.jsonTreeNodePathKey.length).toBeLessThan(300)

    // Large flat array bounds total tree nodes and initial React render slice.
    const hugeFlatArrayJsonText = `[${Array.from({ length: 30_000 }, () => '1').join(',')}]`
    const hugeFlatArrayTree = buildBuiltJsonTree(hugeFlatArrayJsonText)
    expect(hugeFlatArrayTree.jsonTreeChildNodes.length).toBe(papelizJsonTreeMaxNodeCount - 1)
    expect(hugeFlatArrayTree.jsonTreeBranchTruncationReason).toBe('max-nodes')
    expect(describePapelizJsonTreeBranchSize(hugeFlatArrayTree)).toBe('30000 items')

    const renderedHugeArrayMarkup = renderToStaticMarkup(createElement(PapelizJsonTreeView, { jsonTreeTopNode: hugeFlatArrayTree }))
    const renderedListItemCount = (renderedHugeArrayMarkup.match(/<li\b/g) ?? []).length
    // Root row + initial render slice + "Show more" row + omitted-for-speed row.
    expect(renderedListItemCount).toBeLessThanOrEqual(papelizJsonTreeInitialRenderChildSliceSize + 5)
    expect(renderedHugeArrayMarkup).toContain('Show more')
    expect(renderedHugeArrayMarkup).toContain('omitted for speed')

    const renderedDeepTreeMarkup = renderToStaticMarkup(createElement(PapelizJsonTreeView, { jsonTreeTopNode: deeplyNestedTree }))
    expect(renderedDeepTreeMarkup).toContain('JSON tree')
  })

  it('says how big a closed branch is', () => {
    const jsonTreeTopNode = buildBuiltJsonTree('{"one": {"a": 1}, "many": [1, 2, 3], "nothing": {}}')
    expect(jsonTreeTopNode.jsonTreeChildNodes.map(describePapelizJsonTreeBranchSize)).toEqual(['1 key', '3 items', 'empty'])
    expect(describePapelizJsonTreeBranchSize(jsonTreeTopNode)).toBe('3 keys')
  })

  it('gives where it stops instead of a tree when the file doesn’t parse', () => {
    expect(buildPapelizJsonTree('{\n  "a": 1,\n  "b": \n}')).toEqual({
      jsonTreeBuildOutcome: 'parse-problem',
      jsonParseProblem: expect.objectContaining({ jsonParseProblemLineNumber: 4, jsonParseProblemColumnNumber: 1 }),
    })
  })
})
