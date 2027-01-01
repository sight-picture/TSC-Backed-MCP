// Structural types for the part of the workspace's own TypeScript that `src` reads. The compiler is
// loaded from the target workspace at runtime and never imported here (a structural guard forbids
// it), so these are declared by hand; compiler/resolve-typescript.ts casts to TsModule where it returns it.
//
// Declare only members `src` reads. test/ts-types.test.ts checks every shape against the real
// declarations of each supported TypeScript: the real type is assignable to ours, and we name no
// member the real one lacks. Parameter types are compared bivariantly (method syntax), so a
// parameter declared wider than the compiler's is not caught.
//
// `type` aliases, not interfaces: an alias stays assignable to Record<string, unknown>.

export type TsSpan = { start: number; length: number };

export type TsNode = {
  kind: number;
  flags: number;
  end: number;
  /** Undefined at runtime on a SourceFile, as the compiler's own declaration also leaves unsaid. */
  parent: TsNode;
  getStart(sourceFile?: TsSourceFile, includeJsDocComment?: boolean): number;
  getFullStart(): number;
  getChildren(sourceFile?: TsSourceFile): readonly TsNode[];
  getSourceFile(): TsSourceFile;
};
export type TsSourceFile = TsNode & { fileName: string; text: string; languageVariant: number; isDeclarationFile: boolean };

// Node shapes a type guard narrows to.
export type TsIdentifier = TsNode & { text: string; escapedText: unknown };
export type TsFileReference = { fileName: string; pos: number; end: number };
export type TsStringLiteral = TsNode & { text: string };
export type TsImportDeclaration = TsNode & {
  moduleSpecifier: TsNode;
  importClause?: { isTypeOnly: boolean; name?: TsNode; namedBindings?: TsNode };
};
export type TsExportAssignment = TsNode & { expression: TsNode; isExportEquals?: boolean };
export type TsExportDeclaration = TsNode & { moduleSpecifier?: TsNode; isTypeOnly: boolean; exportClause?: TsNode };
export type TsNamedBindings = TsNode & { elements: readonly (TsNode & { isTypeOnly: boolean; propertyName?: TsNode })[] };
export type TsImportEquals = TsNode & { isTypeOnly: boolean; moduleReference: TsNode };
export type TsExternalReference = TsNode & { expression: TsNode };
export type TsImportType = TsNode & { argument: TsNode; qualifier?: TsNode };
export type TsLiteralType = TsNode & { literal: TsNode };
export type TsIndexedAccessType = TsNode & { objectType: TsNode; indexType: TsNode };
export type TsParenthesizedType = TsNode & { type: TsNode };
export type TsUnionTypeNode = TsNode & { types: readonly TsNode[] };
export type TsTypeQuery = TsNode & { exprName: TsNode };
export type TsCallExpression = TsNode & { expression: TsNode; arguments: readonly TsNode[] };
export type TsSignatureDeclaration = TsNode & { name?: TsNode; type?: TsNode; body?: TsNode; parameters: readonly TsNode[] };
export type TsBinaryExpression = TsNode & { operatorToken: TsNode; left: TsNode };
export type TsElementAccessExpression = TsNode & { expression: TsNode; argumentExpression: TsNode };
export type TsObjectLiteralExpression = TsNode & { properties: readonly TsNode[] };
export type TsArrayLiteralExpression = TsNode & { elements: readonly TsNode[] };
export type TsTypedDeclaration = TsNode & { name: TsNode; type?: TsNode };
export type TsVariableDeclaration = TsTypedDeclaration & { initializer?: TsNode };
export type TsBindingPattern = TsNode & { elements: readonly TsNode[] };
export type TsBindingElement = TsNode & { name: TsNode; propertyName?: TsNode; dotDotDotToken?: TsNode; initializer?: TsNode };
export type TsExpressionContainer = TsNode & { expression: TsNode };
export type TsPropertyAssignment = TsNode & { name: TsNode; initializer: TsNode };
export type TsShorthandPropertyAssignment = TsNode & { name: TsIdentifier };
export type TsLoopInitializer = TsNode & { initializer: TsNode };
export type TsModuleDeclaration = TsNode & { name: TsNode };
export type TsQualifiedName = TsNode & { left: TsNode; right: TsNode };
export type TsPropertyAccessExpression = TsNode & { name: TsNode; expression: TsNode };
export type TsNewExpression = TsNode & { expression: TsNode };
export type TsComputedPropertyName = TsNode & { expression: TsNode };
export type TsHeritageClause = TsNode & { token: number; types: readonly TsNode[] };
/** A class-like (declaration or expression) or interface declaration. */
export type TsTypeDecl = TsNode & { name?: TsNode; heritageClauses?: readonly TsHeritageClause[] };

