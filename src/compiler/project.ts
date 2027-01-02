import { importSyntax } from './import-bindings.js';
import fs from 'node:fs';
import { dirname } from 'node:path';
import { ScriptVersions, createHostConfig } from './snapshot-host.js';
import { inputsUnchanged, readConfigTracked, resolveReferencePath, type ConfigInputs } from './config-inputs.js';
import { ColdTrace, lexicalMatch, unchanged, type Membership } from './project-membership.js';
import { EmptyGraphError, resolveGraph, type ConfigNode } from '../core/tsconfig-graph.js';
import { normalizePath, pathKey } from '../core/paths.js';
import { sourcePositions } from './source-positions.js';
import { LineIndex } from '../core/position.js';
import { buildKindNamer, type KindNamer } from '../core/syntax-kind-names.js';
import { branchCounts, complexityScore, countDecision, type BranchCounts, type Decision } from '../analysis/complexity.js';
import type { Binding, CoverageGap, Entry, Site } from '../analysis/unused-symbols.js';
import { symbolAt } from './reference-roles.js';
import type { TypeSite } from '../analysis/type-coverage.js';
import { cohesion } from '../analysis/cohesion.js';
import { cutUnits } from '../core/text.js';
import { InvalidTsconfigError, SourceUnreadableError } from '../core/request-errors.js';
import type {
  TsChecker, TsNode, TsLanguageService, TsModule, TsProgram, TsSignatureDeclaration, TsSourceFile, TsSymbol, TsType,
  TsTupleTypeReference, TsUniqueSymbolType,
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
  #membership: Membership | undefined;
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
    private readonly canEvict: boolean,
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
    this.#membership = undefined;
  }

  // Materialize the LanguageService ONLY. Program/TypeChecker come from
  // getProgram(): a separate createProgram would double type-check cost and go
  // stale the moment the LanguageService rebuilt.
  private materialize(trace: ColdTrace | undefined): TsLanguageService {
    if (this.#ls) return this.#ls;
    const ts = this.ts;
    const reads = trace?.observe(ts, this.versions);
    const sys = reads ?? ts.sys;
    const host = {
      ...createHostConfig(() => this.#node.fileNames, dirname(this.#node.path), this.versions),
      ...(reads && { getScriptVersion: reads.getScriptVersion }),
      // Truthy and unchanged => TypeScript skips the host sync; undefined => full sync (see epoch).
      getProjectVersion: () => (inFlight > 0 ? `${epoch}:${this.#gen}` : undefined),
      getCompilationSettings: () => this.#node.options ?? {},
      // ts.sys.readFile strips a leading BOM: the ONE text source shared with FileWriter.read
      // (amendment A1), so spans computed here are valid offsets into what apply splices.
      getScriptSnapshot: (f: string) => {
        const text = sys.readFile(f);
        return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
      },
      getDefaultLibFileName: (o: unknown) => ts.getDefaultLibFilePath(o),
      fileExists: sys.fileExists,
      readFile: sys.readFile,
      readDirectory: sys.readDirectory,
      directoryExists: sys.directoryExists,
      getDirectories: sys.getDirectories,
    };
    this.#ls = ts.createLanguageService(host, ts.createDocumentRegistry());
    return this.#ls;
  }

  getLanguageService(): TsLanguageService {
    const service = this.materialize(undefined);
    this.#lastUsed = ++useClock;
    return service;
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
    return this.modules(this.programMembers());
  }

  private modules({ program, members, sources, aliases, eligibleAliases }: ReturnType<ProjectHost['programMembers']>): ModuleGraph {
    const facts: ModuleFact[] = [];
    for (const source of members.values()) {
      scanModules(this.ts, program, source, this.node.path, sources, aliases, facts);
    }
    return { sources, aliases: eligibleAliases, facts, incomplete: facts.some((fact) => fact.incomplete) };
  }

  testReferences(isTest: (file: string) => boolean) {
    const { program, members, sources, aliases, eligibleAliases } = this.programMembers();
    const graph: ModuleGraph = { sources, aliases: eligibleAliases, facts: [], incomplete: false };
    const references: TestReference[] = [];
    const checker = program.getTypeChecker();
    for (const source of members.values()) {
      if (!isTest(source.fileName)) continue;
      const roots = attachedRoots(this.ts, source);
      scanModules(this.ts, program, source, this.node.path, sources, aliases, graph.facts, roots);
      scanReferences(this.ts, checker, source, roots, graph, isTest, references);
    }
    graph.incomplete ||= graph.facts.some((fact) => fact.incomplete);
    return { ...graph, references };
  }

  unusedSymbols() {
    const snapshot = this.programMembers();
    const facts = scanUnused(this.ts, this.getLanguageService(), snapshot.program, snapshot.members, this.modules(snapshot));
    const outputs = this.node.references.length ? undefined :
      outputSources(this.ts, this.node.path, snapshot.program, snapshot.members);
    return { ...facts, outputs };
  }

  duplicateTokens(intern: (key: string) => number) {
    const { members, sources, eligibleAliases } = this.programMembers();
    const kindName = buildKindNamer(this.ts.SyntaxKind);
    const tokens = new Map<string, ReturnType<typeof sourceTokens>>();
    for (const [key, source] of members) {
      tokens.set(key, sourceTokens(this.ts, source, kindName, intern));
    }
    return { sources, aliases: eligibleAliases, tokens };
  }

  typeCoverage() {
    const { program, members, sources, eligibleAliases } = this.programMembers();
    const checker = program.getTypeChecker();
    return {
      sources, aliases: eligibleAliases,
      scan: (key: string) => scanTypeCoverage(this.ts, checker, members.get(key)!),
    };
  }

  unusedImports() {
    const { program, members, sources, eligibleAliases } = this.programMembers();
    const checker = program.getTypeChecker();
    const options = program.getCompilerOptions();
    const facts: ImportFact[] = [];
    for (const source of members.values()) {
      scanUnusedImports(this.ts, checker, options, source, facts);
    }
    return { sources, aliases: eligibleAliases, facts };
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
    if (this.#ls || !this.canEvict) return this.getLanguageService().getProgram()!;
    const trace = new ColdTrace(this.#gen, this.versions.revision);
    this.#membership = undefined;
    try {
      this.materialize(trace);
      const program = this.getLanguageService().getProgram()!;
      const membership = program && trace.finish(program);
      if (membership && this.current(membership)) this.#membership = membership;
      return program;
    } finally {
      trace.cancel();
    }
  }

  private current(membership: Membership): boolean {
    try {
      return !!this.#inputs && inputsUnchanged(this.#inputs) &&
        unchanged(membership, this.ts, this.versions, this.#gen);
    } catch {
      // Replay is speculative. Only the authoritative compiler path may report a failure.
      return false;
    }
  }

  sees(file: string): boolean {
    if (!this.#ls && this.#membership) {
      const membership = this.#membership;
      this.#membership = undefined;
      if (this.current(membership)) {
        try {
          const matches = lexicalMatch(this.ts, dirname(this.node.path), membership.names);
          if (matches && !matches(file)) {
            const real = physical(file);
            if (real === undefined || (!matches(real) && !physicalRootLookup(membership.names)(real).length)) {
              this.#membership = membership;
              return false;
            }
          }
        } catch {
          // An unsupported compiler helper or uncertain realpath needs normal lookup.
        }
      }
    }
    return programSource(this.getProgram(), file) !== undefined;
  }
}

function tokenKey(ts: TsModule, node: TsNode, source: TsSourceFile, start: number, kindName: KindNamer) {
  const kinds = ts.SyntaxKind;
  const kind = kindName(node.kind);
  if ((node.kind >= kinds.FirstPunctuation && node.kind <= kinds.LastPunctuation) ||
      (node.kind >= kinds.FirstKeyword && node.kind <= kinds.LastKeyword)) return kind;

  // getChildren also synthesizes tokens for gaps in recovered syntax. These can
  // have a literal kind and a real span but no decoded payload.
  const recovered = () => JSON.stringify([kind, 'recovered', source.text.slice(start, node.end)]);
  if (ts.isTemplateLiteralToken(node)) {
    if (typeof node.text !== 'string') return recovered();
    let parent = node.parent;
    if (parent.kind === kinds.TemplateSpan) parent = parent.parent;
    if (parent.kind === kinds.TemplateExpression) parent = parent.parent;
    if (parent.kind === kinds.TaggedTemplateExpression) {
      if (typeof node.rawText !== 'string') return recovered();
      return JSON.stringify([kind, 'tagged', node.text, node.rawText.replace(/\r\n?/g, '\n')]);
    }
    return JSON.stringify([kind, node.text]);
  }
  if (ts.isBigIntLiteral(node)) {
    if (typeof node.text !== 'string' || !/^(?:\d+|0x[\da-f]+|0o[0-7]+|0b[01]+)n$/i.test(node.text)) return recovered();
    return JSON.stringify([kind, BigInt(node.text.slice(0, -1)).toString()]);
  }
  if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) {
    // The text getter dereferences escapedText, which synthesized identifiers can lack.
    if (typeof node.escapedText !== 'string') return recovered();
    return JSON.stringify([kind, node.text]);
  }
  if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node) ||
      ts.isRegularExpressionLiteral(node) || ts.isJsxText(node)) {
    if (typeof node.text === 'string') return JSON.stringify([kind, node.text]);
  }
  return recovered();
}

function sourceTokens(ts: TsModule, source: TsSourceFile, kindName: KindNamer, intern: (key: string) => number) {
  const ids: number[] = [];
  const spans: { start: number; end: number }[] = [];
  const stack: TsNode[] = [source];
  const kinds = ts.SyntaxKind;
  while (stack.length) {
    const node = stack.pop()!;
    if (node.kind === kinds.JSDoc || node.kind === kinds.EndOfFileToken ||
        (node.kind >= kinds.FirstTriviaToken && node.kind <= kinds.LastTriviaToken)) continue;
    if (!ts.isToken(node)) {
      const children = node.getChildren(source);
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]!);
      continue;
    }
    const jsxText = ts.isJsxText(node) || node.kind === kinds.JsxTextAllWhiteSpaces;
    const start = jsxText ? node.getFullStart() : node.getStart(source);
    if (start >= node.end) continue;
    ids.push(intern(tokenKey(ts, node, source, start, kindName)));
    spans.push({ start, end: node.end });
  }
  return { text: source.text, ids, spans };
}

