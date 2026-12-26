import fs from 'node:fs';
import { dirname } from 'node:path';
import { ScriptVersions, createHostConfig } from './snapshot-host.js';
import { readConfigTracked, resolveReferencePath, type ConfigInputs } from './config-inputs.js';
import { EmptyGraphError, resolveGraph, type ConfigNode } from '../core/tsconfig-graph.js';
import { normalizePath, pathKey } from '../core/paths.js';
import { sourcePositions } from './source-positions.js';
import { LineIndex } from '../core/position.js';
import { buildKindNamer } from '../core/syntax-kind-names.js';
import { branchCounts, complexityScore, countDecision, type BranchCounts, type Decision } from '../analysis/complexity.js';
import { cohesion } from '../analysis/cohesion.js';
import { cutUnits } from '../core/text.js';
import { InvalidTsconfigError, SourceUnreadableError } from '../core/request-errors.js';
import type {
  TsChecker, TsNode, TsLanguageService, TsModule, TsProgram, TsSignatureDeclaration, TsSourceFile, TsSymbol, TsType,
} from './ts-types.js';

// Request-scoped program sync. Without `getProjectVersion`, EVERY LanguageService call (and every
// getProgram) runs TypeScript's full host-data sync: one getScriptVersion — a statSync — per
// program file. Loops that make one LS call per file or per hit therefore paid O(files × program)
// stats per request. Inside a worker request (beginRequest..endRequest) the host reports a project
// version instead, so TypeScript syncs once per request per project and memoizes the program for
// the rest of that request: one disk snapshot per request (peer writes landing mid-request are
// seen by the next request). The epoch only ever increases, so it can never equal a stale
// `lastProjectVersion` TypeScript remembers from an earlier request. Every request bumps it, so an
// `invalidate` (its own request) forces the next LS call anywhere — including one resuming after a
// yield — to resync. Outside any request the host reports no version and keeps the full per-call
// sync, so direct ProjectHost users (tests writing disk between calls) never see a memoized program.
let epoch = 0;
let inFlight = 0;

/** Open a request scope: programs sync at most once per project until the scope's next change. */
export function beginRequest(): void {
  epoch++;
  inFlight++;
}

/** Close a scope opened by beginRequest (call from a `finally`). */
export function endRequest(): void {
  inFlight--;
}

/**
 * Requests currently open (begun, not yet ended), including ones paused at an `await`. Eviction
 * runs only when this is 0: a paused request may hold a LanguageService it will resume using.
 */
export function requestsInFlight(): number {
  return inFlight;
}

// Monotonic use stamp shared by every ProjectHost in the process: comparing two projects' stamps
// orders them by last use (LRU eviction, worker/context.ts enforceCap). A counter, not a clock, so
// two uses in the same millisecond still order.
let useClock = 0;

export class ProjectHost {
  #ls: TsLanguageService | undefined;
  #lastUsed = 0;
  #node: ConfigNode;
  #inputs: ConfigInputs | undefined;
  // Bumped whenever `node` is swapped, so a refresh mid-request (e.g. ownerOf's retry for a newly
  // created file) changes the project version and the next LS call sees the new fileNames/options.
  #gen = 0;
  readonly versions = new ScriptVersions();

  constructor(
    private readonly ts: TsModule,
    node: ConfigNode,
    inputs?: ConfigInputs,
  ) {
    this.#node = node;
    this.#inputs = inputs;
  }

  /** The CURRENT config-derived node (swapped by refresh); never cache its fileNames. */
  get node(): ConfigNode {
    return this.#node;
  }

  /** What `node` was read from; undefined when unknown (then every refresh re-reads). */
  get inputs(): ConfigInputs | undefined {
    return this.#inputs;
  }

  /**
   * Swap in a freshly read config (same tsconfig path): the LanguageService host reads
   * `node` on every call, so the new fileNames/options are seen on its next program sync.
   */
  refresh(next: ConfigNode, inputs?: ConfigInputs): void {
    this.#node = next;
    this.#inputs = inputs;
    this.#gen++;
  }