export type TsSymbol = { name: string; escapedName: unknown; flags: number; declarations?: TsNode[] };
/** Opaque: handed back to the checker, never read. */
export type TsSignature = object;
export type TsType = {
  flags: number;
  symbol: TsSymbol;
  getConstructSignatures(): readonly TsSignature[];
  getNumberIndexType(): TsType | undefined;
  isStringLiteral(): this is TsKeyType;
  isNumberLiteral(): this is TsKeyType;
  isUnion(): this is TsUnionType;
};
export type TsUnionType = TsType & { types: readonly TsType[] };
export type TsUniqueSymbolType = TsType & { escapedName: unknown };
export type TsIndexInfo = { keyType: TsType; type: TsType };
export type TsTypeReference = TsType & { target: TsType };
export type TsTupleTypeReference = TsTypeReference & { target: TsTupleType };
export type TsTupleType = TsType & { fixedLength: number; elementFlags: readonly number[] };
export type TsKeyType = TsType & { value: string | number };

export type TsChecker = {
  getSymbolAtLocation(node: TsNode): TsSymbol | undefined;
  getAliasedSymbol(symbol: TsSymbol): TsSymbol;
  getExportSymbolOfSymbol(symbol: TsSymbol): TsSymbol;
  getExportsOfModule(symbol: TsSymbol): TsSymbol[];
  getExportSpecifierLocalTargetSymbol(node: TsNode): TsSymbol | undefined;
  getShorthandAssignmentValueSymbol(node: TsNode | undefined): TsSymbol | undefined;
  getDeclaredTypeOfSymbol(symbol: TsSymbol): TsType;
  getTypeOfSymbolAtLocation(symbol: TsSymbol, node: TsNode): TsType;
  getTypeOfSymbol(symbol: TsSymbol): TsType;
  getTypeAtLocation(node: TsNode): TsType;
  getTypeFromTypeNode(node: TsNode): TsType;
  getSignatureFromDeclaration(node: TsSignatureDeclaration): TsSignature | undefined;
  getNonNullableType(type: TsType): TsType;
  getBaseConstraintOfType(type: TsType): TsType | undefined;
  getStringLiteralType(value: string): TsType;
  getNumberLiteralType(value: number): TsType;
  getFalseType(): TsType;
  isTypeAssignableTo(source: TsType, target: TsType): boolean;
  isArrayLikeType(type: TsType): boolean;
  isTupleType(type: TsType): boolean;
  getTypeArguments(type: TsTypeReference): readonly TsType[];
  resolveName(name: string, location: TsNode | undefined, meaning: number, excludeGlobals: boolean): TsSymbol | undefined;
  getSignaturesOfType(type: TsType, kind: number): readonly TsSignature[];
  getReturnTypeOfSignature(signature: TsSignature): TsType;
  getIndexInfosOfType(type: TsType): readonly TsIndexInfo[];
  getPropertiesOfType(type: TsType): TsSymbol[];
  getPropertyOfType(type: TsType, propertyName: string): TsSymbol | undefined;
  getTypeOfAssignmentPattern(pattern: TsNode): TsType;
  getRootSymbols(symbol: TsSymbol): readonly TsSymbol[];
};

/** INTERNAL compiler API, absent from typescript.d.ts, so it is kept apart from the checked shapes. */
export type TsCheckerInternal = {
  writeType(type: TsType, enclosing: TsNode | undefined, flags: number | undefined, writer: undefined, maximumLength: number): string;
  writeSignature(
    signature: TsSignature,
    enclosing: TsNode | undefined,
    flags: number | undefined,
    kind: number,
    writer: undefined,
    maximumLength: number,
  ): string;
};

