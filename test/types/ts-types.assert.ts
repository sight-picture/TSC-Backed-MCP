// Type-only check of src/compiler/ts-types.ts against the real declarations of one TypeScript.
// Compiled once per supported version by test/ts-types.test.ts, which points `real-typescript` at
// that version's typescript.d.ts. Not part of `npm run typecheck` (the matrix trees it needs are
// installed by the vitest global setup).
import type * as real from 'real-typescript';
import type * as ours from '../../src/compiler/ts-types.js';

// Every shape ts-types.ts exports, plus the object shapes it declares inline (dotted names), each
// beside the real declaration it describes. TsCheckerInternal is absent: writeType and
// writeSignature are not in typescript.d.ts.
type Ours = {
  TsModule: ours.TsModule;
  'TsModule.ScriptSnapshot': ours.TsModule['ScriptSnapshot'];
  'TsModule.SyntaxKind': ours.TsModule['SyntaxKind'];
  'TsModule.ModifierFlags': ours.TsModule['ModifierFlags'];
  'TsModule.LanguageVariant': ours.TsModule['LanguageVariant'];
  'TsModule.SymbolFlags': ours.TsModule['SymbolFlags'];
  'TsModule.TypeFlags': ours.TsModule['TypeFlags'];
  'TsModule.ElementFlags': ours.TsModule['ElementFlags'];
  'TsModule.SignatureKind': ours.TsModule['SignatureKind'];
  'TsModule.DiagnosticCategory': ours.TsModule['DiagnosticCategory'];
  'readConfigFile()': ReturnType<ours.TsModule['readConfigFile']>;
  'readConfigFile().error': NonNullable<ReturnType<ours.TsModule['readConfigFile']>['error']>;
  'parseJsonConfigFileContent()': ReturnType<ours.TsModule['parseJsonConfigFileContent']>;
  'resolveProjectReferencePath(ref)': Parameters<ours.TsModule['resolveProjectReferencePath']>[0];
  TsSys: ours.TsSys;
  TsSpan: ours.TsSpan;
  TsNode: ours.TsNode;
  TsFileReference: ours.TsFileReference;
  TsStringLiteral: ours.TsStringLiteral;
  TsImportDeclaration: ours.TsImportDeclaration;
  TsExportDeclaration: ours.TsExportDeclaration;
  TsNamedBindings: ours.TsNamedBindings;
  TsImportEquals: ours.TsImportEquals;
  TsExternalReference: ours.TsExternalReference;
  TsImportType: ours.TsImportType;
  TsLiteralType: ours.TsLiteralType;
  TsCallExpression: ours.TsCallExpression;
  TsSignatureDeclaration: ours.TsSignatureDeclaration;
  TsBinaryExpression: ours.TsBinaryExpression;
  TsElementAccessExpression: ours.TsElementAccessExpression;
  TsArrayLiteralExpression: ours.TsArrayLiteralExpression;
  TsBindingElement: ours.TsBindingElement;
  TsBindingPattern: ours.TsBindingPattern;
  TsSpreadElement: ours.TsSpreadElement;
  TsPropertyAssignment: ours.TsPropertyAssignment;
  TsShorthandPropertyAssignment: ours.TsShorthandPropertyAssignment;
  TsForOfStatement: ours.TsForOfStatement;
  TsKeyType: ours.TsKeyType;
  TsModuleDeclaration: ours.TsModuleDeclaration;
  'importClause': NonNullable<ours.TsImportDeclaration['importClause']>;
  'binding': ours.TsNamedBindings['elements'][number];
  'resolveModuleName()': ReturnType<ours.TsModule['resolveModuleName']>;
  'resolvedModule': NonNullable<ReturnType<ours.TsModule['resolveModuleName']>['resolvedModule']>;
  TsSourceFile: ours.TsSourceFile;
  TsIdentifier: ours.TsIdentifier;
  TsQualifiedName: ours.TsQualifiedName;
  TsPropertyAccessExpression: ours.TsPropertyAccessExpression;
  TsNewExpression: ours.TsNewExpression;
  TsComputedPropertyName: ours.TsComputedPropertyName;
  TsHeritageClause: ours.TsHeritageClause;
  TsTypeDecl: ours.TsTypeDecl;
  TsSymbol: ours.TsSymbol;
  TsSignature: ours.TsSignature;
  TsType: ours.TsType;
  TsUnionType: ours.TsUnionType;
  TsUniqueSymbolType: ours.TsUniqueSymbolType;
  TsIndexInfo: ours.TsIndexInfo;
  TsTypeReference: ours.TsTypeReference;
  TsTupleTypeReference: ours.TsTupleTypeReference;
  TsTupleType: ours.TsTupleType;
  TsChecker: ours.TsChecker;
  TsProgram: ours.TsProgram;
  TsMessageChain: ours.TsMessageChain;
  TsDiagnostic: ours.TsDiagnostic;
  'TsDiagnostic.file': NonNullable<ours.TsDiagnostic['file']>;
  TsDocSpan: ours.TsDocSpan;
  TsDefinition: ours.TsDefinition;
  TsReference: ours.TsReference;
  TsImplementation: ours.TsImplementation;
  TsNavTree: ours.TsNavTree;
  TsNavigateToItem: ours.TsNavigateToItem;
  TsCallItem: ours.TsCallItem;
  TsDisplayPart: ours.TsDisplayPart;
  TsQuickInfo: ours.TsQuickInfo;
  TsCodeFix: ours.TsCodeFix;
  TsRenameInfo: ours.TsRenameInfo;
  'TsRenameInfo.success': Extract<ours.TsRenameInfo, { canRename: true }>;
  'TsRenameInfo.failure': Extract<ours.TsRenameInfo, { canRename: false }>;
  TsRenameLocation: ours.TsRenameLocation;
  TsLanguageService: ours.TsLanguageService;
  'getRenameInfo(preferences)': Parameters<ours.TsLanguageService['getRenameInfo']>[2];
  'findRenameLocations(preferences)': Parameters<ours.TsLanguageService['findRenameLocations']>[4];
  'provideCallHierarchyIncomingCalls()': ReturnType<ours.TsLanguageService['provideCallHierarchyIncomingCalls']>[number];
  'provideCallHierarchyOutgoingCalls()': ReturnType<ours.TsLanguageService['provideCallHierarchyOutgoingCalls']>[number];
};

