import { LineIndex, codeIdentifiers, scanCodeIdentifiers, type Token } from '../core/position.js';
import type { TsModule, TsNode, TsSourceFile } from './ts-types.js';

type PositionCompiler = Pick<
  TsModule,
  | 'LanguageVariant'
  | 'SyntaxKind'
  | 'isJsxElement'
  | 'isJsxSelfClosingElement'
  | 'isJsxFragment'
  | 'isIdentifier'
  | 'isPrivateIdentifier'
  | 'forEachChild'
>;

/** Reuse the Program's slash grammar and JSX classification while retaining the pure scanner's source spellings. */
export function sourcePositions(ts: PositionCompiler, source: TsSourceFile): { index: LineIndex; tokens: Token[] } {
  const index = new LineIndex(source.text);
  const scanned = scanCodeIdentifiers(source.text);
  const containsJsx = (node: TsNode): boolean | undefined =>
    ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node) ||
    ts.forEachChild(node, containsJsx);
  if (!scanned.hasCodeSlash && (source.languageVariant !== ts.LanguageVariant.JSX || !containsJsx(source))) {
    return { index, tokens: scanned.tokens };
  }

  const tokens: Token[] = [];
  const visit = (node: TsNode): void => {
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