export type TsProgram = {
  getSourceFile(fileName: string): TsSourceFile | undefined;
  getSourceFiles(): readonly TsSourceFile[];
  getTypeChecker(): TsChecker;
  getCompilerOptions(): object;
  isSourceFileDefaultLibrary(file: TsSourceFile): boolean;
  isSourceFileFromExternalLibrary(file: TsSourceFile): boolean;
  getModeForUsageLocation(file: TsSourceFile, usage: TsStringLiteral): number | undefined;
};

export type TsMessageChain = { messageText: string };

export type TsDiagnostic = {
  file?: Pick<TsSourceFile, 'fileName' | 'text'>;
  start?: number;
  length?: number;
  code: number;
  category: number;
  messageText: string | TsMessageChain;
  relatedInformation?: TsDiagnostic[];
};

export type TsDocSpan = { fileName: string; textSpan: TsSpan };
export type TsDefinition = TsDocSpan & { kind: string };
export type TsReference = TsDocSpan & { isWriteAccess: boolean };
export type TsImplementation = TsDocSpan & { kind: string };
export type TsNavTree = { text: string; kind: string; nameSpan?: TsSpan; spans: TsSpan[]; childItems?: TsNavTree[] };
export type TsNavigateToItem = {
  name: string;
  kind: string;
  containerName: string;
  fileName: string;
  matchKind: string;
  isCaseSensitive: boolean;
  textSpan: TsSpan;
};
export type TsCallItem = { file: string; kind: string; selectionSpan: TsSpan };
export type TsDisplayPart = { text: string; kind: string };
export type TsQuickInfo = { kind: string; documentation?: TsDisplayPart[] };
export type TsTextChange = { span: TsSpan; newText: string };
export type TsFileTextChanges = {
  fileName: string;
  textChanges: readonly TsTextChange[];
  isNewFile?: boolean;
};
export type TsCodeFix = {
  fixName: string;
  fixId?: unknown;
  description: string;
  changes: readonly TsFileTextChanges[];
  commands?: readonly unknown[];
};
export type TsRefactorAction = {
  name: string;
  description: string;
  kind?: string;
  isInteractive?: boolean;
  notApplicableReason?: string;
};
export type TsRefactor = { name: string; actions: readonly TsRefactorAction[] };
export type TsRefactorEdits = {
  edits: readonly TsFileTextChanges[];
  renameFilename?: string;
  renameLocation?: number;
  commands?: readonly unknown[];
  notApplicableReason?: string;
};
export type TsTextRange = { pos: number; end: number };
export type TsRefactorPreferences = { provideRefactorNotApplicableReason?: boolean };
export type TsRefactorFormat = {
  newLineCharacter?: string;
  indentSize?: number;
  tabSize?: number;
  convertTabsToSpaces?: boolean;
  insertSpaceBeforeAndAfterBinaryOperators?: boolean;
};
export type TsRenameInfo =
  | { canRename: true; triggerSpan: TsSpan }
  | { canRename: false; localizedErrorMessage: string };
export type TsRenameLocation = { fileName: string; textSpan: TsSpan; prefixText?: string; suffixText?: string };