type ImportFact = {
  source: string;
  name: string;
  kind: 'default' | 'named' | 'namespace' | 'importEquals';
  specifier: string;
  typeOnly: boolean;
  usage: 'whole' | 'partial';
  start: number;
  length: number;
  line: number;
  character: number;
};

function importGroup(ts: TsModule, checker: TsChecker, source: TsSourceFile, node: TsNode) {
  const syntax = importSyntax(ts, source, node);
  if (!syntax) return;
  const bindings = syntax.bindings.map(({ name, kind, typeOnly }) => {
    const symbol = checker.getSymbolAtLocation(name);
    if (!symbol || !(symbol.flags & ts.SymbolFlags.Alias) ||
        symbol.declarations?.length !== 1 || ts.getNameOfDeclaration(symbol.declarations[0]) !== name) {
      throw new SourceUnreadableError(`cannot identify import binding in ${source.fileName} at ${node.getStart(source)}`);
    }
    return { name, symbol, kind, typeOnly };
  });
  return { specifier: syntax.specifier, bindings };
}

function markJsxUses(
  ts: TsModule, checker: TsChecker, options: object, source: TsSourceFile, node: TsNode, used: Set<TsSymbol>,
) {
  // Internal compiler helpers account for file pragmas even when diagnostics are disabled.
  const runtime = ts as TsModule & { getJSXImplicitImportBase?(options: object, file: TsSourceFile): string | undefined };
  const factory = checker as TsChecker & { getJsxNamespace?(location: TsNode): string };
  if (typeof runtime.getJSXImplicitImportBase !== 'function' || typeof factory.getJsxNamespace !== 'function') {
    throw new SourceUnreadableError(`cannot resolve JSX factories in ${source.fileName} with this TypeScript version`);
  }
  if (runtime.getJSXImplicitImportBase(options, source)) return;
  const mark = (location: TsNode) => {
    const name = factory.getJsxNamespace!(location);
    const symbol = checker.resolveName(name, node, ts.SymbolFlags.Value, false);
    if (symbol) used.add(symbol);
  };
  mark(node);
  if (ts.isJsxOpeningFragment(node)) mark(node.parent);
}

function attachedRoots(ts: TsModule, source: TsSourceFile) {
  if (!(source.flags & ts.NodeFlags.JavaScriptFile)) return [source];
  const docs = new Set<TsNode>();
  const stack: TsNode[] = [source];
  while (stack.length) {
    const node = stack.pop()!;
    // Direct children include earlier comments and EOF attachments.
    for (const child of node.getChildren(source)) {
      if (child.kind === ts.SyntaxKind.JSDoc) docs.add(child);
    }
    ts.forEachChild(node, (child) => { stack.push(child); });
  }
  return [source, ...docs];
}

function scanUnusedImports(
  ts: TsModule, checker: TsChecker, options: object, source: TsSourceFile, facts: ImportFact[],
) {
  const groups: NonNullable<ReturnType<typeof importGroup>>[] = [];
  const used = new Set<TsSymbol>();
  const stack = attachedRoots(ts, source);
  const visit = (node: TsNode) => { stack.push(node); };
  while (stack.length) {
    const node = stack.pop()!;
    ts.forEachChild(node, visit);
    if (ts.isImportDeclaration(node) || ts.isJSDocImportTag(node) || ts.isImportEqualsDeclaration(node)) {
      const group = importGroup(ts, checker, source, node);
      if (group) groups.push(group);
      continue;
    }
    if (ts.isExportSpecifier(node)) {
      const declaration = node.parent.parent;
      if (ts.isExportDeclaration(declaration) && !declaration.moduleSpecifier) {
        const symbol = checker.getExportSpecifierLocalTargetSymbol(node);
        if (symbol) used.add(symbol);
      }
      continue;
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningFragment(node)) {
      markJsxUses(ts, checker, options, source, node, used);
    }
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      // Skip both sides of import specifiers, but visit the RHS of import-equals.
      if (ts.isImportSpecifier(parent) || ts.isNamespaceImport(parent) || parent.kind === ts.SyntaxKind.ImportClause ||
          ts.isExportSpecifier(parent) || (ts.isImportEqualsDeclaration(parent) && ts.getNameOfDeclaration(parent) === node)) {
        continue;
      }
      const symbol = ts.isShorthandPropertyAssignment(parent) && parent.name === node
        ? checker.getShorthandAssignmentValueSymbol(parent)
        : checker.getSymbolAtLocation(node);
      if (symbol) used.add(symbol);
    }
  }
  const index = new LineIndex(source.text);
  for (const { bindings, specifier } of groups) {
    const unused = bindings.filter(({ symbol }) => !used.has(symbol));
    const usage = unused.length === bindings.length ? 'whole' : 'partial';
    for (const { name, kind, typeOnly } of unused) {
      const start = name.getStart(source);
      facts.push({
        source: source.fileName, name: name.text, kind, specifier, typeOnly, usage,
        start, length: name.end - start, ...index.positionAt(start),
      });
    }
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

function assignmentChild(ts: TsModule, node: TsNode, child: TsNode, target: boolean) {
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) return node.left === child;
  if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
    return node.initializer === child && !ts.isVariableDeclarationList(child);
  }
  if (!target) return false;
  // The only children of an object or array literal are its properties or elements.
  if (ts.isObjectLiteralExpression(node) || ts.isArrayLiteralExpression(node)) return true;
  if (ts.isPropertyAssignment(node)) return node.initializer === child;
  if (ts.isSpreadElement(node) || ts.isSpreadAssignment(node) || ts.isParenthesizedExpression(node) ||
      ts.isNonNullExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) ||
      ts.isSatisfiesExpression(node)) return node.expression === child;
  return false;
}

