import { jsonLanguage } from '@codemirror/lang-json'
import { findPapelizJsonParseProblem, removePapelizJsonByteOrderMark, type PapelizJsonParseProblem } from './papeliz-json-parse-problem'

// A node of the JSON grammar's syntax tree.
type PapelizJsonSyntaxNode = ReturnType<typeof jsonLanguage.parser.parse>['topNode']

// A JSON file as a read-only tree, for showing a file without editing it (a template's files before
// Use Template): each value built from the file's own text, so keys keep the file's order and
// numbers and strings read exactly as written (a long number isn't rounded, a string keeps its
// escapes). In a vault, JSON opens in MD Code only.

export type PapelizJsonTreeValueKind = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null'

export const papelizJsonTreeMaxDepth = 128
export const papelizJsonTreeMaxNodeCount = 10_000

export interface PapelizJsonTreeNode {
  // Compact unique incremental node ID (`parentId + "/" + childIndex`, rooted at "0"), avoiding
  // duplicate-key collisions and quadratic path-key growth on deeply nested JSON.
  jsonTreeNodePathKey: string
  // The property's name (its escapes read), the item's index, or null for the file's top value.
  jsonTreeNodeLabel: string | null
  jsonTreeNodeLabelKind: 'property' | 'array-index' | 'top-value'
  jsonTreeValueKind: PapelizJsonTreeValueKind
  // A string, number, true, false or null as written; empty for an object or array.
  jsonTreeValueSourceText: string
  jsonTreeChildNodes: PapelizJsonTreeNode[]
  jsonTreeBranchOmittedChildCount?: number
  jsonTreeBranchTruncationReason?: 'max-depth' | 'max-nodes'
}

export type PapelizJsonTreeBuildResult =
  | { jsonTreeBuildOutcome: 'built'; jsonTreeTopNode: PapelizJsonTreeNode }
  | { jsonTreeBuildOutcome: 'parse-problem'; jsonParseProblem: PapelizJsonParseProblem }

const papelizJsonTreeValueKindsBySyntaxName: Record<string, PapelizJsonTreeValueKind> = {
  Object: 'object',
  Array: 'array',
  String: 'string',
  Number: 'number',
  True: 'boolean',
  False: 'boolean',
  Null: 'null',
}

interface PapelizJsonTreeBuildFrame {
  parentTreeNode: PapelizJsonTreeNode
  parentSyntaxNode: PapelizJsonSyntaxNode
  parentNodeDepth: number
}

function findFirstJsonValueSyntaxNode(parentSyntaxNode: PapelizJsonSyntaxNode): PapelizJsonSyntaxNode | null {
  for (let childSyntaxNode = parentSyntaxNode.firstChild; childSyntaxNode !== null; childSyntaxNode = childSyntaxNode.nextSibling) {
    if (papelizJsonTreeValueKindsBySyntaxName[childSyntaxNode.name] !== undefined) return childSyntaxNode
  }
  return null
}

function createJsonTreeNodeShell(
  jsonText: string,
  jsonValueSyntaxNode: PapelizJsonSyntaxNode,
  jsonTreeNodePathKey: string,
  jsonTreeNodeLabel: string | null,
  jsonTreeNodeLabelKind: PapelizJsonTreeNode['jsonTreeNodeLabelKind'],
): PapelizJsonTreeNode {
  const jsonTreeValueKind = papelizJsonTreeValueKindsBySyntaxName[jsonValueSyntaxNode.name] ?? 'null'
  return {
    jsonTreeNodePathKey,
    jsonTreeNodeLabel,
    jsonTreeNodeLabelKind,
    jsonTreeValueKind,
    jsonTreeValueSourceText: jsonTreeValueKind === 'object' || jsonTreeValueKind === 'array' ? '' : jsonText.slice(jsonValueSyntaxNode.from, jsonValueSyntaxNode.to),
    jsonTreeChildNodes: [],
  }
}