  // Materialize the LanguageService ONLY. Program/TypeChecker come from
  // getProgram(): a separate createProgram would double type-check cost and go
  // stale the moment the LanguageService rebuilt.
  materialize(): void {
    if (this.#ls) return;
    const ts = this.ts;
    const host = {
      ...createHostConfig(() => this.#node.fileNames, dirname(this.#node.path), this.versions),
      // Truthy and unchanged => TypeScript skips the host sync; undefined => full sync (see epoch).
      getProjectVersion: () => (inFlight > 0 ? `${epoch}:${this.#gen}` : undefined),
      getCompilationSettings: () => this.#node.options ?? {},
      // ts.sys.readFile strips a leading BOM: the ONE text source shared with FileWriter.read
      // (amendment A1), so spans computed here are valid offsets into what apply splices.
      getScriptSnapshot: (f: string) => {
        const text = ts.sys.readFile(f);
        return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
      },
      getDefaultLibFileName: (o: unknown) => ts.getDefaultLibFilePath(o),
      fileExists: ts.sys.fileExists,
      readFile: ts.sys.readFile,
      readDirectory: ts.sys.readDirectory,
      directoryExists: ts.sys.directoryExists,
      getDirectories: ts.sys.getDirectories,
    };
    this.#ls = ts.createLanguageService(host, ts.createDocumentRegistry());
  }

  getLanguageService(): TsLanguageService {
    this.materialize();
    this.#lastUsed = ++useClock;
    return this.#ls!;
  }

  /** True while a LanguageService is held (materialized and not since evicted). */
  get materialized(): boolean {
    return this.#ls !== undefined;
  }

  /** The use stamp of the last getLanguageService/getProgram call; 0 = never used. Larger = more recent. */
  get lastUsed(): number {
    return this.#lastUsed;
  }

  /**
   * Release the LanguageService (and the Program it holds); the next getLanguageService
   * re-materializes from disk. `versions` is KEPT: an `invalidate` bump recorded before eviction
   * must still distinguish a same-size, same-tick write after re-materialization. Returns whether
   * anything was released.
   */
  evict(): boolean {
    if (this.#ls === undefined) return false;
    const ls = this.#ls;
    this.#ls = undefined;
    ls.dispose();
    return true;
  }

  sourceFile(file: string): TsSourceFile {
    return this.requireSource(this.getProgram(), file);
  }

  private requireSource(program: TsProgram, file: string): TsSourceFile {
    const source = programSource(program, file);
    if (source === undefined) {
      throw new SourceUnreadableError(`cannot read ${file}: project ${this.node.path} lists it but no source text is available`);
    }
    return source;
  }

  private programMembers() {
    const program = this.getProgram();
    const roots = new Set(this.node.fileNames.map((file) => this.requireSource(program, file)));
    const members = new Map<string, TsSourceFile>();
    for (const source of program.getSourceFiles()) {
      if (!roots.has(source) && (program.isSourceFileDefaultLibrary(source) || program.isSourceFileFromExternalLibrary(source))) continue;
      members.set(pathKey(source.fileName), source);
    }
    const sources = new Map([...members].map(([key, source]) => [key, source.fileName]));
    const aliases = physicalSourceLookup(program);
    const eligibleAliases = (file: string) =>
      aliases(file).map((source) => source.fileName).filter((name) => sources.has(pathKey(name)));
    return { program, members, sources, aliases, eligibleAliases };
  }

  moduleGraph(): ModuleGraph {
    const { program, members, sources, aliases, eligibleAliases } = this.programMembers();
    const facts: ModuleFact[] = [];
    for (const source of members.values()) {
      scanModules(this.ts, program, source, this.node.path, sources, aliases, facts);
    }
    return { sources, aliases: eligibleAliases, facts, incomplete: facts.some((fact) => fact.incomplete) };
  }

  complexityMetrics() {
    const { members, sources, eligibleAliases } = this.programMembers();
    const kindName = buildKindNamer(this.ts.SyntaxKind);
    const facts: ComplexityFact[] = [];
    for (const source of members.values()) {
      scanComplexity(this.ts, source, kindName, facts);
    }
    return { sources, aliases: eligibleAliases, facts };
  }

  cohesionMetrics() {
    const { program, members, sources, eligibleAliases } = this.programMembers();
    const checker = program.getTypeChecker();
    const kindName = buildKindNamer(this.ts.SyntaxKind);
    const facts: CohesionFact[] = [];
    for (const source of members.values()) {
      scanCohesion(this.ts, checker, source, kindName, facts);
    }
    return { sources, aliases: eligibleAliases, facts };
  }

  sourcePositions(file: string): ReturnType<typeof sourcePositions> {
    return sourcePositions(this.ts, this.sourceFile(file));
  }

  getProgram(): TsProgram {
    return this.getLanguageService().getProgram()!;
  }
}

function metricSite(
  ts: TsModule, source: TsSourceFile, index: LineIndex, kindName: (kind: number) => string,
  node: TsNode & { name?: TsNode },
) {
  const start = node.getStart(source);
  const name = node.name;
  return {
    source: source.fileName, kind: kindName(node.kind), start, length: node.end - start,
    name: node.kind === ts.SyntaxKind.Constructor ? 'constructor' :
      name ? source.text.slice(name.getStart(source), name.end) : null,
    ...index.positionAt(start),
  };
}

type ComplexityFact = ReturnType<typeof metricSite> & { branches: BranchCounts; score: number };
type CohesionFact = ReturnType<typeof metricSite> & ReturnType<typeof cohesion>;

function decisionAt(ts: TsModule, node: TsNode): Decision | undefined {
  const k = ts.SyntaxKind;
  switch (node.kind) {
    case k.IfStatement: return 'if';
    case k.ForStatement:
    case k.ForInStatement:
    case k.ForOfStatement:
    case k.WhileStatement:
    case k.DoStatement: return 'loop';
    case k.CaseClause: return 'case';
    case k.CatchClause: return 'catch';
    case k.ConditionalExpression: return 'ternary';
  }
  if (ts.isBinaryExpression(node)) {
    switch (node.operatorToken.kind) {
      case k.AmpersandAmpersandToken: return 'and';
      case k.BarBarToken: return 'or';
      case k.QuestionQuestionToken: return 'nullish';
    }
  }
  return undefined;
}

function scanComplexity(ts: TsModule, source: TsSourceFile, kindName: (kind: number) => string, facts: ComplexityFact[]) {
  if (source.isDeclarationFile) return;
  const index = new LineIndex(source.text);
  const stack: { node: TsNode; current: BranchCounts | undefined }[] = [{ node: source, current: undefined }];
  const first = facts.length;
  while (stack.length) {
    const { node, current } = stack.pop()!;
    const callable = ts.isFunctionLike(node) && node.body ? node : undefined;
    const branches = callable ? branchCounts() : current;
    if (callable) {
      facts.push({ ...metricSite(ts, source, index, kindName, callable), branches: branches!, score: 0 });
    } else if (current) {
      const decision = decisionAt(ts, node);
      if (decision) countDecision(current, decision);
    }
    ts.forEachChild(node, (child) => {
      // Computed names and decorators execute in the surrounding scope.
      if (callable && callable.parameters.includes(child)) {
        ts.forEachChild(child, (part) => {
          stack.push({ node: part, current: part.kind === ts.SyntaxKind.Decorator ? current : branches });
        });
      } else {
        stack.push({ node: child, current: child === callable?.body ? branches : current });
      }
    });
  }
  for (let i = first; i < facts.length; i++) {
    const fact = facts[i]!;
    fact.score = complexityScore(fact.branches);
  }
}

function scanCohesion(
  ts: TsModule, checker: TsChecker, source: TsSourceFile, kindName: (kind: number) => string, facts: CohesionFact[],
) {
  if (source.isDeclarationFile) return;
  const index = new LineIndex(source.text);
  const stack: TsNode[] = [source];
  while (stack.length) {
    const node = stack.pop()!;
    // A class in a declared namespace inherits its ambient context without a declare modifier.
    if ((ts.isModuleDeclaration(node) || ts.isClassLike(node)) && ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Ambient) {
      continue;
    }
    if (ts.isClassLike(node)) {
      const ids = new Map<TsSymbol, number>();
      const methods: Set<number>[] = [];
      ts.forEachChild(node, (member) => {
        if (ts.isMethodDeclaration(member) && member.body && !(ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static)) {
          methods.push(methodFields(ts, checker, member, ids));
        }
      });
      facts.push({ ...metricSite(ts, source, index, kindName, node), ...cohesion(methods) });
    }
    ts.forEachChild(node, (child) => { stack.push(child); });
  }
}

function instanceField(ts: TsModule, checker: TsChecker, symbol: TsSymbol | undefined) {
  if (!symbol) return;
  const roots = checker.getRootSymbols(symbol);
  const field = roots[0];
  if (!field || roots.some((root) => root !== field)) return;
  const { Static, Accessor } = ts.ModifierFlags;
  if (field.declarations?.some((node) =>
    ts.isParameterPropertyDeclaration(node, node.parent) ||
    (ts.isPropertyDeclaration(node) && !(ts.getCombinedModifierFlags(node) & (Static | Accessor))))) {
    return field;
  }
}

function keyedProperty(ts: TsModule, checker: TsChecker, receiver: TsType, key: TsNode) {
  // Literal property names in patterns are declarations. Their location type can be
  // the field's value type, so read the compiler's normalized literal text directly.
  const type = checker.getNonNullableType(receiver);
  if (ts.isStringLiteralLike(key) || ts.isNumericLiteral(key)) return checker.getPropertyOfType(type, key.text);
  const literal = checker.getTypeAtLocation(key);
  if (literal.isStringLiteral() || literal.isNumberLiteral()) {
    return checker.getPropertyOfType(type, String(literal.value));
  }
}

function namedProperty(ts: TsModule, checker: TsChecker, receiver: TsType, name: TsNode) {
  if (ts.isIdentifier(name)) return checker.getPropertyOfType(receiver, name.text);
  return keyedProperty(ts, checker, receiver, ts.isComputedPropertyName(name) ? name.expression : name);
}

// The checker treats the left of a nested default as a new assignment and reads
// its fallback type. Carry the enclosing source through that subtree instead.
function assignmentFields(
  ts: TsModule, checker: TsChecker, target: TsNode, defaults: Set<TsNode>, add: (symbol: TsSymbol | undefined) => void,
) {
  // Undefined delegates to the checker. Null means the enclosing source was unresolved.
  const stack: { pattern: TsNode; source?: TsType | null }[] = [{ pattern: target }];
  while (stack.length) {
    const { pattern, source } = stack.pop()!;
    const descend = (child: TsNode, resolve: () => TsType | undefined) => {
      const fallback = ts.isBinaryExpression(child) && child.operatorToken.kind === ts.SyntaxKind.EqualsToken;
      const nested = fallback ? child.left : child;
      if (!ts.isObjectLiteralExpression(nested) && !ts.isArrayLiteralExpression(nested)) return;
      if (fallback) defaults.add(child);
      if (!fallback && source === undefined) {
        stack.push({ pattern: nested });
        return;
      }
      const type = source === null ? undefined : resolve();
      stack.push({ pattern: nested, source: type ? checker.getNonNullableType(type) : null });
    };
    if (ts.isArrayLiteralExpression(pattern)) {
      for (const [index, child] of pattern.elements.entries()) {
        descend(child, () => {
          const array = source ?? checker.getTypeOfAssignmentPattern(pattern);
          const element = checker.getPropertyOfType(array, String(index));
          return element ? checker.getTypeOfSymbolAtLocation(element, child) : array.getNumberIndexType();
        });
      }
    } else if (ts.isObjectLiteralExpression(pattern)) {
      ts.forEachChild(pattern, (child) => {
        if (!ts.isShorthandPropertyAssignment(child) && !ts.isPropertyAssignment(child)) return;
        const name = child.name;
        const property = source === null ? undefined
          : !source && ts.isIdentifier(name)
            ? checker.getPropertySymbolOfDestructuringAssignment(name)
            : namedProperty(ts, checker, source ?? checker.getTypeOfAssignmentPattern(pattern), name);
        add(property);
        if (ts.isPropertyAssignment(child)) {
          descend(child.initializer, () => property && checker.getTypeOfSymbolAtLocation(property, name));
        }
      });
    }
  }
}

function methodFields(ts: TsModule, checker: TsChecker, method: TsSignatureDeclaration, ids: Map<TsSymbol, number>) {
  const fields = new Set<number>();
  const add = (symbol: TsSymbol | undefined) => {
    const field = instanceField(ts, checker, symbol);
    if (!field) return;
    if (!ids.has(field)) ids.set(field, ids.size);
    fields.add(ids.get(field)!);
  };
  const defaults = new Set<TsNode>();
  const stack = [method.body!, ...method.parameters];
  while (stack.length) {
    const node = stack.pop()!;
    if (ts.isTypeNode(node) || node.kind === ts.SyntaxKind.Decorator || ts.isClassLike(node)) continue;
    if (ts.isFunctionLike(node) && node.kind !== ts.SyntaxKind.ArrowFunction) continue;
    if (ts.isPropertyAccessExpression(node)) {
      add(checker.getSymbolAtLocation(node.name));
    } else if (ts.isElementAccessExpression(node)) {
      add(keyedProperty(ts, checker, checker.getTypeAtLocation(node.expression), node.argumentExpression));
    } else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent) && !node.dotDotDotToken) {
      add(namedProperty(ts, checker, checker.getTypeAtLocation(node.parent), node.propertyName ?? node.name));
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && !defaults.has(node)) {
      assignmentFields(ts, checker, node.left, defaults, add);
    } else if (ts.isForOfStatement(node)) {
      assignmentFields(ts, checker, node.initializer, defaults, add);
    }
    ts.forEachChild(node, (child) => { stack.push(child); });
  }
  return fields;
}

type ModuleSite = {
  project: string;
  source: string;
  kind: 'import' | 'export' | 'importType' | 'importEquals' | 'dynamicImport' | 'require';
  typeOnly: boolean;
  start: number;
  length: number;
  line: number;
  character: number;
  src: string;
};

type Declaration = { file: string; line: number; character: number };
export type ModuleFact = ModuleSite & (
  | { resolution: 'file'; specifier: string; target: string; externalLibrary: boolean; incomplete: boolean }
  | { resolution: 'ambient'; specifier: string; ambient: string; declarations: Declaration[]; incomplete: true }
  | { resolution: 'unresolved'; specifier: string; incomplete: false }
  | { resolution: 'nonliteral'; expression: string; incomplete: false }
);

export type ModuleGraph = {
  sources: Map<string, string>;
  aliases(file: string): string[];
  facts: ModuleFact[];
  incomplete: boolean;
};

type ModuleUse = Pick<ModuleSite, 'kind' | 'typeOnly'> & { argument: TsNode };

function moduleUse(ts: TsModule, checker: TsChecker, node: TsNode): ModuleUse | undefined {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    const bindings = clause?.namedBindings;
    const typeOnly = !!clause?.isTypeOnly || (
      !clause?.name && !!bindings && ts.isNamedImports(bindings) &&
      bindings.elements.length > 0 && bindings.elements.every((element) => element.isTypeOnly)
    );
    return { kind: 'import', typeOnly, argument: node.moduleSpecifier };
  }
  if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
    const bindings = node.exportClause;
    const typeOnly = node.isTypeOnly || (
      !!bindings && ts.isNamedExports(bindings) && bindings.elements.length > 0 &&
      bindings.elements.every((element) => element.isTypeOnly)
    );
    return { kind: 'export', typeOnly, argument: node.moduleSpecifier };
  }
  if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
    return { kind: 'importEquals', typeOnly: node.isTypeOnly, argument: node.moduleReference.expression };
  }
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
    return { kind: 'importType', typeOnly: true, argument: node.argument.literal };
  }
  if (!ts.isCallExpression(node) || !node.arguments[0]) return;
  const argument = node.arguments[0];
  if (node.expression.kind === ts.SyntaxKind.ImportKeyword) return { kind: 'dynamicImport', typeOnly: false, argument };
  if (!ts.isIdentifier(node.expression) || node.expression.text !== 'require' || node.arguments.length !== 1) return;
  // A global declaration supplied by Node's types is a loader. A binding in executable
  // source (parameter, import, local variable or function) shadows that loader.
  const declarations = checker.getSymbolAtLocation(node.expression)?.declarations;
  if (declarations?.some((decl) => !decl.getSourceFile().isDeclarationFile)) return;
  return { kind: 'require', typeOnly: false, argument };
}