function coverageSite(ts: TsModule, checker: TsChecker, source: TsSourceFile, node: TsNode, target: boolean) {
  const js = !!(source.flags & ts.NodeFlags.JavaScriptFile);
  const record = (kind: TypeSite['kind'], name: TsNode | undefined, type: TsType, annotation?: TsNode): TypeSite => {
    const anchor = name ?? node;
    const start = anchor.getStart(source);
    let classification: TypeSite['classification'] = null;
    if (type.flags & ts.TypeFlags.Any) {
      const explicit = annotation && (checker.getTypeFromTypeNode(annotation).flags & ts.TypeFlags.Any);
      classification = explicit ? 'explicit' : 'inferred';
    }
    return {
      kind, classification, start, length: anchor.end - start,
      name: name ? source.text.slice(start, anchor.end) : null,
    };
  };
  if (ts.isFunctionLike(node)) {
    const k = ts.SyntaxKind;
    if (node.kind === k.Constructor || node.kind === k.ConstructSignature || node.kind === k.ConstructorType ||
        node.kind === k.IndexSignature || ts.isSetAccessorDeclaration(node)) return;
    const signature = checker.getSignatureFromDeclaration(node);
    if (!signature) throw new SourceUnreadableError(`cannot resolve signature in ${source.fileName} at ${node.getStart(source)}`);
    return record('return', node.name, checker.getReturnTypeOfSignature(signature),
      node.type ?? (js ? ts.getJSDocReturnType(node) : undefined));
  }
  if (ts.isBindingElement(node)) {
    if (!ts.isIdentifier(node.name)) return;
    let owner = node.parent.parent;
    while (ts.isBindingElement(owner)) owner = owner.parent.parent;
    return record(ts.isParameter(owner) ? 'parameter' : 'variable', node.name, checker.getTypeAtLocation(node.name));
  }
  if (ts.isVariableDeclaration(node) || ts.isParameter(node)) {
    if (!ts.isIdentifier(node.name)) return;
    return record(ts.isParameter(node) ? 'parameter' : 'variable', node.name, checker.getTypeAtLocation(node.name),
      node.type ?? (js ? ts.getJSDocType(node) : undefined));
  }
  const declared = ts.isPropertyDeclaration(node) || ts.isPropertySignature(node);
  if (!declared && (target || (!ts.isPropertyAssignment(node) && !ts.isShorthandPropertyAssignment(node)))) return;
  const name = node.name;
  if (ts.isComputedPropertyName(name) && memberKeyForName(ts, checker, name) === undefined) return;
  const annotation = declared ? node.type : undefined;
  const type = checker.getTypeAtLocation(ts.isComputedPropertyName(name) ? node : name);
  return record('property', name, type, annotation ?? (js ? ts.getJSDocType(node) : undefined));
}

function scanTypeCoverage(ts: TsModule, checker: TsChecker, source: TsSourceFile) {
  const pending: { node: TsNode; target: boolean }[] = [{ node: source, target: false }];
  const sites: TypeSite[] = [];
  const lines = new LineIndex(source.text);
  while (pending.length) {
    const { node, target } = pending.pop()!;
    const site = coverageSite(ts, checker, source, node, target);
    if (site) sites.push({ ...site, ...lines.positionAt(site.start) });
    ts.forEachChild(node, (child) => {
      pending.push({ node: child, target: assignmentChild(ts, node, child, target) });
    });
  }
  return sites;
}

type MemberKey = string | number | TsUniqueSymbolType;
type LookupKey = MemberKey | TsSymbol;

function typeKey(ts: TsModule, type: TsType): MemberKey | undefined {
  if (type.isStringLiteral() || type.isNumberLiteral()) return type.value;
  if (type.flags & ts.TypeFlags.UniqueESSymbol) return type as TsUniqueSymbolType;
}

function memberKey(ts: TsModule, checker: TsChecker, key: TsNode) {
  // Pattern names can have the field's value type. Prefer the literal itself.
  if (ts.isStringLiteralLike(key)) return key.text;
  if (ts.isNumericLiteral(key)) return Number(key.text);
  return typeKey(ts, checker.getTypeAtLocation(key));
}

function memberKeyForName(ts: TsModule, checker: TsChecker, name: TsNode) {
  if (ts.isIdentifier(name)) return name.text;
  return memberKey(ts, checker, ts.isComputedPropertyName(name) ? name.expression : name);
}

// A missing alternative invalidates the whole projection. Never let a known
// arm establish a field that another possible source cannot resolve.
type Sources = ReadonlySet<TsType>;

function alternatives(ts: TsModule, checker: TsChecker, values: Iterable<TsType>): Sources {
  const result = new Set<TsType>();
  const { Any, Unknown, Never, TypeParameter } = ts.TypeFlags;
  for (const value of values) {
    const resolved = value.flags & TypeParameter ? checker.getBaseConstraintOfType(value) : value;
    if (!resolved) return new Set();
    const type = checker.getNonNullableType(resolved);
    for (const arm of type.isUnion() ? type.types : [type]) {
      if (arm.flags & (Any | Unknown | Never)) return new Set();
      result.add(arm);
    }
  }
  return result;
}

function projectSources(
  ts: TsModule, checker: TsChecker, sources: Sources, project: (source: TsType) => Iterable<TsType>,
): Sources {
  const values = new Set<TsType>();
  for (const source of sources) {
    const projected = new Set(project(source));
    if (!projected.size) return new Set();
    for (const value of projected) values.add(value);
  }
  return alternatives(ts, checker, values);
}

function tupleRemainder(ts: TsModule, checker: TsChecker, source: TsType, position: number) {
  // Callers have checked isTupleType. A fixed slot never borrows the tuple's
  // aggregate numeric index. Only the variable portion and trailing slots vary.
  const tuple = source as TsTupleTypeReference;
  const { fixedLength, elementFlags } = tuple.target;
  if (position < fixedLength || !Number.isInteger(position)) return [];
  const args = checker.getTypeArguments(tuple);
  const values: TsType[] = [];
  for (let i = fixedLength; i < elementFlags.length; i++) {
    const argument = args[i]!;
    if (elementFlags[i]! & ts.ElementFlags.Variadic) {
      const element = (checker.getBaseConstraintOfType(argument) ?? argument).getNumberIndexType();
      if (!element) return [];
      values.push(element);
    } else {
      values.push(argument);
    }
  }
  return values;
}

