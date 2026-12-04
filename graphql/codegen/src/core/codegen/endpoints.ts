/**
 * Endpoint registry generator: the typed `endpoints.ts` of a multi-target output, and the reader it uses.
 */
import * as t from '@babel/types';
import * as fs from 'fs';
import * as path from 'path';

import { addJSDocComment, asConst, generateCode } from './babel-ast';
import { getGeneratedFileHeader } from './utils';

export interface GeneratedEndpointFile {
  fileName: string;
  content: string;
}

const REGISTRY_MODULE = './endpoint-registry';

function readRegistryTemplate(): string {
  const templatePath = path.join(__dirname, 'templates', 'endpoint-registry.ts');
  const content = fs.readFileSync(templatePath, 'utf-8');
  const headerPattern = /\/\*\*[\s\S]*?\* NOTE: This file is read at codegen time and written to output\.[\s\S]*?\*\/\n*/;
  return content.replace(headerPattern, getGeneratedFileHeader('Endpoint registry: the endpoints of one environment as plain data, with a typed reader') + '\n');
}

function endpointsModule(targetNames: string[]): string {
  const targets = t.identifier('TARGETS');
  const targetType = t.tsTypeReference(t.identifier('Target'));

  const importRegistry = t.importDeclaration(
    [t.importSpecifier(t.identifier('createEndpointRegistry'), t.identifier('createEndpointRegistry'))],
    t.stringLiteral(REGISTRY_MODULE)
  );
  const importTypes = t.importDeclaration(
    [
      t.importSpecifier(t.identifier('EndpointContext'), t.identifier('EndpointContext')),
      t.importSpecifier(t.identifier('EndpointRegistry'), t.identifier('EndpointRegistry'))
    ],
    t.stringLiteral(REGISTRY_MODULE)
  );
  importTypes.importKind = 'type';

  const targetsConst = t.exportNamedDeclaration(
    t.variableDeclaration('const', [t.variableDeclarator(targets, asConst(t.arrayExpression(targetNames.map((name) => t.stringLiteral(name)))))])
  );
  addJSDocComment(targetsConst, ['The targets this project has a generated SDK for.']);

  const targetAlias = t.exportNamedDeclaration(
    t.tsTypeAliasDeclaration(t.identifier('Target'), null, t.tsIndexedAccessType(t.tsParenthesizedType(t.tsTypeQuery(targets)), t.tsNumberKeyword()))
  );

  const context = t.identifier('context');
  context.typeAnnotation = t.tsTypeAnnotation(t.tsTypeReference(t.identifier('EndpointContext'), t.tsTypeParameterInstantiation([targetType])));
  const define = t.functionDeclaration(
    t.identifier('defineEndpoints'),
    [context],
    t.blockStatement([t.returnStatement(t.callExpression(t.identifier('createEndpointRegistry'), [targets, t.identifier('context')]))])
  );
  define.returnType = t.tsTypeAnnotation(t.tsTypeReference(t.identifier('EndpointRegistry'), t.tsTypeParameterInstantiation([targetType])));
  const defineExport = t.exportNamedDeclaration(define);
  addJSDocComment(defineExport, [
    'The endpoints of one environment, checked against the targets of this project: data that lacks one of them',
    'does not compile, and does not load.',
    '',
    "  import data from '../.constructive/endpoints/prod.json';",
    '  export const endpoints = defineEndpoints(data);'
  ]);

  const body = generateCode([importRegistry, importTypes, t.exportAllDeclaration(t.stringLiteral(REGISTRY_MODULE)), targetsConst, targetAlias, defineExport]);
  return `${getGeneratedFileHeader('Typed endpoints of this project')}\n${body}`;
}

/** `endpoints.ts` and its reader, for the output root of a multi-target generation. */
export function generateEndpointFiles(targetNames: string[]): GeneratedEndpointFile[] {
  return [
    { fileName: 'endpoint-registry.ts', content: readRegistryTemplate() },
    { fileName: 'endpoints.ts', content: endpointsModule(targetNames) }
  ];
}