export function buildPapelizJsonTree(jsonFileText: string): PapelizJsonTreeBuildResult {
  const jsonParseProblem = findPapelizJsonParseProblem(jsonFileText)
  if (jsonParseProblem !== null) return { jsonTreeBuildOutcome: 'parse-problem', jsonParseProblem }
  const jsonText = removePapelizJsonByteOrderMark(jsonFileText)
  const jsonTopValueSyntaxNode = findFirstJsonValueSyntaxNode(jsonLanguage.parser.parse(jsonText).topNode)
  // JSON.parse took it, so the grammar finds its one value.
  if (jsonTopValueSyntaxNode === null) {
    return { jsonTreeBuildOutcome: 'parse-problem', jsonParseProblem: { jsonParseProblemOffset: 0, jsonParseProblemLineNumber: 1, jsonParseProblemColumnNumber: 1 } }
  }

  const jsonTreeTopNode = createJsonTreeNodeShell(jsonText, jsonTopValueSyntaxNode, '0', null, 'top-value')
  let builtJsonTreeNodeCount = 1

  const pendingBuildFrames: PapelizJsonTreeBuildFrame[] = []
  if (jsonTreeTopNode.jsonTreeValueKind === 'object' || jsonTreeTopNode.jsonTreeValueKind === 'array') {
    pendingBuildFrames.push({ parentTreeNode: jsonTreeTopNode, parentSyntaxNode: jsonTopValueSyntaxNode, parentNodeDepth: 0 })
  }

  // Breadth-first iterative expansion keeps call-stack usage O(1), enforces depth and total node
  // caps, and builds upper levels before any deeply nested subtree can exhaust the node budget.
  let frameCursorIndex = 0
  while (frameCursorIndex < pendingBuildFrames.length) {
    const { parentTreeNode, parentSyntaxNode, parentNodeDepth } = pendingBuildFrames[frameCursorIndex]!
    frameCursorIndex += 1
    const isDepthCapReached = parentNodeDepth >= papelizJsonTreeMaxDepth
    let omittedChildCount = 0
    let truncationReason: 'max-depth' | 'max-nodes' | undefined
    let childIndex = 0

    if (parentTreeNode.jsonTreeValueKind === 'object') {
      for (let propertySyntaxNode = parentSyntaxNode.firstChild; propertySyntaxNode !== null; propertySyntaxNode = propertySyntaxNode.nextSibling) {
        if (propertySyntaxNode.name !== 'Property') continue
        const propertyNameSyntaxNode = propertySyntaxNode.getChild('PropertyName')
        const propertyValueSyntaxNode = findFirstJsonValueSyntaxNode(propertySyntaxNode)
        if (propertyNameSyntaxNode === null || propertyValueSyntaxNode === null) continue
        if (isDepthCapReached) {
          omittedChildCount += 1
          truncationReason = 'max-depth'
          continue
        }
        if (builtJsonTreeNodeCount >= papelizJsonTreeMaxNodeCount) {
          omittedChildCount += 1
          truncationReason = 'max-nodes'
          continue
        }
        const propertyName = JSON.parse(jsonText.slice(propertyNameSyntaxNode.from, propertyNameSyntaxNode.to)) as string
        const childTreeNode = createJsonTreeNodeShell(
          jsonText,
          propertyValueSyntaxNode,
          `${parentTreeNode.jsonTreeNodePathKey}/${childIndex}`,
          propertyName,
          'property',
        )
        childIndex += 1
        builtJsonTreeNodeCount += 1
        parentTreeNode.jsonTreeChildNodes.push(childTreeNode)
        if (childTreeNode.jsonTreeValueKind === 'object' || childTreeNode.jsonTreeValueKind === 'array') {
          pendingBuildFrames.push({ parentTreeNode: childTreeNode, parentSyntaxNode: propertyValueSyntaxNode, parentNodeDepth: parentNodeDepth + 1 })
        }
      }
    } else if (parentTreeNode.jsonTreeValueKind === 'array') {
      for (let itemSyntaxNode = parentSyntaxNode.firstChild; itemSyntaxNode !== null; itemSyntaxNode = itemSyntaxNode.nextSibling) {
        if (papelizJsonTreeValueKindsBySyntaxName[itemSyntaxNode.name] === undefined) continue
        if (isDepthCapReached) {
          omittedChildCount += 1
          truncationReason = 'max-depth'
          continue
        }
        if (builtJsonTreeNodeCount >= papelizJsonTreeMaxNodeCount) {
          omittedChildCount += 1
          truncationReason = 'max-nodes'
          continue
        }
        const childTreeNode = createJsonTreeNodeShell(
          jsonText,
          itemSyntaxNode,
          `${parentTreeNode.jsonTreeNodePathKey}/${childIndex}`,
          String(childIndex),
          'array-index',
        )
        childIndex += 1
        builtJsonTreeNodeCount += 1
        parentTreeNode.jsonTreeChildNodes.push(childTreeNode)
        if (childTreeNode.jsonTreeValueKind === 'object' || childTreeNode.jsonTreeValueKind === 'array') {
          pendingBuildFrames.push({ parentTreeNode: childTreeNode, parentSyntaxNode: itemSyntaxNode, parentNodeDepth: parentNodeDepth + 1 })
        }
      }
    }

    if (omittedChildCount > 0 && truncationReason !== undefined) {
      parentTreeNode.jsonTreeBranchOmittedChildCount = omittedChildCount
      parentTreeNode.jsonTreeBranchTruncationReason = truncationReason
    }
  }

  return { jsonTreeBuildOutcome: 'built', jsonTreeTopNode }
}

// What a closed object or array says about itself: "3 keys", "1 item", "empty".
export function describePapelizJsonTreeBranchSize(jsonTreeNode: PapelizJsonTreeNode): string {
  const jsonTreeChildCount = jsonTreeNode.jsonTreeChildNodes.length + (jsonTreeNode.jsonTreeBranchOmittedChildCount ?? 0)
  if (jsonTreeChildCount === 0) return 'empty'
  if (jsonTreeNode.jsonTreeValueKind === 'object') return `${jsonTreeChildCount} ${jsonTreeChildCount === 1 ? 'key' : 'keys'}`
  return `${jsonTreeChildCount} ${jsonTreeChildCount === 1 ? 'item' : 'items'}`
}