function lookupProperty(checker: TsChecker, source: TsType, key: LookupKey) {
  // getPropertyOfType escapes its input. Unique symbols and private names already carry compiler identity.
  return typeof key === 'object'
    ? checker.getPropertiesOfType(source).find((property) => property.escapedName === key.escapedName)
    : checker.getPropertyOfType(source, String(key));
}

function propertyValues(ts: TsModule, checker: TsChecker, source: TsType, key: MemberKey) {
  const property = lookupProperty(checker, source, key);
  if (property) return [checker.getTypeOfSymbol(property)];
  if (typeof key === 'object') {
    return checker.getIndexInfosOfType(source)
      .filter(({ keyType }) => checker.isTypeAssignableTo(key, keyType))
      .map(({ type }) => type);
  }
  const text = String(key);
  const numeric = String(Number(text)) === text;
  if (numeric && checker.isTupleType(source)) return tupleRemainder(ts, checker, source, Number(text));

  const literal = typeof key === 'number' ? checker.getNumberLiteralType(key) : checker.getStringLiteralType(key);
  const specific: TsType[] = [];
  const broad: TsType[] = [];
  for (const { keyType, type } of checker.getIndexInfosOfType(source)) {
    if (keyType.flags & ts.TypeFlags.String) {
      broad.push(type);
    } else if (checker.isTypeAssignableTo(literal, keyType) || (numeric && keyType.flags & ts.TypeFlags.Number)) {
      specific.push(type);
    }
  }
  return specific.length ? specific : broad;
}

function iteratorKey(ts: TsModule, checker: TsChecker) {
  const symbol = checker.resolveName('Symbol', undefined, ts.SymbolFlags.Value, false);
  const property = symbol && checker.getPropertyOfType(checker.getTypeOfSymbol(symbol), 'iterator');
  const key = property && checker.getTypeOfSymbol(property);
  if (key && key.flags & ts.TypeFlags.UniqueESSymbol) return (key as TsUniqueSymbolType).escapedName;
}

function callResults(ts: TsModule, checker: TsChecker, property: TsSymbol | undefined): Sources {
  if (!property || property.flags & ts.SymbolFlags.Optional) return new Set();
  const methods = alternatives(ts, checker, [checker.getTypeOfSymbol(property)]);
  return projectSources(ts, checker, methods, (method) =>
    checker.getSignaturesOfType(method, ts.SignatureKind.Call).map((signature) => checker.getReturnTypeOfSignature(signature)));
}

function yieldedValues(ts: TsModule, checker: TsChecker, source: TsType, key: unknown) {
  if (key === undefined) return [];
  // The checker escapes strings passed to getPropertyOfType. Compare the
  // compiler's escaped well-known symbol directly instead.
  const iterator = checker.getPropertiesOfType(source).find((property) => property.escapedName === key);
  const iterators = callResults(ts, checker, iterator);
  const results = projectSources(ts, checker, iterators, (type) =>
    callResults(ts, checker, checker.getPropertyOfType(type, 'next')));
  const values: TsType[] = [];
  for (const result of results) {
    const done = checker.getPropertyOfType(result, 'done');
    if (done && !checker.isTypeAssignableTo(checker.getFalseType(), checker.getTypeOfSymbol(done))) continue;
    const value = checker.getPropertyOfType(result, 'value');
    if (!value) return [];
    values.push(checker.getTypeOfSymbol(value));
  }
  return values;
}

function arrayProjection(ts: TsModule, checker: TsChecker, sources: Sources) {
  const yields = new Map<TsType, TsType[]>();
  const key = iteratorKey(ts, checker);
  return (position: number) => projectSources(ts, checker, sources, (source) => {
    if (checker.isArrayLikeType(source)) {
      const property = checker.getPropertyOfType(source, String(position));
      if (property) return [checker.getTypeOfSymbol(property)];
      if (checker.isTupleType(source)) return tupleRemainder(ts, checker, source, position);
      const element = source.getNumberIndexType();
      return element ? [element] : [];
    }
    let values = yields.get(source);
    if (!values) {
      values = yieldedValues(ts, checker, source, key);
      yields.set(source, values);
    }
    return values;
  });
}

function sharedProperty(
  checker: TsChecker, sources: Sources, key: LookupKey, resolve: (property: TsSymbol | undefined) => TsSymbol | undefined,
) {
  // Root symbols alone omit union arms with no declared property.
  let result: TsSymbol | undefined;
  for (const source of sources) {
    const root = resolve(lookupProperty(checker, source, key));
    if (!root || (result && root !== result)) return;
    result = root;
  }
  return result;
}

function sharedField(ts: TsModule, checker: TsChecker, sources: Sources, key: LookupKey) {
  return sharedProperty(checker, sources, key, (property) => instanceField(ts, checker, property));
}

type PatternVisitor = (name: TsNode, sources: Sources, key: MemberKey | undefined) => void;

// The checker treats a nested default as a new assignment or merges its
// initializer into a binding. Carry the enclosing source past that boundary.
function patternFields(
  ts: TsModule, checker: TsChecker, target: TsNode, defaults: Set<TsNode>,
  visit: PatternVisitor,
) {
  // Undefined delegates to the checker. An empty set is unresolved and stays so.
  const stack: { pattern: TsNode; sources?: Sources; offset: number }[] = [{ pattern: target, offset: 0 }];
  while (stack.length) {
    const { pattern, sources, offset } = stack.pop()!;
    const binding = ts.isObjectBindingPattern(pattern) || ts.isArrayBindingPattern(pattern);
    let resolved = sources;
    const source = () => resolved ??= alternatives(ts, checker, [
      binding ? checker.getTypeAtLocation(pattern) : checker.getTypeOfAssignmentPattern(pattern),
    ]);
    const descend = (child: TsNode, hasDefault: boolean, resolve: () => Sources) => {
      const fallback = ts.isBinaryExpression(child) && child.operatorToken.kind === ts.SyntaxKind.EqualsToken;
      const nested = fallback ? child.left : child;
      if (!ts.isObjectLiteralExpression(nested) && !ts.isArrayLiteralExpression(nested) &&
          !ts.isObjectBindingPattern(nested) && !ts.isArrayBindingPattern(nested)) return;
      if (fallback) defaults.add(child);
      stack.push({ pattern: nested, sources: fallback || hasDefault || sources ? resolve() : undefined, offset: 0 });
    };
    if (ts.isArrayLiteralExpression(pattern) || ts.isArrayBindingPattern(pattern)) {
      let project: ReturnType<typeof arrayProjection> | undefined;
      for (const [index, child] of pattern.elements.entries()) {
        const position = offset + index;
        const element = ts.isBindingElement(child) ? child : undefined;
        const rest = ts.isSpreadElement(child) ? child.expression : element?.dotDotDotToken && element.name;
        if (rest) {
          if (ts.isArrayLiteralExpression(rest) || ts.isArrayBindingPattern(rest)) {
            stack.push({ pattern: rest, sources: source(), offset: position });
          }
          continue;
        }
        descend(element?.name ?? child, !!element?.initializer, () => {
          project ??= arrayProjection(ts, checker, source());
          return project(position);
        });
      }
    } else if (ts.isObjectLiteralExpression(pattern) || ts.isObjectBindingPattern(pattern)) {
      ts.forEachChild(pattern, (child) => {
        const element = ts.isBindingElement(child) ? child : undefined;
        if (element?.dotDotDotToken) {
          // A binding rest is a new object, with the consumed keys removed.
          descend(element.name, false, () => new Set());
          return;
        }
        const name = element ? element.propertyName ?? element.name
          : ts.isShorthandPropertyAssignment(child) || ts.isPropertyAssignment(child) ? child.name : undefined;
        if (!name) return;
        const key = memberKeyForName(ts, checker, name);
        if (key !== undefined || ts.isComputedPropertyName(name)) visit(name, source(), key);
        const nested = element?.name ?? (ts.isPropertyAssignment(child) ? child.initializer : undefined);
        if (nested) {
          descend(nested, !!element?.initializer, () => key === undefined ? new Set()
            : projectSources(ts, checker, source(), (type) => propertyValues(ts, checker, type, key)));
        }
      });
    }
  }
}

