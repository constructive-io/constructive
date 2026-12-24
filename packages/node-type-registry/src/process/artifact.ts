import { conditionDefs, triggerConditionsProperty } from '../conditions';
import type { NodeTypeDefinition } from '../types';

/**
 * Machine-produced artifacts of a file.
 *
 * One node instance per kind of artifact (card, description, ocr, transcript,
 * text, table_schema, summary, or a tenant's own). The first instance on a
 * storage module's files table creates the derived companion
 * `<files>_artifacts` (a derived table of kind `artifacts`, like `_chunks`
 * and `_translations`): one row per (file, kind, name, lang_code) carrying
 * status, error, content, data and provenance. An instance without `families`
 * adds an enqueue trigger on the files table's transition to
 * status = 'uploaded'; an instance with `families` adds an enqueue trigger on
 * the artifacts companion when the file's `card` artifact turns `ready` with
 * a matching `data.family`. Both route through the quota-gated
 * function_invocations ledger.
 *
 * Artifacts are platform output: readable by whoever can read the file (the
 * companion derives the file's SELECT policies), written only by the task
 * over the function lane through the generated SECURITY DEFINER writers
 * `<files>_plan_artifact`, `<files>_write_artifact` and
 * `<files>_fail_artifact`. The node provisions nothing else: the generator
 * refuses when the task is not registered, when the table is not a storage
 * files table, or when the scope has no invocation ledger.
 */
export const ProcessArtifact: NodeTypeDefinition = {
  name: 'ProcessArtifact',
  slug: 'process_artifact',
  category: 'process',
  display_name: 'File Artifact',
  description:
    'Produces one kind of machine-made artifact (card, description, OCR text, transcript, document text, ' +
    'table schema, summary, or a custom kind) for the files of a storage files table. Creates the ' +
    'derived <files>_artifacts table on first use (one row per file, kind, name and lang_code; ' +
    'policies and grants follow the files table), enqueues the registered task when a file ' +
    'reaches status = \'uploaded\' (or when its card artifact turns ready with a matching family), ' +
    'and generates the lane-guarded writers the task calls back.',
  parameter_schema: {
    type: 'object',
    $defs: conditionDefs,
    required: ['kind', 'task_identifier'],
    properties: {

      // ── Artifact ──────────────────────────────────────────────────
      kind: {
        type: 'string',
        description:
          'Kind of artifact this lane produces. Platform kinds are card (what the file is; written for every file), ' +
          'description, ocr, transcript, text, table_schema and summary; any other lowercase identifier is a tenant-defined kind.'
      },

      // ── Job routing ───────────────────────────────────────────────
      task_identifier: {
        type: 'string',
        format: 'function-ref',
        description:
          'Task identifier of the function that produces the artifact (namespace:name). ' +
          'Must resolve through the function registry for this database at provisioning time.'
      },

      // ── Model config (optional — flows into job payload) ──────────
      model: {
        type: 'string',
        description:
          'Model identifier the task should use. When omitted the task falls back to the ' +
          'tenant\'s config, then the platform\'s; with none the job fails.'
      },
      provider: {
        type: 'string',
        description:
          'Model provider name. When omitted the task falls back to runtime config.'
      },

      // ── MIME scoping ──────────────────────────────────────────────
      mime_patterns: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Optional MIME type LIKE patterns to match. Multiple patterns are OR\'d together. ' +
          'When omitted every uploaded file is processed.'
      },
      families: {
        type: 'array',
        items: {
          type: 'string',
          enum: ['text', 'code', 'document', 'office', 'image', 'audio', 'video', 'tabular', 'archive', 'unknown']
        },
        description:
          'Content families this lane processes, as the file\'s card artifact reports them (data.family). ' +
          'When given, the lane fires when the card turns ready with one of these families instead of when the ' +
          'file is uploaded, so it needs a card lane on the same files table. Not combined with mime_patterns.'
      },
      trigger_conditions: triggerConditionsProperty,

      // ── Table naming ──────────────────────────────────────────────
      artifacts_table_name: {
        type: 'string',
        description:
          'Override the artifacts table name. Defaults to {files_table}_artifacts. ' +
          'Every ProcessArtifact node on one files table must name the same table.'
      },

      // ── Search indexes ────────────────────────────────────────────
      entity_field: {
        type: 'string',
        format: 'column-ref',
        description: 'Column on the files table that holds (or references) the entity_id for billing scope. Forwarded to the composed JobTrigger.'
      },
      entity_lookup: {
        type: 'object',
        description: 'FK lookup configuration for resolving entity_id through a related table. Forwarded to the composed JobTrigger.',
        properties: {
          obj_table: { type: 'string', description: 'Name of the related table to look up entity_id from' },
          obj_schema: { type: 'string', description: 'Schema of the related table (user-facing name, optional)' },
          obj_field: { type: 'string', format: 'column-ref', description: 'Column on the related table that holds the entity_id' }
        },
        required: ['obj_table', 'obj_field']
      },

      // ── Job options ───────────────────────────────────────────────
      queue_name: {
        type: 'string',
        description: 'Job queue name for the task',
        default: 'process_artifact'
      },
      max_attempts: {
        type: 'integer',
        description: 'Maximum number of retry attempts',
        default: 5
      },
      priority: {
        type: 'integer',
        description: 'Job priority (lower = higher priority)',
        default: 0
      }
    }
  },
  tags: [
    'artifacts',
    'files',
    'processing',
    'jobs',
    'ai'
  ]
};