export type TsLanguageService = {
  dispose(): void;
  getProgram(): TsProgram | undefined;
  getSyntacticDiagnostics(fileName: string): TsDiagnostic[];
  getSemanticDiagnostics(fileName: string): TsDiagnostic[];
  getSuggestionDiagnostics(fileName: string): TsDiagnostic[];
  getQuickInfoAtPosition(fileName: string, position: number): TsQuickInfo | undefined;
  getDefinitionAtPosition(fileName: string, position: number): readonly TsDefinition[] | undefined;
  getTypeDefinitionAtPosition(fileName: string, position: number): readonly TsDefinition[] | undefined;
  getReferencesAtPosition(fileName: string, position: number): TsReference[] | undefined;
  getImplementationAtPosition(fileName: string, position: number): readonly TsImplementation[] | undefined;
  getNavigationTree(fileName: string): TsNavTree;
  getNavigateToItems(
    searchValue: string,
    maxResultCount?: number,
    fileName?: string,
    excludeDtsFiles?: boolean,
    excludeLibFiles?: boolean,
  ): TsNavigateToItem[];
  prepareCallHierarchy(fileName: string, position: number): TsCallItem | TsCallItem[] | undefined;
  provideCallHierarchyIncomingCalls(fileName: string, position: number): { from: TsCallItem; fromSpans: TsSpan[] }[];
  provideCallHierarchyOutgoingCalls(fileName: string, position: number): { to: TsCallItem }[];
  getCodeFixesAtPosition(
    fileName: string,
    start: number,
    end: number,
    errorCodes: readonly number[],
    formatOptions: object,
    preferences: object,
  ): readonly TsCodeFix[];
  getCombinedCodeFix(
    scope: { type: 'file'; fileName: string }, fixId: string, formatOptions: object, preferences: object,
  ): Pick<TsCodeFix, 'changes' | 'commands'>;
  getApplicableRefactors(
    fileName: string, at: number | TsTextRange, preferences: TsRefactorPreferences,
    triggerReason: 'invoked', kind: string | undefined, includeInteractiveActions: boolean,
  ): readonly TsRefactor[];
  getEditsForRefactor(
    fileName: string, format: TsRefactorFormat, at: number | TsTextRange, refactorName: string,
    actionName: string, preferences: TsRefactorPreferences,
  ): TsRefactorEdits | undefined;
  getFormattingEditsForDocument(fileName: string, options: TsRefactorFormat): TsTextChange[];
  getFormattingEditsForRange(fileName: string, start: number, end: number, options: TsRefactorFormat): TsTextChange[];
  organizeImports(
    args: { type: 'file'; fileName: string; skipDestructiveCodeActions?: boolean; mode?: 'All' | 'SortAndCombine' | 'RemoveUnused' },
    formatOptions: { newLineCharacter?: string; insertSpaceAfterOpeningAndBeforeClosingNonemptyBraces?: boolean; insertSpaceAfterCommaDelimiter?: boolean },
    preferences: object,
  ): readonly TsFileTextChanges[];
  getRenameInfo(fileName: string, position: number, preferences: { allowRenameOfImportPath?: boolean }): TsRenameInfo;
  findRenameLocations(
    fileName: string,
    position: number,
    findInStrings: boolean,
    findInComments: boolean,
    preferences: { providePrefixAndSuffixTextForRename?: boolean },
  ): readonly TsRenameLocation[] | undefined;
};

export type TsSys = {
  /** Read by the compiler itself: `sys` is spread into the config parse host. */
  useCaseSensitiveFileNames: boolean;
  readFile(path: string, encoding?: string): string | undefined;
  fileExists(path: string): boolean;
  directoryExists(path: string): boolean;
  getDirectories(path: string): string[];
  readDirectory(
    path: string,
    extensions?: readonly string[],
    exclude?: readonly string[],
    include?: readonly string[],
    depth?: number,
  ): string[];
};