function visitPattern(
  ts: TsModule, checker: TsChecker, node: TsNode, defaults: Set<TsNode>,
  visit: PatternVisitor,
) {
  if ((ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node)) && !ts.isBindingElement(node.parent)) {
    patternFields(ts, checker, node, defaults, visit);
  } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && !defaults.has(node)) {
    patternFields(ts, checker, node.left, defaults, visit);
  } else if (ts.isForOfStatement(node)) {
    patternFields(ts, checker, node.initializer, defaults, visit);
  }
}

function methodFields(ts: TsModule, checker: TsChecker, method: TsSignatureDeclaration, ids: Map<TsSymbol, number>) {
  const fields = new Set<number>();
  const add = (field: TsSymbol | undefined) => {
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
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const key = ts.isElementAccessExpression(node) ? memberKey(ts, checker, node.argumentExpression)
        : ts.isPrivateIdentifier(node.name) ? checker.getSymbolAtLocation(node.name)
        : memberKeyForName(ts, checker, node.name);
      if (key !== undefined) {
        const sources = alternatives(ts, checker, [checker.getTypeAtLocation(node.expression)]);
        add(sharedField(ts, checker, sources, key));
      }
    } else {
      visitPattern(ts, checker, node, defaults, (_name, sources, key) => {
        if (key !== undefined) add(sharedField(ts, checker, sources, key));
      });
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
  roots?: TsNode[],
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
  const pending = roots ? [...roots] : [source];
  const seen = new Set<number>();
  while (pending.length) {
    const node = pending.pop()!;
    const use = roots && ts.isJSDocImportTag(node)
      ? { kind: 'import' as const, typeOnly: true, argument: node.moduleSpecifier }
      : moduleUse(ts, checker, node);
    if (use && (!roots || (use.kind !== 'export' && !seen.has(use.argument.getStart(source))))) {
      if (roots) seen.add(use.argument.getStart(source));
      record(use);
    }
    const children: TsNode[] = [];
    ts.forEachChild(node, (child) => { children.push(child); });
    for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]!);
  }
}

function canonicalSymbol(ts: TsModule, checker: TsChecker, symbol: TsSymbol) {
  return checker.getExportSymbolOfSymbol(
    symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol,
  );
}

export type TestReference = {
  test: string;
  production: string;
  start: number;
  length: number;
  kind: 'reference' | 'import-only';
  symbol: string | null;
  identity: string;
};

function referenceRoot(ts: TsModule, checker: TsChecker, symbol: TsSymbol | undefined) {
  if (!symbol) return;
  const resolved = canonicalSymbol(ts, checker, symbol);
  if ((symbol.flags & ts.SymbolFlags.Alias) && !resolved.declarations?.length) return;
  const roots = checker.getRootSymbols(resolved);
  const root = roots[0] && canonicalSymbol(ts, checker, roots[0]);
  if (root && roots.every((item) => canonicalSymbol(ts, checker, item) === root)) return root;
}

function declarationName(ts: TsModule, checker: TsChecker, source: TsSourceFile, root: TsSymbol, declaration: TsNode) {
  const name = ts.getNameOfDeclaration(declaration);
  if (name && ts.isComputedPropertyName(name)) {
    const key = memberKey(ts, checker, name.expression);
    if (typeof key === 'string' || typeof key === 'number') return String(key);
    return source.text.slice(name.getStart(source), name.end);
  }
  if (name && (ts.isIdentifier(name) || ts.isPrivateIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name))) {
    return name.text;
  }
  return root.name;
}

function indexedMembers(
  ts: TsModule, checker: TsChecker, object: TsNode, index: TsNode,
  member: PatternVisitor,
) {
  const sources = alternatives(ts, checker, [checker.getTypeFromTypeNode(object)]);
  const pending = [index];
  while (pending.length) {
    const leaf = pending.pop()!;
    if (ts.isParenthesizedTypeNode(leaf)) {
      pending.push(leaf.type);
    } else if (ts.isUnionTypeNode(leaf)) {
      for (const type of leaf.types) pending.push(type);
    } else {
      const anchor = ts.isLiteralTypeNode(leaf) ? leaf.literal : ts.isTypeQueryNode(leaf) ? leaf.exprName : leaf;
      const key = ts.isLiteralTypeNode(leaf)
        ? memberKey(ts, checker, anchor)
        : typeKey(ts, checker.getTypeFromTypeNode(leaf));
      member(anchor, sources, key);
    }
  }
}

