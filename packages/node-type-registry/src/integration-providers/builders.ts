/**
 * Builders for integration provider `blocks-schema` `UIDocument` forms.
 *
 * Every provider's `ui_schema` is a standard `blocks-schema` `UIDocument`
 * (`formatVersion: "1.0"`, `type: "UISchema"`) — the exact same UI document
 * format used for customer-facing forms — so any `blocks-renderer` host can
 * render integration connection cards with zero custom layout JSON.
 */

import type { InputType, UIDocument, UINode } from 'blocks-schema';

export type FieldTarget = 'secret' | 'config';

export interface SelectOption {
  label: string;
  value: string;
}

export interface IntegrationFieldSpec {
  /** Matches the `required_secrets` or `required_configs` name (e.g. `OPENAI_API_KEY`). */
  name: string;
  label: string;
  target: FieldTarget;
  required?: boolean;
  description?: string;
  placeholder?: string;
  defaultValue?: string | number | boolean;
  widget?: 'Input' | 'Textarea' | 'Select' | 'NumberInput' | 'Switch' | 'JsonEditor';
  inputType?: InputType;
  options?: SelectOption[];
  step?: number;
}

export interface IntegrationFormSpec {
  slug: string;
  name: string;
  description: string;
  submitLabel?: string;
  fields: IntegrationFieldSpec[];
}

function fieldKey(name: string): string {
  return `field-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

export function buildFieldNode(spec: IntegrationFieldSpec): UINode {
  const widget = spec.widget ?? 'Input';
  const inputType =
    spec.inputType ?? (widget === 'Input' && spec.target === 'secret' ? 'password' : undefined);

  const props: UINode['props'] = {
    name: spec.name,
    label: spec.label,
    target: spec.target,
    ...(spec.required !== undefined ? { required: spec.required } : {}),
    ...(spec.description !== undefined ? { description: spec.description } : {}),
    ...(spec.placeholder !== undefined ? { placeholder: spec.placeholder } : {}),
    ...(spec.defaultValue !== undefined ? { defaultValue: spec.defaultValue } : {}),
    ...(inputType !== undefined ? { inputType } : {}),
    ...(spec.options !== undefined ? { options: spec.options } : {}),
    ...(spec.step !== undefined ? { step: spec.step } : {})
  };

  return {
    type: widget,
    key: fieldKey(spec.name),
    props,
    children: []
  };
}

/** Build a standard `blocks-schema` `UIDocument` wrapping a `Form` of fields. */
export function buildFormUiSchema(spec: IntegrationFormSpec): UIDocument {
  return {
    formatVersion: '1.0',
    type: 'UISchema',
    id: `integration-${spec.slug}`,
    meta: {
      title: `Connect ${spec.name}`,
      description: spec.description
    },
    page: {
      type: 'Page',
      key: 'page',
      props: {},
      children: [
        {
          type: 'Form',
          key: 'form',
          props: {
            submitLabel: spec.submitLabel ?? 'Save credentials'
          },
          children: spec.fields.map(buildFieldNode)
        }
      ]
    }
  };
}

/**
 * Build an OAuth `blocks-schema` `UIDocument` with a primary OAuth connect
 * action button and a credentials section for client app configuration.
 */
export function buildOAuthUiSchema(spec: IntegrationFormSpec): UIDocument {
  return {
    formatVersion: '1.0',
    type: 'UISchema',
    id: `integration-${spec.slug}`,
    meta: {
      title: `Connect ${spec.name}`,
      description: spec.description
    },
    page: {
      type: 'Page',
      key: 'page',
      props: {},
      children: [
        {
          type: 'Section',
          key: 'oauth-connect',
          props: {
            title: `Authorize with ${spec.name}`
          },
          children: [
            {
              type: 'Button',
              key: 'oauth-connect-button',
              props: {
                label: `Connect ${spec.name}`,
                variant: 'default'
              },
              actions: {
                click: {
                  type: 'handler',
                  handler: 'oauth_connect',
                  params: { provider: spec.slug }
                }
              },
              children: []
            }
          ]
        },
        {
          type: 'Form',
          key: 'form',
          props: {
            submitLabel: spec.submitLabel ?? 'Save OAuth credentials'
          },
          children: spec.fields.map(buildFieldNode)
        }
      ]
    }
  };
}
