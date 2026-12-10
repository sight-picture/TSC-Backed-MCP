import { LineIndex, codeIdentifiers, type Token } from '../core/position.js';

interface SourceNode {
  kind: number;
  end: number;
  getStart(source: PositionSource): number;
  getChildren(source: PositionSource): SourceNode[];
}

interface PositionSource extends SourceNode {
  text: string;
  languageVariant: number;
}

interface PositionCompiler {
  LanguageVariant: { JSX: number };
  SyntaxKind: { FirstKeyword: number; LastKeyword: number; JSDoc: number };
  isJsxElement(node: SourceNode): boolean;
  isJsxSelfClosingElement(node: SourceNode): boolean;
  isJsxFragment(node: SourceNode): boolean;
  isIdentifier(node: SourceNode): boolean;
  isPrivateIdentifier(node: SourceNode): boolean;
  forEachChild(node: SourceNode, visit: (child: SourceNode) => boolean | undefined): boolean | undefined;
}

/** Reuse the Program's JSX classification while retaining the pure scanner's source spellings. */
export function sourcePositions(ts: PositionCompiler, source: PositionSource): { index: LineIndex; tokens: Token[] } {
  const index = new LineIndex(source.text);
  const containsJsx = (node: SourceNode): boolean | undefined =>
    ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node) ||
    ts.forEachChild(node, containsJsx);
  if (source.languageVariant !== ts.LanguageVariant.JSX || !containsJsx(source)) {
    return { index, tokens: codeIdentifiers(source.text) };
  }

  const tokens: Token[] = [];
  const visit = (node: SourceNode): void => {
    // getChildren includes JSDoc; its names are documentation, never source positions.
    if (node.kind === ts.SyntaxKind.JSDoc) return;
    const children = node.getChildren(source);
    if (children.length > 0) {
      for (const child of children) visit(child);
      return;
    }
    if (!ts.isIdentifier(node) && !ts.isPrivateIdentifier(node) &&
        !(node.kind >= ts.SyntaxKind.FirstKeyword && node.kind <= ts.SyntaxKind.LastKeyword)) return;
    const start = node.getStart(source);
    if (start >= node.end) return;
    // Do not use node.text: decoded escapes and JSX hyphenated names change token spellings.
    for (const token of codeIdentifiers(source.text.slice(start, node.end))) {
      tokens.push({ start: start + token.start, end: start + token.end, text: token.text });
    }
  };
  visit(source);
  return { index, tokens };
}