export type TsCommandLine = { options: object; fileNames: string[]; errors: TsDiagnostic[] };
export type TsModule = {
  getDefaultFormatCodeSettings(newLineCharacter?: string): TsRefactorFormat;
  sys: TsSys;
  ScriptTarget: { Latest: number };
  createSourceFile(fileName: string, text: string, target: number, setParentNodes: boolean): TsSourceFile;
  ScriptSnapshot: { fromString(text: string): unknown };
  createLanguageService(host: unknown, registry?: unknown): TsLanguageService;
  createDocumentRegistry(): unknown;
  getDefaultLibFilePath(options: unknown): string;
  readConfigFile(
    path: string,
    readFile: (path: string) => string | undefined,
  ): { config?: { references?: unknown }; error?: { messageText: string | TsMessageChain } };
  parseJsonConfigFileContent(
    json: unknown,
    host: TsSys,
    basePath: string,
  ): { fileNames: string[]; options: object; wildcardDirectories?: Record<string, number> };
  getOutputFileNames(commandLine: TsCommandLine, inputFileName: string, ignoreCase: boolean): readonly string[];
  resolveModuleName(
    name: string, containingFile: string, options: object, host: TsSys,
    cache: undefined, redirected: undefined, mode: number | undefined,
  ): { resolvedModule?: { resolvedFileName: string; isExternalLibraryImport?: boolean } };
  resolveProjectReferencePath(ref: { path: string }): string;
  flattenDiagnosticMessageText(message: string | TsMessageChain | undefined, newLine: string): string;
  displayPartsToString(parts: TsDisplayPart[] | undefined): string;
  /** Stops at, and returns, the first truthy value the callback answers. */
  forEachChild<T>(node: TsNode, visit: (child: TsNode) => T | undefined): T | undefined;
  getNameOfDeclaration(node: TsNode | undefined): TsNode | undefined;
  SyntaxKind: {
    JsxTextAllWhiteSpaces: number; EndOfFileToken: number; FirstTriviaToken: number; LastTriviaToken: number;
    FirstPunctuation: number; LastPunctuation: number; TemplateExpression: number; TemplateSpan: number;
    FirstKeyword: number; LastKeyword: number; JSDoc: number; ImplementsKeyword: number; ExtendsKeyword: number; ImportKeyword: number; ImportClause: number; ExpressionStatement: number; LessThanToken: number; GreaterThanToken: number; TaggedTemplateExpression: number;
    Constructor: number; ConstructSignature: number; ConstructorType: number; IndexSignature: number;
    Decorator: number; IfStatement: number; ForStatement: number; ForInStatement: number;
    ForOfStatement: number; WhileStatement: number; DoStatement: number; CaseClause: number;
    CatchClause: number; ConditionalExpression: number; AmpersandAmpersandToken: number;
    BarBarToken: number; QuestionQuestionToken: number; EqualsToken: number; ArrowFunction: number;
  };
  NodeFlags: { JavaScriptFile: number };
  ModifierFlags: { Export: number; Static: number; Ambient: number; Accessor: number };
  getCombinedModifierFlags(node: TsNode): number;
  isVariableDeclarationList(node: TsNode): boolean;
  isVariableStatement(node: TsNode): boolean;
  isVariableDeclaration(node: TsNode): node is TsVariableDeclaration;
  isTypeParameterDeclaration(node: TsNode): boolean;
  isParameter(node: TsNode): node is TsTypedDeclaration;
  getJSDocType(node: TsNode): TsNode | undefined;
  getJSDocReturnType(node: TsNode): TsNode | undefined;
  isFunctionDeclaration(node: TsNode): boolean;
  isTypeAliasDeclaration(node: TsNode): boolean;
  isEnumDeclaration(node: TsNode): boolean;
  isExportAssignment(node: TsNode): node is TsExportAssignment;
  isExportSpecifier(node: TsNode): boolean;
  isImportSpecifier(node: TsNode): boolean;
  isNamespaceImport(node: TsNode): boolean;
  isFunctionLike(node: TsNode | undefined): node is TsSignatureDeclaration;
  isMethodDeclaration(node: TsNode): node is TsSignatureDeclaration;
  isGetAccessorDeclaration(node: TsNode): boolean;
  isSetAccessorDeclaration(node: TsNode): boolean;
  isPropertyDeclaration(node: TsNode): node is TsTypedDeclaration;
  isPropertySignature(node: TsNode): node is TsTypedDeclaration;
  isParameterPropertyDeclaration(node: TsNode, parent: TsNode): boolean;
  isTypeNode(node: TsNode): boolean;
  isElementAccessExpression(node: TsNode): node is TsElementAccessExpression;
  isBindingElement(node: TsNode): node is TsBindingElement;
  isObjectBindingPattern(node: TsNode): node is TsBindingPattern;
  isArrayBindingPattern(node: TsNode): node is TsBindingPattern;
  isSpreadElement(node: TsNode): node is TsExpressionContainer;
  isObjectLiteralExpression(node: TsNode): node is TsObjectLiteralExpression;
  isArrayLiteralExpression(node: TsNode): node is TsArrayLiteralExpression;
  isPropertyAssignment(node: TsNode): node is TsPropertyAssignment;
  isShorthandPropertyAssignment(node: TsNode): node is TsShorthandPropertyAssignment;
  isForOfStatement(node: TsNode): node is TsLoopInitializer;
  isForInStatement(node: TsNode): node is TsLoopInitializer;
  isSpreadAssignment(node: TsNode): node is TsExpressionContainer;
  isParenthesizedExpression(node: TsNode): node is TsExpressionContainer;
  isNonNullExpression(node: TsNode): node is TsExpressionContainer;
  isAsExpression(node: TsNode): node is TsExpressionContainer;
  isTypeAssertionExpression(node: TsNode): node is TsExpressionContainer;
  isSatisfiesExpression(node: TsNode): node is TsExpressionContainer;
  isBinaryExpression(node: TsNode): node is TsBinaryExpression;
  LanguageVariant: { JSX: number };
  SymbolFlags: { Alias: number; Type: number; Value: number; Class: number; Interface: number; TypeAlias: number; Optional: number };
  TypeFlags: { UniqueESSymbol: number; TypeParameter: number; String: number; Number: number; Any: number; Unknown: number; Never: number };
  ElementFlags: { Variadic: number };
  SignatureKind: { Call: number; Construct: number };
  DiagnosticCategory: { [category: number]: string };
  isStringLiteralLike(node: TsNode | TsFileReference): node is TsStringLiteral;
  isNumericLiteral(node: TsNode): node is TsStringLiteral;
  isToken(node: TsNode): boolean;
  isBigIntLiteral(node: TsNode): node is TsStringLiteral;
  isRegularExpressionLiteral(node: TsNode): node is TsStringLiteral;
  isJsxText(node: TsNode): node is TsStringLiteral;
  isTemplateLiteralToken(node: TsNode): node is TsStringLiteral & { rawText?: string };
  isJSDocImportTag(node: TsNode): node is TsImportDeclaration;
  isImportDeclaration(node: TsNode): node is TsImportDeclaration;
  isExportDeclaration(node: TsNode): node is TsExportDeclaration;
  isNamedImports(node: TsNode): node is TsNamedBindings;
  isNamedExports(node: TsNode): node is TsNamedBindings;
  isImportEqualsDeclaration(node: TsNode): node is TsImportEquals;
  isExternalModuleReference(node: TsNode): node is TsExternalReference;
  isImportTypeNode(node: TsNode): node is TsImportType;
  isLiteralTypeNode(node: TsNode): node is TsLiteralType;
  isIndexedAccessTypeNode(node: TsNode): node is TsIndexedAccessType;
  isParenthesizedTypeNode(node: TsNode): node is TsParenthesizedType;
  isUnionTypeNode(node: TsNode): node is TsUnionTypeNode;
  isTypeQueryNode(node: TsNode): node is TsTypeQuery;
  isCallExpression(node: TsNode): node is TsCallExpression;
  isModuleDeclaration(node: TsNode): node is TsModuleDeclaration;
  isIdentifier(node: TsNode): node is TsIdentifier;
  isPrivateIdentifier(node: TsNode): node is TsIdentifier;
  isClassDeclaration(node: TsNode): node is TsTypeDecl;
  isInterfaceDeclaration(node: TsNode): node is TsTypeDecl;
  isClassLike(node: TsNode): node is TsTypeDecl;
  isComputedPropertyName(node: TsNode): node is TsComputedPropertyName;
  isQualifiedName(node: TsNode): node is TsQualifiedName;
  isPropertyAccessExpression(node: TsNode): node is TsPropertyAccessExpression;
  isExpressionWithTypeArguments(node: TsNode): node is TsNode & { expression: TsNode };
  isHeritageClause(node: TsNode): node is TsHeritageClause;
  isTypeReferenceNode(node: TsNode): boolean;
  isNewExpression(node: TsNode): node is TsNewExpression;
  isJsxOpeningElement(node: TsNode): boolean;
  isJsxOpeningFragment(node: TsNode): boolean;
  isJsxElement(node: TsNode): boolean;
  isJsxSelfClosingElement(node: TsNode): boolean;
  isJsxFragment(node: TsNode): boolean;
};