function ambientModule(ts: TsModule, checker: TsChecker, argument: TsNode) {
  const declarations: Declaration[] = [];
  let ambient: string | undefined;
  for (const decl of checker.getSymbolAtLocation(argument)?.declarations ?? []) {
    if (!ts.isModuleDeclaration(decl) || !ts.isStringLiteralLike(decl.name)) continue;
    const file = decl.getSourceFile();
    ambient = decl.name.text;
    declarations.push({ file: file.fileName, ...new LineIndex(file.text).positionAt(decl.name.getStart(file)) });
  }
  return ambient === undefined ? undefined : { ambient, declarations };
}

function scanModules(
  ts: TsModule,
  program: TsProgram,
  source: TsSourceFile,
  project: string,
  sources: Map<string, string>,
  aliases: (file: string) => TsSourceFile[],
  facts: ModuleFact[],
): void {
  const index = new LineIndex(source.text);
  const checker = program.getTypeChecker();
  const options = program.getCompilerOptions();
  const record = ({ kind, typeOnly, argument }: ModuleUse) => {
    const start = argument.getStart(source);
    const position = index.positionAt(start);
    const site = {
      project, source: source.fileName, kind, typeOnly, start, length: argument.end - start,
      ...position, src: cutUnits(index.lineText(position.line).trim(), 160),
    };
    if (!ts.isStringLiteralLike(argument)) {
      facts.push({ ...site, resolution: 'nonliteral', expression: source.text.slice(start, argument.end), incomplete: false });
      return;
    }
    const specifier = source.text.slice(start + 1, argument.end - 1);
    const mode = program.getModeForUsageLocation(source, argument);
    const { resolvedModule } = ts.resolveModuleName(argument.text, source.fileName, options, ts.sys, undefined, undefined, mode);
    if (!resolvedModule) {
      const ambient = ambientModule(ts, checker, argument);
      facts.push(ambient
        ? { ...site, resolution: 'ambient', specifier, ...ambient, incomplete: true }
        : { ...site, resolution: 'unresolved', specifier, incomplete: false });
      return;
    }
    const target = normalizePath(resolvedModule.resolvedFileName);
    const externalLibrary = !!resolvedModule.isExternalLibraryImport;
    const incomplete = !externalLibrary && !sources.has(pathKey(target)) &&
      !aliases(target).some((member) => sources.has(pathKey(member.fileName)));
    facts.push({ ...site, resolution: 'file', specifier, target, externalLibrary, incomplete });
  };
  const visit = (node: TsNode): void => {
    const use = moduleUse(ts, checker, node);
    if (use) record(use);
    ts.forEachChild(node, visit);
  };
  visit(source);
}

