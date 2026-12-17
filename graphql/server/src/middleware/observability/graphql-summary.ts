import '../types';

import type { Request } from 'express';
import type { DocumentNode, SelectionSetNode } from 'graphql';
import { getOperationAST, Kind, parse } from 'graphql';

import type { GraphQLRequestSummary } from '../types';

const MAX_ROOT_FIELDS = 20;
const MAX_ERROR_CODES = 10;

/** GraphQL Name grammar — rejects arbitrary strings, whitespace, or PII in operationName. */
const SAFE_OPERATION_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

export const sanitizeOperationName = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  return SAFE_OPERATION_NAME.test(value) ? value : undefined;
};

/**
 * Extract only the operation type, validated operation name, and unique
 * top-level selected field names from a parsed GraphQL document. Arguments,
 * literals, aliases, and variables are never read or retained.
 */
export const extractOperationSummary = (
  document: DocumentNode,
  operationName?: string | null
): Pick<GraphQLRequestSummary, 'operationType' | 'operationName' | 'rootFields'> => {
  const operation = getOperationAST(document, operationName);
  const safeName = sanitizeOperationName(operation?.name?.value ?? operationName);
  if (!operation) {
    return safeName ? { operationName: safeName } : {};
  }

  const rootFields: string[] = [];
  const seenFields = new Set<string>();
  const seenFragments = new Set<string>();

  const walk = (selectionSet: SelectionSetNode): void => {
    for (const selection of selectionSet.selections) {
      if (rootFields.length >= MAX_ROOT_FIELDS) return;
      if (selection.kind === Kind.FIELD) {
        const fieldName = selection.name.value;
        if (!seenFields.has(fieldName)) {
          seenFields.add(fieldName);
          rootFields.push(fieldName);
        }
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        walk(selection.selectionSet);
      } else if (!seenFragments.has(selection.name.value)) {
        seenFragments.add(selection.name.value);
        const fragment = document.definitions.find(
          (def) => def.kind === Kind.FRAGMENT_DEFINITION && def.name.value === selection.name.value
        );
        if (fragment?.kind === Kind.FRAGMENT_DEFINITION) {
          walk(fragment.selectionSet);
        }
      }
    }
  };

  walk(operation.selectionSet);

  return {
    operationType: operation.operation,
    ...(safeName ? { operationName: safeName } : {}),
    ...(rootFields.length > 0 ? { rootFields } : {})
  };
};

/**
 * Best-effort AST metadata extraction from raw GraphQL request fields.
 * Only called on rare pre-execute failure paths; never retains or logs query
 * source text or inline arguments.
 */
export const extractOperationSummaryFromSource = (
  query: unknown,
  operationName?: unknown
): {
  summary: Pick<GraphQLRequestSummary, 'operationType' | 'operationName' | 'rootFields'>;
  parsed: boolean;
  parseFailed: boolean;
} => {
  const safeName = sanitizeOperationName(operationName);
  if (typeof query !== 'string' || query.trim().length === 0) {
    return {
      summary: safeName ? { operationName: safeName } : {},
      parsed: false,
      parseFailed: false
    };
  }

  try {
    const document = parse(query, { noLocation: true });
    return {
      summary: extractOperationSummary(document, typeof operationName === 'string' ? operationName : undefined),
      parsed: true,
      parseFailed: false
    };
  } catch {
    return {
      summary: safeName ? { operationName: safeName } : {},
      parsed: false,
      parseFailed: true
    };
  }
};

export const mergeGraphQLSummary = (
  req: Request | undefined,
  patch: Partial<GraphQLRequestSummary>
): void => {
  if (!req) return;
  const current: GraphQLRequestSummary = (req.graphqlSummary ??= {});

  if (patch.operationType) current.operationType = patch.operationType;
  if (patch.operationName) current.operationName = patch.operationName;
  if (patch.rootFields?.length) current.rootFields = patch.rootFields;

  if (patch.errorCodes?.length) {
    const codes = (current.errorCodes ??= []);
    for (const code of patch.errorCodes) {
      if (!code || codes.includes(code)) continue;
      if (codes.length >= MAX_ERROR_CODES) break;
      codes.push(code);
    }
  }

  if (patch.errorClass) {
    // 'internal' always takes precedence over 'public'.
    current.errorClass =
      current.errorClass === 'internal' || patch.errorClass === 'internal'
        ? 'internal'
        : 'public';
  }

  if (patch.errorId && !current.errorId) {
    current.errorId = patch.errorId;
  }
};

export const recordGraphQLError = (
  req: Request | undefined,
  code: string,
  errorClass: 'public' | 'internal',
  errorId?: string
): void => {
  mergeGraphQLSummary(req, {
    errorCodes: [code],
    errorClass,
    ...(errorId ? { errorId } : {})
  });
};
