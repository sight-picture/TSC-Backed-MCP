import { SourceUnreadableError } from '../core/request-errors.js';
import type { TextChange } from '../core/types.js';
import type { TsIdentifier, TsModule, TsNode, TsSourceFile, TsSpan } from './ts-types.js';

type Binding = {
  name: TsIdentifier;
  kind: 'default' | 'named' | 'namespace' | 'importEquals';
  importedName: string;
  typeOnly: boolean;
};

function exportedName(ts: TsModule, node: TsNode) {
  if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) return node.text;
}

export function importSyntax(ts: TsModule, source: TsSourceFile, node: TsNode) {
  const bindings: Binding[] = [];
  const add = (name: TsNode | undefined, kind: Binding['kind'], typeOnly: boolean, property?: TsNode) => {
    const importedName = kind === 'default' ? 'default' : kind !== 'named' ? '*' :
      property ? exportedName(ts, property) : name && exportedName(ts, name);
    if (!name || !ts.isIdentifier(name) || importedName === undefined) {
      throw new SourceUnreadableError(`cannot identify import binding in ${source.fileName} at ${node.getStart(source)}`);
    }
    bindings.push({ name, kind, importedName, typeOnly });
  };
  if (ts.isImportEqualsDeclaration(node)) {
    if (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) return;
    add(ts.getNameOfDeclaration(node), 'importEquals', node.isTypeOnly);
    const ref = node.moduleReference;
    const target = ts.isExternalModuleReference(ref) ? ref.expression : ref;
    const specifier = ts.isStringLiteralLike(target) ? target.text : source.text.slice(target.getStart(source), target.end);
    return { specifier, bindings };
  }
  const jsdoc = ts.isJSDocImportTag(node);
  if (!jsdoc && !ts.isImportDeclaration(node)) return;
  const clause = node.importClause;
  if (!clause) return;
  const typeOnly = jsdoc || clause.isTypeOnly;
  if (clause.name) add(clause.name, 'default', typeOnly);
  const named = clause.namedBindings;
  if (named && ts.isNamespaceImport(named)) add(ts.getNameOfDeclaration(named), 'namespace', typeOnly);
  if (named && ts.isNamedImports(named)) {
    for (const element of named.elements) add(ts.getNameOfDeclaration(element), 'named', typeOnly || element.isTypeOnly, element.propertyName);
  }
  if (!bindings.length) return;
  if (!ts.isStringLiteralLike(node.moduleSpecifier)) {
    throw new SourceUnreadableError(`cannot identify import module in ${source.fileName} at ${node.getStart(source)}`);
  }
  return { specifier: node.moduleSpecifier.text, bindings };
}

export type ImportIdentity = {
  moduleSpecifier: string;
  importedName: string;
  localName: string;
  importForm: Binding['kind'] | 'require';
  typeOnly: boolean;
};

function bindingsOf(ts: TsModule, source: TsSourceFile) {
  const result: ImportIdentity[] = [];
  ts.forEachChild(source, node => {
    if (ts.isImportEqualsDeclaration(node) &&
        (!ts.isExternalModuleReference(node.moduleReference) || !ts.isStringLiteralLike(node.moduleReference.expression))) return;
    const group = importSyntax(ts, source, node);
    if (group) {
      for (const { name, importedName, kind, typeOnly } of group.bindings) {
        result.push({ moduleSpecifier: group.specifier, importedName, localName: name.text, importForm: kind, typeOnly });
      }
    }
    if (!(source.flags & ts.NodeFlags.JavaScriptFile) || !ts.isVariableStatement(node)) return;
    ts.forEachChild(node, list => {
      if (!ts.isVariableDeclarationList(list)) return;
      ts.forEachChild(list, declaration => {
        if (!ts.isVariableDeclaration(declaration)) return;
        const { name, initializer: call } = declaration;
        if (!call || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression) || call.expression.text !== 'require' ||
            call.arguments.length !== 1 || !ts.isStringLiteralLike(call.arguments[0]!)) return;
        const moduleSpecifier = call.arguments[0]!.text;
        const add = (local: TsNode, importedName: string | undefined) => {
          if (ts.isIdentifier(local) && importedName !== undefined) {
            result.push({ moduleSpecifier, importedName, localName: local.text, importForm: 'require', typeOnly: false });
          }
        };
        if (ts.isIdentifier(name)) add(name, '*');
        if (ts.isObjectBindingPattern(name)) {
          for (const element of name.elements) {
            if (ts.isBindingElement(element) && !element.dotDotDotToken) {
              add(element.name, exportedName(ts, element.propertyName ?? element.name));
            }
          }
        }
      });
    });
  });
  return result;
}

function identifierAt(ts: TsModule, source: TsSourceFile, start: number, length: number) {
  let current: TsNode | undefined = source;
  while (current) {
    if (ts.isIdentifier(current) && current.end === start + length && current.getStart(source) === start) return current;
    current = ts.forEachChild(current, child => child.getFullStart() <= start && child.end >= start + length ? child : undefined);
  }
}

/** Compare complete syntax trees: a compiler insertion can be just a comma and a name. */
export function addedImport(ts: TsModule, source: TsSourceFile, span: TsSpan, changes: TextChange[], after: string) {
  const original = identifierAt(ts, source, span.start, span.length);
  if (!original) return;
  const parsed = ts.createSourceFile(source.fileName, after, ts.ScriptTarget.Latest, true);
  const prior = new Map<string, number>();
  for (const binding of bindingsOf(ts, source)) {
    const key = JSON.stringify(binding);
    prior.set(key, (prior.get(key) ?? 0) + 1);
  }
  let added: ImportIdentity | undefined;
  for (const binding of bindingsOf(ts, parsed)) {
    const key = JSON.stringify(binding);
    const count = prior.get(key);
    if (count === undefined) {
      if (added) return;
      added = binding;
    } else if (count === 1) prior.delete(key);
    else prior.set(key, count - 1);
  }
  if (!added || prior.size) return;
  let offset = span.start;
  for (const { span: edit, newText } of changes) {
    if (edit.start + edit.length <= span.start) offset += newText.length - edit.length;
    else if (edit.start < span.start + span.length) return;
  }
  const use = identifierAt(ts, parsed, offset, span.length);
  if (!use || use.text !== original.text) return;
  const parent = use.parent;
  const qualifier = ts.isPropertyAccessExpression(parent) && parent.name === use ? parent.expression :
    ts.isQualifiedName(parent) && parent.right === use ? parent.left : undefined;
  if (!qualifier) return added.localName === use.text ? added : undefined;
  if (added.importedName === '*' && ts.isIdentifier(qualifier) && qualifier.text === added.localName &&
      changes.some(c => c.span.start === span.start && c.newText === qualifier.text + '.')) return added;
}
