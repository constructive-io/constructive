// JSON Schema sanitizer for MCP `tools/list` responses.
//
// Strict Go/RE2 schema validators (such as Antigravity's toolbox builder)
// reject an entire MCP toolset if any tool contains ECMAScript-only regex
// constructs in `pattern` or `patternProperties`, and several MCP clients
// reject top-level `oneOf` / `anyOf` / `allOf` combinators on tool input
// schemas. Sanitizing at advertisement time keeps every harness compatible
// while tools can still validate full schemas internally on execution.

const SCHEMA_MAP_KEYS = new Set(['properties', '$defs', 'definitions', 'dependentSchemas']);
const SCHEMA_DATA_KEYS = new Set(['enum', 'const', 'default', 'examples']);
const TOP_LEVEL_COMBINATORS = ['allOf', 'oneOf', 'anyOf'] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepCloneData(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(deepCloneData);
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = deepCloneData(entry);
    }
    return out;
  }
  return value;
}

function sanitizeNode(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(sanitizeNode);
  }
  if (!isPlainObject(node)) {
    return node;
  }

  const out: Record<string, unknown> = {};
  let droppedPatternProperties = false;

  for (const [key, value] of Object.entries(node)) {
    if (key === 'pattern' && typeof value === 'string') {
      continue;
    }
    if (key === 'patternProperties' && isPlainObject(value)) {
      droppedPatternProperties = true;
      continue;
    }
    if (SCHEMA_MAP_KEYS.has(key) && isPlainObject(value)) {
      const mapped: Record<string, unknown> = {};
      for (const [mapKey, mapValue] of Object.entries(value)) {
        mapped[mapKey] = sanitizeNode(mapValue);
      }
      out[key] = mapped;
      continue;
    }
    if (SCHEMA_DATA_KEYS.has(key)) {
      out[key] = deepCloneData(value);
      continue;
    }
    out[key] = sanitizeNode(value);
  }

  // Dropping `patternProperties` while keeping `additionalProperties: false`
  // would cause validators to reject keys that were previously matched by the
  // dropped regex properties.
  if (droppedPatternProperties && out.additionalProperties === false) {
    delete out.additionalProperties;
  }

  return out;
}

function mergeCombinatorBranches(
  target: Record<string, unknown>,
  branches: unknown[],
  mergeRequired: boolean,
): void {
  const targetProps: Record<string, unknown> = isPlainObject(target.properties)
    ? { ...target.properties }
    : {};
  let hasMergedProps = isPlainObject(target.properties);

  const requiredSet = new Set<string>(
    Array.isArray(target.required)
      ? target.required.filter((item): item is string => typeof item === 'string')
      : [],
  );
  let hasMergedRequired = Array.isArray(target.required);

  for (const rawBranch of branches) {
    if (!isPlainObject(rawBranch)) continue;

    if (isPlainObject(rawBranch.properties)) {
      hasMergedProps = true;
      for (const [propName, propSchema] of Object.entries(rawBranch.properties)) {
        if (!(propName in targetProps)) {
          targetProps[propName] = propSchema;
        }
      }
    }

    if (mergeRequired && Array.isArray(rawBranch.required)) {
      hasMergedRequired = true;
      for (const reqKey of rawBranch.required) {
        if (typeof reqKey === 'string') {
          requiredSet.add(reqKey);
        }
      }
    }

    if (typeof target.description !== 'string' && typeof rawBranch.description === 'string') {
      target.description = rawBranch.description;
    }
  }

  if (hasMergedProps) {
    target.properties = targetProps;
  }
  if (hasMergedRequired && requiredSet.size > 0) {
    target.required = [...requiredSet];
  }
}

/**
 * Deep-clones a JSON Schema, strips `pattern` and `patternProperties` at every
 * depth for RE2/Go compatibility, and flattens/strips top-level `oneOf`,
 * `anyOf`, and `allOf` combinators while preserving `type: "object"`,
 * `properties`, `required`, `description`, `enum`, `items`, and
 * `additionalProperties`.
 */
export function sanitizeMcpSchema(schema: Record<string, unknown>): Record<string, unknown> {
  if (!isPlainObject(schema)) {
    return { type: 'object', properties: {} };
  }

  const sanitized = sanitizeNode(schema);
  if (!isPlainObject(sanitized)) {
    return { type: 'object', properties: {} };
  }

  let hadTopLevelCombinator = false;
  for (const combinator of TOP_LEVEL_COMBINATORS) {
    const branches = sanitized[combinator];
    if (Array.isArray(branches)) {
      hadTopLevelCombinator = true;
      mergeCombinatorBranches(sanitized, branches, combinator === 'allOf');
    }
    if (combinator in sanitized) {
      hadTopLevelCombinator = true;
      delete sanitized[combinator];
    }
  }

  if (typeof sanitized.type !== 'string') {
    sanitized.type = 'object';
  }
  if (
    hadTopLevelCombinator &&
    sanitized.type === 'object' &&
    !isPlainObject(sanitized.properties)
  ) {
    sanitized.properties = {};
  }

  return sanitized;
}