/** Read a tsconfig into its node only (see readConfigTracked for the parse contract). */
export function readConfigWith(ts: TsModule) {
  const read = readConfigTracked(ts);
  return (p: string): ConfigNode => read(p).node;
}

/**
 * A config that does not parse, as far as its text can still be read. TypeScript's tsconfig reader
 * recovers what it can from a syntax error, so `references` is what the file still names (resolved
 * exactly as readConfigTracked resolves it); undefined when no `references` array survives (the file
 * is missing, or too broken to name any). `detail` is then the compiler's text plus the stated
 * reason that whatever the config references is not loaded, so those projects are never dropped
 * silently.
 */
export function describeBrokenConfig(ts: TsModule, e: InvalidTsconfigError): { references?: string[]; detail: string } {
  const refs: unknown = ts.readConfigFile(e.configPath, ts.sys.readFile).config?.references;
  if (!Array.isArray(refs)) {
    return { detail: `${e.detail} (any projects it references are not loaded until it parses)` };
  }
  const paths = refs.map((r) => (r as { path?: unknown } | null)?.path).filter((p): p is string => typeof p === 'string');
  return { references: paths.map((p) => resolveReferencePath(ts, e.configPath, p)), detail: e.detail };
}

/**
 * Build the workspace's projects from disk. A NON-root tsconfig that cannot be read or parsed (a
 * syntax error, a stale `references` entry naming a missing file) is reported through `onBroken`
 * and skipped, so the rest of the graph still answers (spec: partial results). The `references`
 * its text still names are walked (describeBrokenConfig), so the projects below a broken
 * intermediate config still load; when none can be read, the reported detail says they are not
 * loaded. Without `onBroken` every failure throws. The ROOT failing still throws, and so does a
 * graph left with no file-bearing project because its projects are broken (their error, not "zero
 * projects").
 *
 * `lastGood` (a rebuild of a live table, see worker/context.ts refreshProjects) supplies the node a
 * broken NON-root config had before it broke: the config is still reported through `onBroken`, but
 * the project keeps that node, so it stays hosted (its files answer InvalidTsconfig, not NoOwner)
 * and its last-good `references` are still walked. Without it (or with no last-good node for the
 * path) a broken config gets a file-less node and has no host.
 */