function scanReferences(
  ts: TsModule, checker: TsChecker, source: TsSourceFile, roots: TsNode[], graph: ModuleGraph,
  isTest: (file: string) => boolean, references: TestReference[],
) {
  const ignored = new Set<TsNode>();
  const defaults = new Set<TsNode>();
  const names = buildKindNamer(ts.SyntaxKind);
  const origins = new Map<TsSymbol, { production: string; symbol: string; identity: string } | undefined>();
  const origin = (root: TsSymbol) => {
    const declarations = root.declarations?.filter((node) => {
      const production = graph.sources.get(pathKey(node.getSourceFile().fileName));
      return production !== undefined && !isTest(production) && node !== node.getSourceFile();
    });
    if (!declarations?.length) return;
    const file = declarations[0]!.getSourceFile();
    const production = graph.sources.get(pathKey(file.fileName))!;
    if (declarations.some((node) => pathKey(node.getSourceFile().fileName) !== pathKey(file.fileName))) {
      graph.incomplete = true;
      return;
    }
    const sorted = [...declarations].sort((a, b) => a.getStart(file) - b.getStart(file) || a.end - b.end);
    const symbol = declarationName(ts, checker, file, root, sorted[0]!);
    const identity = JSON.stringify(sorted.map((node) => [node.getStart(file), node.end]));
    return { production, symbol, identity };
  };
  const add = (anchor: TsNode, root: TsSymbol) => {
    if (!origins.has(root)) origins.set(root, origin(root));
    const target = origins.get(root);
    if (!target) return;
    const start = anchor.getStart(source);
    references.push({ test: source.fileName, start, length: anchor.end - start, kind: 'reference', ...target });
  };
  const member = (anchor: TsNode, sources: Sources, key: LookupKey | undefined) => {
    if (key === undefined) {
      for (const source of sources) {
        if (source.symbol?.declarations?.some((node) => node === node.getSourceFile() || ts.isModuleDeclaration(node))) {
          graph.incomplete = true;
          break;
        }
      }
      return;
    }
    const root = sharedProperty(checker, sources, key, (symbol) => referenceRoot(ts, checker, symbol));
    if (!root) {
      graph.incomplete = true;
      return;
    }
    const location = ts.isLiteralTypeNode(anchor.parent) ? checker.getSymbolAtLocation(anchor) : undefined;
    if (location && referenceRoot(ts, checker, location) !== root) {
      graph.incomplete = true;
      return;
    }
    add(anchor, root);
  };
  const visit = (node: TsNode) => {
    if (ts.isImportDeclaration(node) || ts.isJSDocImportTag(node) || ts.isImportEqualsDeclaration(node) ||
        ts.isExportDeclaration(node) || ts.isExportSpecifier(node)) return;
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const receiver = checker.getTypeAtLocation(node.expression);
      const anchor = ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression;
      const key = ts.isElementAccessExpression(node) ? memberKey(ts, checker, anchor)
        : ts.isPrivateIdentifier(anchor) ? checker.getSymbolAtLocation(anchor)
        : ts.isIdentifier(anchor) ? anchor.text : undefined;
      member(anchor, alternatives(ts, checker, [receiver]), key);
      if (ts.isPropertyAccessExpression(node)) ignored.add(anchor);
    } else if (ts.isIndexedAccessTypeNode(node)) {
      indexedMembers(ts, checker, node.objectType, node.indexType, member);
    } else {
      visitPattern(ts, checker, node, defaults, (name, sources, key) => {
        if (!ts.isComputedPropertyName(name) && !ts.isShorthandPropertyAssignment(name.parent)) ignored.add(name);
        member(ts.isComputedPropertyName(name) ? name.expression : name, sources, key);
      });
    }
    if (ts.isIdentifier(node) && !ignored.has(node)) {
      const parent = node.parent;
      const role = names(parent.kind);
      if (role !== 'LabeledStatement' && role !== 'BreakStatement' && role !== 'ContinueStatement' &&
          role !== 'JsxAttribute' && (ts.isShorthandPropertyAssignment(parent) || ts.getNameOfDeclaration(parent) !== node)) {
        const symbol = ts.isShorthandPropertyAssignment(parent)
          ? checker.getShorthandAssignmentValueSymbol(parent) : symbolAt(ts, checker, node);
        const root = referenceRoot(ts, checker, symbol);
        if (root) add(node, root);
        else if (symbol || (ts.isQualifiedName(parent) && parent.right === node)) graph.incomplete = true;
      }
    }
    ts.forEachChild(node, (child) => { pending.push(child); });
  };
  const pending = [...roots];
  while (pending.length) visit(pending.pop()!);
}

function outputSources(ts: TsModule, configFilePath: string, program: TsProgram, members: Map<string, TsSourceFile>) {
  const options = { ...program.getCompilerOptions(), configFilePath } as {
    configFilePath: string; noEmit?: boolean; outFile?: string; noEmitForJsFiles?: boolean;
    rootDir?: string; composite?: boolean; allowJs?: boolean; resolveJsonModule?: boolean;
  };
  if (options.noEmit || options.outFile) return;
  const fileNames: string[] = [];
  for (const source of members.values()) {
    if (source.isDeclarationFile || program.isSourceFileFromExternalLibrary(source) || program.isSourceFileDefaultLibrary(source)) continue;
    const file = normalizePath(source.fileName);
    if (/\.[cm]?jsx?$/i.test(file)) {
      if (options.noEmitForJsFiles) continue;
      if (!options.allowJs) return;
    } else if (!/\.[cm]?tsx?$/i.test(file) && !(options.resolveJsonModule && file.endsWith('.json'))) {
      return;
    }
    const root = options.rootDir ?? (options.composite ? dirname(configFilePath) : undefined);
    if (root && !pathKey(file).startsWith(pathKey(root).replace(/\/$/, '') + '/')) return;
    fileNames.push(file);
  }
  const commandLine = { options, fileNames, errors: [] };
  const outputs = new Map<string, { path: string; sources: string[] }>();
  for (const file of fileNames) {
    for (const output of ts.getOutputFileNames(commandLine, file, !ts.sys.useCaseSensitiveFileNames)) {
      if (output.endsWith('.map')) continue;
      const key = pathKey(output);
      const origins = outputs.get(key) ?? { path: normalizePath(output), sources: [] };
      origins.sources.push(file);
      outputs.set(key, origins);
    }
  }
  return outputs;
}

