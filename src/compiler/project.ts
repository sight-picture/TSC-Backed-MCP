import { dirname, resolve } from 'node:path';
import { ScriptVersions, createHostConfig } from './snapshot-host.js';
import { EmptyGraphError, resolveGraph, type ConfigNode } from '../core/tsconfig-graph.js';
import { normalizePath, pathKey } from '../core/paths.js';
import { InvalidTsconfigError } from '../core/request-errors.js';

type Ts = any; // the dynamically loaded instance; shape is guarded by TsApi

export class ProjectHost {
  #ls: unknown;
  #node: ConfigNode;
  readonly versions = new ScriptVersions();

  constructor(
    private readonly ts: Ts,
    node: ConfigNode,
  ) {
    this.#node = node;
  }

  /** The CURRENT config-derived node (swapped by refresh); never cache its fileNames. */
  get node(): ConfigNode {
    return this.#node;
  }

  /**
   * Swap in a freshly read config (same tsconfig path): the LanguageService host reads
   * `node` on every call, so the new fileNames/options are seen on its next program sync.
   */
  refresh(next: ConfigNode): void {
    this.#node = next;
  }

  // Materialize the LanguageService ONLY. Program/TypeChecker come from
  // getProgram(): a separate createProgram would double type-check cost and go
  // stale the moment the LanguageService rebuilt.
  materialize(): void {
    if (this.#ls) return;
    const ts = this.ts;
    const host = {
      ...createHostConfig(() => this.#node.fileNames, dirname(this.#node.path), this.versions),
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

  getLanguageService(): any {
    this.materialize();
    return this.#ls;
  }

  getProgram(): any {
    return this.getLanguageService().getProgram();
  }
}

// `fileNames` MUST come from parseJsonConfigFileContent (config-derived roots), never
// from program.getSourceFiles(): ownership routing counts roots, and files pulled in
// only through imports must not become owned.
export function readConfigWith(ts: Ts) {
  return (p: string): ConfigNode => {
    const read = ts.readConfigFile(p, ts.sys.readFile);
    if (read.error) {
      throw new InvalidTsconfigError(normalizePath(p), ts.flattenDiagnosticMessageText(read.error.messageText, '\n'));
    }
    const base = dirname(p);
    const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, base);
    return {
      path: normalizePath(p),
      references: (read.config.references ?? []).map((r: { path: string }) =>
        normalizePath(ts.resolveProjectReferencePath({ path: resolve(base, r.path) })),
      ),
      fileNames: parsed.fileNames.map(normalizePath),
      options: parsed.options,
    };
  };
}

/**
 * Build the workspace's projects from disk. A NON-root tsconfig that cannot be read or parsed (a
 * syntax error, a stale `references` entry naming a missing file) is reported through `onBroken`
 * and skipped, so the rest of the graph still answers (spec: partial results); what it would have
 * referenced is unknown until it parses again. Without `onBroken` every failure throws. The ROOT
 * failing still throws, and so does a graph left with no file-bearing project because its projects
 * are broken (their error, not "zero projects").
 */
export function buildProjects(ts: Ts, rootTsconfig: string, onBroken?: (configPath: string, detail: string) => void): ProjectHost[] {
  const root = normalizePath(rootTsconfig);
  const read = readConfigWith(ts);
  const broken: InvalidTsconfigError[] = [];
  const tolerant = (p: string): ConfigNode => {
    try {
      return read(p);
    } catch (e) {
      if (!onBroken || !(e instanceof InvalidTsconfigError) || pathKey(p) === pathKey(root)) throw e;
      broken.push(e);
      return { path: normalizePath(p), references: [], fileNames: [] }; // no files: resolveGraph skips it
    }
  };
  let nodes: ConfigNode[];
  try {
    nodes = resolveGraph(root, tolerant);
  } catch (e) {
    if (e instanceof EmptyGraphError && broken[0]) throw broken[0];
    throw e;
  }
  for (const e of broken) onBroken?.(e.configPath, e.detail);
  return nodes.map((n) => new ProjectHost(ts, n));
}

// Every project whose CURRENT Program contains `file` — the owner (file is one of its config
// roots) plus any sibling that pulls it in transitively via import. Program membership, not
// `ts.Symbol` identity: an imported file appears in `getSourceFiles()` even when it is not a
// config root of that project (test/project.test.ts:12-25), so this is the correct correlation
// for "which other projects already see this file", not "which one project owns it". The owner
// is always included by construction: its own fileNames are config roots of its own Program.
export function projectsSeeing(projects: ProjectHost[], file: string): ProjectHost[] {
  const want = pathKey(file);
  return projects.filter((p) =>
    (p.getProgram().getSourceFiles() as { fileName: string }[]).some((sf) => pathKey(sf.fileName) === want),
  );
}