type Real = {
  TsModule: typeof real;
  'TsModule.ScriptSnapshot': typeof real.ScriptSnapshot;
  'TsModule.SyntaxKind': typeof real.SyntaxKind;
  'TsModule.ModifierFlags': typeof real.ModifierFlags;
  'TsModule.LanguageVariant': typeof real.LanguageVariant;
  'TsModule.SymbolFlags': typeof real.SymbolFlags;
  'TsModule.TypeFlags': typeof real.TypeFlags;
  'TsModule.ElementFlags': typeof real.ElementFlags;
  'TsModule.SignatureKind': typeof real.SignatureKind;
  'TsModule.DiagnosticCategory': typeof real.DiagnosticCategory;
  'readConfigFile()': ReturnType<typeof real.readConfigFile>;
  'readConfigFile().error': real.Diagnostic;
  'parseJsonConfigFileContent()': real.ParsedCommandLine;
  'resolveProjectReferencePath(ref)': real.ProjectReference;
  TsSys: real.System;
  TsSpan: real.TextSpan;
  TsNode: real.Node;
  TsFileReference: real.FileReference;
  TsStringLiteral: real.StringLiteralLike | real.NumericLiteral;
  TsImportDeclaration: real.ImportDeclaration;
  TsExportDeclaration: real.ExportDeclaration;
  TsNamedBindings: real.NamedImports | real.NamedExports;
  TsImportEquals: real.ImportEqualsDeclaration;
  TsExternalReference: real.ExternalModuleReference;
  TsImportType: real.ImportTypeNode;
  TsLiteralType: real.LiteralTypeNode;
  TsCallExpression: real.CallExpression;
  TsSignatureDeclaration: real.SignatureDeclaration;
  TsBinaryExpression: real.BinaryExpression;
  TsElementAccessExpression: real.ElementAccessExpression;
  TsArrayLiteralExpression: real.ArrayLiteralExpression;
  TsBindingElement: real.BindingElement;
  TsBindingPattern: real.BindingPattern;
  TsSpreadElement: real.SpreadElement;
  TsPropertyAssignment: real.PropertyAssignment;
  TsShorthandPropertyAssignment: real.ShorthandPropertyAssignment;
  TsForOfStatement: real.ForOfStatement;
  TsKeyType: real.StringLiteralType | real.NumberLiteralType;
  TsModuleDeclaration: real.ModuleDeclaration;
  'importClause': real.ImportClause;
  'binding': real.ImportSpecifier | real.ExportSpecifier;
  'resolveModuleName()': real.ResolvedModuleWithFailedLookupLocations;
  'resolvedModule': real.ResolvedModuleFull;
  TsSourceFile: real.SourceFile;
  TsIdentifier: real.Identifier | real.PrivateIdentifier;
  TsQualifiedName: real.QualifiedName;
  TsPropertyAccessExpression: real.PropertyAccessExpression;
  TsNewExpression: real.NewExpression;
  TsComputedPropertyName: real.ComputedPropertyName;
  TsHeritageClause: real.HeritageClause;
  TsTypeDecl: real.ClassDeclaration | real.InterfaceDeclaration;
  TsSymbol: real.Symbol;
  TsSignature: real.Signature;
  TsType: real.Type;
  TsUnionType: real.UnionType;
  TsUniqueSymbolType: real.UniqueESSymbolType;
  TsIndexInfo: real.IndexInfo;
  TsTypeReference: real.TypeReference;
  TsTupleTypeReference: real.TupleTypeReference;
  TsTupleType: real.TupleType;
  TsChecker: real.TypeChecker;
  TsProgram: real.Program;
  TsMessageChain: real.DiagnosticMessageChain;
  TsDiagnostic: real.Diagnostic;
  'TsDiagnostic.file': real.SourceFile;
  TsDocSpan: real.DocumentSpan;
  TsDefinition: real.DefinitionInfo;
  TsReference: real.ReferenceEntry;
  TsImplementation: real.ImplementationLocation;
  TsNavTree: real.NavigationTree;
  TsNavigateToItem: real.NavigateToItem;
  TsCallItem: real.CallHierarchyItem;
  TsDisplayPart: real.SymbolDisplayPart;
  TsQuickInfo: real.QuickInfo;
  TsCodeFix: real.CodeFixAction;
  TsRenameInfo: real.RenameInfo;
  'TsRenameInfo.success': real.RenameInfoSuccess;
  'TsRenameInfo.failure': real.RenameInfoFailure;
  TsRenameLocation: real.RenameLocation;
  TsLanguageService: real.LanguageService;
  'getRenameInfo(preferences)': real.UserPreferences;
  'findRenameLocations(preferences)': real.UserPreferences;
  'provideCallHierarchyIncomingCalls()': real.CallHierarchyIncomingCall;
  'provideCallHierarchyOutgoingCalls()': real.CallHierarchyOutgoingCall;
};

// 1. Each real declaration is assignable to ours, so the casts in resolve-typescript.ts hold.
type Assignable<Expected, Actual extends Expected> = Actual;
export type RealIsAssignable = Assignable<Ours, Real>;
// That demands a Real entry for every Ours key; this demands the converse, or a shape listed only in
// Real would be checked by nothing.
type NoneUnlisted<T extends never> = T;
export type EveryRealShapeIsListed = NoneUnlisted<Exclude<keyof Real, keyof Ours>>;

// 2. We name no member the real shape lacks: assignability alone lets a misspelled OPTIONAL member
// through. `Keys` distributes over unions. config.references is beyond reach: the real `config` is any.
type Keys<T> = T extends unknown ? keyof T : never;
// (`number` is the key of an index signature, not a member name.)
type ExtraMembers = { [K in keyof Ours]: Exclude<Keys<Ours[K]>, Keys<Real[K]> | number> };
type NoneExtra<T extends Record<keyof Ours, never>> = T;
export type NoExtraMembers = NoneExtra<ExtraMembers>;