function scanUnused(
  ts: TsModule, service: TsLanguageService, program: TsProgram, members: Map<string, TsSourceFile>, graph: ModuleGraph,
) {
  const checker = program.getTypeChecker();
  const kindName = buildKindNamer(ts.SyntaxKind);
  const entries = new Map<string, Entry>();
  const declarations = new Map<TsSymbol, Binding>();
  const exports = new Set<Binding>();
  const locals: (Site & { code: number })[] = [];
  const coverage: CoverageGap[] = [];
  const fresh = (): Binding => ({ edges: new Set() });
  const canonical = (symbol: TsSymbol) => canonicalSymbol(ts, checker, symbol);
  const assignmentOwners = new Map<TsNode, Binding>();
  const assignment = (node: TsNode) => {
    let target = assignmentOwners.get(node);
    if (!target) {
      target = fresh();
      assignmentOwners.set(node, target);
    }
    return target;
  };
  const binding = (symbol: TsSymbol) => {
    const key = canonical(symbol);
    let node = declarations.get(key);
    if (!node) {
      const declaration = key.declarations?.[0];
      node = declaration && ts.isExportAssignment(declaration) && declaration.isExportEquals
        ? assignment(declaration) : fresh();
      declarations.set(key, node);
    }
    return node;
  };
  const site = (source: TsSourceFile, index: LineIndex, declaration: TsNode, name: TsNode, text: string): Site => {
    const start = name.getStart(source);
    return {
      source: source.fileName, name: text, kind: kindName(declaration.kind), start, length: name.end - start,
      ...index.positionAt(start),
    };
  };
  const isImport = (node: TsNode) => ts.isImportSpecifier(node) || ts.isNamespaceImport(node) ||
    ts.isImportEqualsDeclaration(node) || node.kind === ts.SyntaxKind.ImportClause;
  const isBinding = (node: TsNode) => ts.isVariableDeclaration(node) || ts.isBindingElement(node) ||
    ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isTypeAliasDeclaration(node) ||
    ts.isInterfaceDeclaration(node) || ts.isEnumDeclaration(node) || ts.isModuleDeclaration(node) ||
    ts.isParameter(node) || ts.isTypeParameterDeclaration(node) || ts.isPropertyDeclaration(node) ||
    ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) ||
    ts.isExportAssignment(node);
  const moduleBindings = new Map<TsSymbol, Entry>();
  const exportedDeclarations = new Map<TsNode, Binding>();
  const modulesByFile = new Map<string, Map<number, ModuleFact>>();
  for (const fact of graph.facts) {
    const uses = modulesByFile.get(fact.source) ?? new Map<number, ModuleFact>();
    uses.set(fact.start, fact);
    modulesByFile.set(fact.source, uses);
  }
  const slots = new Map<Entry, Map<string, Binding>>();
  for (const [key, source] of members) {
    const entry = { execution: fresh(), surface: fresh(), executable: !source.isDeclarationFile };
    entries.set(key, entry);
    slots.set(entry, new Map());
    const module = checker.getSymbolAtLocation(source);
    if (module) moduleBindings.set(module, entry);
  }
  for (const source of members.values()) {
    const entry = entries.get(pathKey(source.fileName))!;
    const module = checker.getSymbolAtLocation(source);
    if (!module) continue;
    for (const exported of checker.getExportsOfModule(module)) {
      const symbol = canonical(exported);
      const namespace = moduleBindings.get(symbol);
      if (namespace) {
        entry.surface.edges.add(namespace.surface);
        slots.get(entry)!.set(exported.name, namespace.surface);
        continue;
      }
      if (!symbol.declarations?.length) {
        coverage.push({ source: source.fileName, reason: 'unresolved-export' });
        continue;
      }
      const target = binding(symbol);
      for (const declaration of symbol.declarations) {
        exportedDeclarations.set(declaration, target);
      }
      if (symbol.declarations.every((declaration) => declaration.getSourceFile().isDeclarationFile) &&
          symbol.declarations.some((declaration) => members.has(pathKey(declaration.getSourceFile().fileName)))) {
        coverage.push({ source: source.fileName, reason: 'declaration-only' });
      }
      const slot = fresh();
      slot.edges.add(target);
      entry.surface.edges.add(slot);
      slots.get(entry)!.set(exported.name, slot);
      exports.add(target);
    }
  }

  for (const source of members.values()) {
    const entry = entries.get(pathKey(source.fileName))!;
    const index = new LineIndex(source.text);
    const sites = new Map<number, { site: Site; binding: Binding }>();
    const groups = new Map<string, number[]>();
    const addGroup = (start: number, end: number, bindingStart: number) => {
      const key = start + ':' + end;
      const group = groups.get(key) ?? [];
      group.push(bindingStart);
      groups.set(key, group);
    };
    const typeParameters = new Map<TsNode, number[]>();
    const annotate = (node: TsNode, start: number) => {
      if (ts.isTypeParameterDeclaration(node)) {
        const list = typeParameters.get(node.parent) ?? [];
        list.push(start);
        typeParameters.set(node.parent, list);
        return;
      }
      let current = node;
      while (ts.isBindingElement(current)) {
        const pattern = current.parent;
        addGroup(pattern.getStart(source), pattern.end, start);
        current = pattern.parent;
      }
      if (ts.isVariableDeclaration(current) && ts.isVariableDeclarationList(current.parent)) {
        const list = current.parent;
        addGroup(list.getStart(source), list.end, start);
        if (ts.isVariableStatement(list.parent)) addGroup(list.parent.getStart(source), list.parent.end, start);
      }
    };
    const uses = modulesByFile.get(source.fileName);
    const connectModule = (node: TsNode, context: Binding) => {
      const use = moduleUse(ts, checker, node);
      if (!use) return;
      const fact = uses?.get(use.argument.getStart(source));
      if (fact?.resolution !== 'file') return;
      const key = pathKey(fact.target);
      const candidates = graph.sources.has(key) ? [fact.target] : graph.aliases(fact.target);
      if (candidates.length !== 1) {
        if (candidates.length || !fact.externalLibrary) coverage.push({
          source: source.fileName, target: fact.target, start: fact.start,
          reason: candidates.length ? 'ambiguous-target' : 'missing-target',
        });
        return;
      }
      const target = entries.get(pathKey(candidates[0]!))!;
      if (!fact.typeOnly && entry.executable && target.executable) context.edges.add(target.execution);
      if (fact.kind === 'require' || fact.kind === 'dynamicImport' || fact.kind === 'importType') {
        const parent = node.parent;
        if (ts.isImportTypeNode(node) && node.qualifier) return;
        const key = ts.isPropertyAccessExpression(parent) && ts.isIdentifier(parent.name) ? parent.name.text
          : ts.isElementAccessExpression(parent) ? memberKey(ts, checker, parent.argumentExpression) : undefined;
        if (typeof key === 'string') {
          const slot = slots.get(target)!.get(key);
          if (slot) context.edges.add(slot);
          else coverage.push({ source: source.fileName, start: fact.start, reason: 'unresolved-member' });
          return;
        }
        if (parent.kind !== ts.SyntaxKind.ExpressionStatement) {
          context.edges.add(target.surface);
          coverage.push({ source: source.fileName, start: fact.start, reason: 'namespace-escape' });
        }
      }
    };
    // A destructured declaration shares evaluation of its source, but each leaf
    // owns its own default and its corresponding literal value.
    const literalValues = new Map<TsNode, Binding>();
    const mapValues = (pattern: TsNode, value: TsNode) => {
      const pairs = [{ pattern, value }];
      while (pairs.length) {
        const { pattern, value } = pairs.pop()!;
        if (ts.isIdentifier(pattern)) {
          const symbol = checker.getSymbolAtLocation(pattern);
          if (!symbol) continue;
          let owner = literalValues.get(value);
          if (!owner) {
            owner = fresh();
            literalValues.set(value, owner);
          }
          binding(symbol).edges.add(owner);
        } else if (ts.isObjectBindingPattern(pattern) && ts.isObjectLiteralExpression(value)) {
          const ordinary = new Map<string, TsNode>();
          const unique = new Map<unknown, TsNode>();
          ts.forEachChild(value, (property) => {
            if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) return;
            const key = memberKeyForName(ts, checker, property.name);
            if (key === undefined) return;
            if (typeof key === 'object') unique.set(key.escapedName, property);
            else ordinary.set(String(key), property);
          });
          for (const element of pattern.elements) {
            if (!ts.isBindingElement(element) || element.dotDotDotToken) continue;
            const key = memberKeyForName(ts, checker, element.propertyName ?? element.name);
            if (key === undefined) continue;
            const property = typeof key === 'object' ? unique.get(key.escapedName) : ordinary.get(String(key));
            if (!property) continue;
            pairs.push({ pattern: element.name, value: ts.isPropertyAssignment(property) ? property.initializer : property });
          }
        } else if (ts.isArrayBindingPattern(pattern) && ts.isArrayLiteralExpression(value)) {
          for (const [i, element] of pattern.elements.entries()) {
            const item = value.elements[i];
            if (item && ts.isBindingElement(element) && !element.dotDotDotToken) pairs.push({ pattern: element.name, value: item });
          }
        }
      }
    };
    // An initializer's value can be dead while its calls still execute. Track the
    // surrounding execution context separately, stopping at deferred callable bodies.
    const pending: { node: TsNode; context: Binding; eager?: Binding; enclosingValue?: Binding }[] = [
      { node: source, context: entry.execution },
    ];
    while (pending.length) {
      const { node, context, eager, enclosingValue } = pending.pop()!;
      const value = literalValues.get(node);
      // A whole literal depends on its projected descendants, independently of their consumers.
      if (value) enclosingValue?.edges.add(value);
      let owner = value ?? context;
      if (eager && (ts.isCallExpression(node) || ts.isNewExpression(node) || ts.isJsxElement(node) ||
          ts.isJsxSelfClosingElement(node) || node.kind === ts.SyntaxKind.TaggedTemplateExpression)) {
        const effect = fresh();
        eager.edges.add(effect);
        owner.edges.add(effect);
        owner = effect;
      }
      connectModule(node, owner);
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isImportEqualsDeclaration(node)) continue;
      const name = ts.getNameOfDeclaration(node);
      if (ts.isVariableDeclaration(node) && (ts.isObjectBindingPattern(node.name) || ts.isArrayBindingPattern(node.name))) {
        owner = fresh();
        if (node.initializer) mapValues(node.name, node.initializer);
      } else if (isBinding(node)) {
        const symbol = name ? checker.getSymbolAtLocation(name) : undefined;
        if (ts.isExportAssignment(node) && node.isExportEquals) {
          const assigned = ts.isIdentifier(node.expression) && symbolAt(ts, checker, node.expression);
          owner = assignment(node);
          if (assigned) owner.edges.add(binding(assigned));
          entry.surface.edges.add(owner);
          exports.add(owner);
          if (!assigned && !source.isDeclarationFile) owner.site = site(source, index, node, node, 'export=');
          if (assigned) exports.add(binding(assigned));
        } else if (exportedDeclarations.has(node)) {
          owner = exportedDeclarations.get(node)!;
          if (!name && !source.isDeclarationFile) owner.site = site(source, index, node, node, 'default');
        } else if (symbol && !isImport(node)) {
          owner = binding(symbol);
        }
        if (owner !== context) {
          if (name && (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) && !source.isDeclarationFile &&
              !(ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Ambient)) {
            const row = site(source, index, node, name, name.text);
            if (!owner.site || row.start < owner.site.start) {
              owner.site = row;
              owner.key = JSON.stringify([pathKey(row.source), row.start, row.length, row.kind]);
            }
            sites.set(row.start, { site: row, binding: owner });
            annotate(node, row.start);
          }
          if (ts.isBindingElement(node)) {
            owner.edges.add(context);
          } else if (context !== entry.execution && !ts.isFunctionDeclaration(node) && !ts.isVariableDeclaration(node)) {
            context.edges.add(owner);
          }
        }
      }
      if (ts.isIdentifier(node) && (ts.isShorthandPropertyAssignment(node.parent) || ts.isPropertyAccessExpression(node.parent) ||
          ts.getNameOfDeclaration(node.parent) !== node) &&
          !ts.isExportSpecifier(node.parent) && !isImport(node.parent)) {
        const symbol = ts.isShorthandPropertyAssignment(node.parent)
          ? checker.getShorthandAssignmentValueSymbol(node.parent) : symbolAt(ts, checker, node);
        const namespace = symbol && moduleBindings.get(symbol);
        if (namespace) {
          const parent = node.parent;
          const qualified = ts.isQualifiedName(parent) && parent.right !== node;
          const property = ts.isPropertyAccessExpression(parent) && parent.expression === node;
          const element = ts.isElementAccessExpression(parent) && parent.expression === node;
          if (!qualified && !property && !element) {
            owner.edges.add(namespace.surface);
            coverage.push({ source: source.fileName, start: node.getStart(source), reason: 'namespace-escape' });
          }
        } else if (symbol) {
          const resolved = canonical(symbol);
          if (!resolved.declarations?.length && (symbol.flags & ts.SymbolFlags.Alias)) {
            coverage.push({ source: source.fileName, start: node.getStart(source), reason: 'unresolved-symbol' });
          } else {
            owner.edges.add(binding(resolved));
          }
        }
      }
      if (ts.isElementAccessExpression(node)) {
        const key = memberKey(ts, checker, node.argumentExpression);
        const symbol = key === undefined ? undefined : lookupProperty(checker, checker.getTypeAtLocation(node.expression), key);
        if (symbol) owner.edges.add(binding(symbol));
        else {
          const namespace = moduleBindings.get(checker.getTypeAtLocation(node.expression).symbol);
          if (namespace) {
            owner.edges.add(namespace.surface);
            coverage.push({ source: source.fileName, start: node.getStart(source), reason: 'dynamic-member' });
          }
        }
      }
      ts.forEachChild(node, (child) => {
        let execution = eager;
        if (ts.isVariableDeclaration(node) || ts.isExportAssignment(node) || ts.isEnumDeclaration(node) || ts.isClassLike(node)) {
          execution = eager ?? context;
        } else if (ts.isExpressionWithTypeArguments(node) && ts.isHeritageClause(node.parent) &&
                   node.parent.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassLike(node.parent.parent)) {
          execution = child === node.expression ? eager : undefined;
        } else if (ts.isComputedPropertyName(child) && ts.isClassLike(node.parent)) {
          // A computed class key runs when the class is defined, before any instance or method body.
          execution = eager;
        } else if (ts.isFunctionLike(node) || ts.isTypeNode(node) ||
                   (ts.isPropertyDeclaration(node) && !(ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Static))) {
          execution = undefined;
        }
        const nestedValue = ts.isObjectLiteralExpression(node) || ts.isArrayLiteralExpression(node) ||
          ts.isPropertyAssignment(node) ? value ?? enclosingValue : undefined;
        pending.push({
          node: child, context: owner, ...(execution ? { eager: execution } : {}),
          ...(nestedValue ? { enclosingValue: nestedValue } : {}),
        });
      });
    }
    if (source.isDeclarationFile) continue;
    for (const [declaration, offsets] of typeParameters) {
      const children = declaration.getChildren(source);
      const left = children.find((node) => node.kind === ts.SyntaxKind.LessThanToken);
      const right = children.find((node) => node.kind === ts.SyntaxKind.GreaterThanToken);
      if (left && right) groups.set(left.getStart(source) + ':' + right.end, offsets);
    }
    const seen = new Set<number>();
    for (const diagnostics of [service.getSemanticDiagnostics(source.fileName), service.getSuggestionDiagnostics(source.fileName)]) {
      for (const { code, start, length } of diagnostics) {
        if (start === undefined || ![6133, 6138, 6196, 6198, 6199, 6205].includes(code)) continue;
        if (length === undefined) continue;
        const single = sites.get(start);
        const end = start + length;
        const matches = single?.site.length === length ? [start] : groups.get(start + ':' + end);
        for (const offset of matches ?? []) {
          const row = sites.get(offset)!;
          if (seen.has(offset) || exports.has(row.binding)) continue;
          seen.add(offset);
          locals.push({ ...row.site, code });
        }
      }
    }
  }
  return { ...graph, entries, exports, declarations: [...declarations.values()], locals, coverage };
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
  return buildProjectTable(ts, rootTsconfig, 'manual', onBroken, lastGood).projects;
}

export type ConfigTopology = { path: string; references: string[] | null }[];

export function buildProjectTable(
  ts: TsModule,
  rootTsconfig: string,
  cap: number | 'manual',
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
  const canEvict = cap === 'manual' || nodes.length > cap;
  return { projects: nodes.map((n) => new ProjectHost(ts, n, canEvict, inputs.get(pathKey(n.path)))), topology };
}

// Every project whose CURRENT Program contains `file` — the owner (file is one of its config
// roots) plus any sibling that pulls it in transitively via import. Program membership, not
// `ts.Symbol` identity: an imported file appears in `getSourceFiles()` even when it is not a
// config root of that project (test/project.test.ts:12-25), so this is the correct correlation
// for "which other projects already see this file", not "which one project owns it". The owner
// is always included by construction: its own fileNames are config roots of its own Program.
export function projectsSeeing(projects: ProjectHost[], file: string): ProjectHost[] {
  return projects.filter((p) => p.sees(file));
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

export function physical(name: string): string | undefined {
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