export function buildProjects(
  ts: TsModule,
  rootTsconfig: string,
  onBroken?: (configPath: string, detail: string) => void,
  lastGood?: (configPath: string) => { node: ConfigNode; inputs?: ConfigInputs } | undefined,
): ProjectHost[] {
  return buildProjectTable(ts, rootTsconfig, onBroken, lastGood).projects;
}

export type ConfigTopology = { path: string; references: string[] | null }[];

export function buildProjectTable(
  ts: TsModule,
  rootTsconfig: string,
  onBroken?: (configPath: string, detail: string) => void,
  lastGood?: (configPath: string) => { node: ConfigNode; inputs?: ConfigInputs } | undefined,
): { projects: ProjectHost[]; topology: ConfigTopology } {
  const topology: ConfigTopology = [];
  const unknown = new Set<string>();
  const root = normalizePath(rootTsconfig);
  const read = readConfigTracked(ts);
  const inputs = new Map<string, ConfigInputs>();
  const broken: InvalidTsconfigError[] = [];
  const tolerant = (p: string): ConfigNode => {
    try {
      const r = read(p);
      inputs.set(pathKey(r.node.path), r.inputs);
      return r.node;
    } catch (e) {
      if (!onBroken || !(e instanceof InvalidTsconfigError) || pathKey(p) === pathKey(root)) throw e;
      const kept = lastGood?.(p);
      if (kept) {
        broken.push(e);
        if (kept.inputs) inputs.set(pathKey(kept.node.path), kept.inputs);
        return kept.node;
      }
      const { references, detail } = describeBrokenConfig(ts, e);
      if (!references) unknown.add(pathKey(p));
      broken.push(detail === e.detail ? e : new InvalidTsconfigError(e.configPath, detail));
      // No files: resolveGraph hosts nothing for it, but still walks (and cycle-checks) its references.
      return { path: normalizePath(p), references: references ?? [], fileNames: [] };
    }
  };
  let nodes: ConfigNode[];
  try {
    nodes = resolveGraph(root, (path) => {
      const node = tolerant(path);
      const references = new Map<string, string>();
      for (const ref of node.references) {
        if (!references.has(pathKey(ref))) references.set(pathKey(ref), ref);
      }
      topology.push({ path: node.path, references: unknown.has(pathKey(path)) ? null : [...references.values()] });
      return node;
    });
  } catch (e) {
    if (e instanceof EmptyGraphError && broken[0]) throw broken[0];
    throw e;
  }
  for (const e of broken) onBroken?.(e.configPath, e.detail);
  return { projects: nodes.map((n) => new ProjectHost(ts, n, inputs.get(pathKey(n.path)))), topology };
}

