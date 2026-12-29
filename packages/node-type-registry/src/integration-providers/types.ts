/**
 * Typed integration provider catalog definitions.
 *
 * Each entry becomes one `compute_public.integration_providers` row seeded when
 * a database provisions `integration_providers_module`. Providers declare their
 * semantic icon ID (matching `@constructive-io/integration-icons`), their
 * extensible `card_shape`, their canonical `required_secrets` and
 * `required_configs`, and a `blocks-schema` `UIDocument` (`ui_schema`) that
 * describes the provider's connection/configuration form using the exact same
 * UI document format used for customer-facing forms.
 */

import type { UIDocument } from 'blocks-schema';

/** Built-in integration card layout shapes. */
export const KNOWN_CARD_SHAPES = [
  'api_key',
  'oauth',
  'cloud_key_pair',
  'host_credentials',
  'webhook',
  'custom'
] as const;

export type KnownCardShape = (typeof KNOWN_CARD_SHAPES)[number];

/**
 * Extensible card layout shape: built-in shapes get autocomplete while future
 * integration types can introduce new shape names without schema migrations.
 */
export type CardShape = KnownCardShape | (string & {});

/** Mirrors the `resource_requirement` composite type: `(name, required, provider)`. */
export interface IntegrationResourceRequirement {
  name: string;
  required: boolean;
  provider: string;
}

/** Brand styling and documentation metadata stored in the `brand` JSONB column. */
export interface IntegrationBrand {
  primaryColor?: string;
  accentColor?: string;
  docsUrl?: string;
  [key: string]: unknown;
}

/** Canonical definition of an external service integration provider. */
export interface IntegrationProviderDefinition {
  /** Stable URL-safe identifier (e.g. `mailgun`, `openai`, `aws_s3`). */
  slug: string;
  /** Human-readable brand label (e.g. `Mailgun`, `OpenAI`, `Amazon S3`). */
  name: string;
  /** Short summary shown when browsing integrations. */
  description: string;
  /** Browser category (e.g. `ai`, `email`, `database`, `storage`, `payments`). */
  category: string;
  /** Semantic icon ID matching `@constructive-io/integration-icons`. */
  icon: string;
  /** Brand styling and documentation metadata. */
  brand: IntegrationBrand;
  /** Card layout shape (`api_key`, `oauth`, `cloud_key_pair`, `host_credentials`, `webhook`, `custom`, or future shapes). */
  card_shape: CardShape;
  /** Canonical secret requirements for this provider. */
  required_secrets: IntegrationResourceRequirement[];
  /** Canonical config requirements for this provider. */
  required_configs: IntegrationResourceRequirement[];
  /** `blocks-schema` UIDocument describing the provider's connection form. */
  ui_schema: UIDocument;
}