// Every project whose CURRENT Program contains `file` — the owner (file is one of its config
// roots) plus any sibling that pulls it in transitively via import. Program membership, not
// `ts.Symbol` identity: an imported file appears in `getSourceFiles()` even when it is not a
// config root of that project (test/project.test.ts:12-25), so this is the correct correlation
// for "which other projects already see this file", not "which one project owns it". The owner
// is always included by construction: its own fileNames are config roots of its own Program.
export function projectsSeeing(projects: ProjectHost[], file: string): ProjectHost[] {
  return projects.filter((p) => programSource(p.getProgram(), file) !== undefined);
}

/** Resolve an existing Program member, retaining its compiler spelling across filesystem aliases. */
export function programSource(program: TsProgram, file: string): TsSourceFile | undefined {
  const direct = program.getSourceFile(file);
  if (direct) return direct;
  const real = physical(file);
  if (real === undefined) return undefined;
  const target = program.getSourceFile(real);
  if (target) return target;
  return physicalProgramSources(program, real)[0];
}

function physical(name: string): string | undefined {
  try {
    return fs.realpathSync.native(name);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined;
    throw error;
  }
}

/** One physical index per synchronous operation. Keep distinct compiler and config spellings. */
function physicalLookup<T>(entries: Iterable<T>, nameOf: (entry: T) => string): (file: string) => T[] {
  let groups: Map<string, T[]> | undefined;
  return (file) => {
    // Resolve each input anew, including missing targets; never retain an alias across requests.
    const real = physical(file);
    if (real === undefined) return [];
    if (!groups) {
      groups = new Map();
      for (const entry of entries) {
        const candidate = physical(nameOf(entry));
        if (candidate === undefined) continue;
        const key = pathKey(candidate);
        const members = groups.get(key);
        if (members) members.push(entry);
        else groups.set(key, [entry]);
      }
    }
    return groups.get(pathKey(real)) ?? [];
  };
}

export function physicalRootLookup(paths: Iterable<string>): (file: string) => string[] {
  return physicalLookup(paths, (path) => path);
}

/** All members of one physical source, in stable Program order (independent of input spelling). */
export function physicalProgramSources(program: TsProgram, file: string): TsSourceFile[] {
  return physicalSourceLookup(program)(file);
}

/** Reuse the ordered physical membership scan within one synchronous operation only. */
export function physicalSourceLookup(program: TsProgram): (file: string) => TsSourceFile[] {
  return physicalLookup(program.getSourceFiles(), (source) => source.fileName);
}
