/**
 * Canonical integration provider catalog.
 *
 * Each entry defines an external service integration with its semantic icon ID
 * (matching `@constructive-io/integration-icons`), extensible `card_shape`,
 * canonical secret/config requirements, and a `blocks-schema` `UIDocument`
 * (`ui_schema`) for rendering connection forms.
 */

import {
  buildFormUiSchema,
  buildOAuthUiSchema,
  type IntegrationFieldSpec
} from './builders';
import type {
  CardShape,
  IntegrationBrand,
  IntegrationProviderDefinition
} from './types';

interface ProviderSpec {
  slug: string;
  name: string;
  description: string;
  category: string;
  icon: string;
  brand: IntegrationBrand;
  card_shape: CardShape;
  submitLabel?: string;
  fields: IntegrationFieldSpec[];
}

function defineProvider(spec: ProviderSpec): IntegrationProviderDefinition {
  const required_secrets = spec.fields
    .filter((f) => f.target === 'secret')
    .map((f) => ({
      name: f.name,
      required: Boolean(f.required),
      provider: spec.slug
    }));

  const required_configs = spec.fields
    .filter((f) => f.target === 'config')
    .map((f) => ({
      name: f.name,
      required: Boolean(f.required),
      provider: spec.slug
    }));

  const ui_schema =
    spec.card_shape === 'oauth'
      ? buildOAuthUiSchema({
        slug: spec.slug,
        name: spec.name,
        description: spec.description,
        submitLabel: spec.submitLabel,
        fields: spec.fields
      })
      : buildFormUiSchema({
        slug: spec.slug,
        name: spec.name,
        description: spec.description,
        submitLabel: spec.submitLabel,
        fields: spec.fields
      });

  return {
    slug: spec.slug,
    name: spec.name,
    description: spec.description,
    category: spec.category,
    icon: spec.icon,
    brand: spec.brand,
    card_shape: spec.card_shape,
    required_secrets,
    required_configs,
    ui_schema
  };
}

export const allIntegrationProviders: IntegrationProviderDefinition[] = [
  // =========================================================================
  // AI
  // =========================================================================
  defineProvider({
    slug: 'openai',
    name: 'OpenAI',
    description: 'GPT models, embeddings, audio, and image generation via the OpenAI API.',
    category: 'ai',
    icon: 'openai',
    brand: { primaryColor: '#10A37F', docsUrl: 'https://platform.openai.com/docs' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'OPENAI_API_KEY',
        label: 'API key',
        target: 'secret',
        required: true,
        placeholder: 'sk-...'
      },
      {
        name: 'OPENAI_BASE_URL',
        label: 'Base URL',
        target: 'config',
        required: false,
        inputType: 'url',
        placeholder: 'https://api.openai.com/v1',
        description: 'Optional custom endpoint for proxies or OpenAI-compatible gateways.'
      },
      {
        name: 'OPENAI_ORG_ID',
        label: 'Organization ID',
        target: 'config',
        required: false,
        placeholder: 'org-...'
      }
    ]
  }),
  defineProvider({
    slug: 'anthropic',
    name: 'Anthropic',
    description: 'Claude language models for reasoning, coding, and tool use.',
    category: 'ai',
    icon: 'anthropic',
    brand: { primaryColor: '#D97757', docsUrl: 'https://docs.anthropic.com' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'ANTHROPIC_API_KEY',
        label: 'API key',
        target: 'secret',
        required: true,
        placeholder: 'sk-ant-...'
      }
    ]
  }),
  defineProvider({
    slug: 'google_gemini',
    name: 'Google Gemini',
    description: 'Gemini multimodal models and embeddings via the Google AI API.',
    category: 'ai',
    icon: 'google-gemini',
    brand: { primaryColor: '#4285F4', docsUrl: 'https://ai.google.dev/docs' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'GEMINI_API_KEY',
        label: 'API key',
        target: 'secret',
        required: true,
        placeholder: 'AIza...'
      }
    ]
  }),
  defineProvider({
    slug: 'openrouter',
    name: 'OpenRouter',
    description: 'Unified API gateway for routing requests across multiple LLM providers.',
    category: 'ai',
    icon: 'openrouter',
    brand: { primaryColor: '#6366F1', docsUrl: 'https://openrouter.ai/docs' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'OPENROUTER_API_KEY',
        label: 'API key',
        target: 'secret',
        required: true,
        placeholder: 'sk-or-...'
      }
    ]
  }),
  defineProvider({
    slug: 'groq',
    name: 'Groq',
    description: 'Low-latency inference for open-weight language and speech models.',
    category: 'ai',
    icon: 'groq',
    brand: { primaryColor: '#F55036', docsUrl: 'https://console.groq.com/docs' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'GROQ_API_KEY',
        label: 'API key',
        target: 'secret',
        required: true,
        placeholder: 'gsk_...'
      }
    ]
  }),
  defineProvider({
    slug: 'mistral',
    name: 'Mistral AI',
    description: 'Mistral language and embedding models via La Plateforme.',
    category: 'ai',
    icon: 'mistral-ai',
    brand: { primaryColor: '#FA520F', docsUrl: 'https://docs.mistral.ai' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'MISTRAL_API_KEY',
        label: 'API key',
        target: 'secret',
        required: true
      }
    ]
  }),
  defineProvider({
    slug: 'deepseek',
    name: 'DeepSeek',
    description: 'DeepSeek chat and reasoning models via an OpenAI-compatible API.',
    category: 'ai',
    icon: 'deepseek',
    brand: { primaryColor: '#4D6BFE', docsUrl: 'https://api-docs.deepseek.com' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'DEEPSEEK_API_KEY',
        label: 'API key',
        target: 'secret',
        required: true,
        placeholder: 'sk-...'
      }
    ]
  }),
  defineProvider({
    slug: 'perplexity',
    name: 'Perplexity',
    description: 'Search-grounded language models with live web citations.',
    category: 'ai',
    icon: 'perplexity',
    brand: { primaryColor: '#20808D', docsUrl: 'https://docs.perplexity.ai' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'PERPLEXITY_API_KEY',
        label: 'API key',
        target: 'secret',
        required: true,
        placeholder: 'pplx-...'
      }
    ]
  }),

  // =========================================================================
  // Email & Communications
  // =========================================================================
  defineProvider({
    slug: 'mailgun',
    name: 'Mailgun',
    description: 'Transactional email delivery, domain verification, and inbound routing.',
    category: 'email',
    icon: 'mailgun',
    brand: { primaryColor: '#F06B66', docsUrl: 'https://documentation.mailgun.com' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'MAILGUN_API_KEY',
        label: 'API key',
        target: 'secret',
        required: true,
        placeholder: 'key-...'
      },
      {
        name: 'MAILGUN_DOMAIN',
        label: 'Sending domain',
        target: 'config',
        required: true,
        placeholder: 'mg.example.com'
      },
      {
        name: 'MAILGUN_REGION',
        label: 'Region',
        target: 'config',
        required: false,
        widget: 'Select',
        options: [
          { label: 'US (api.mailgun.net)', value: 'us' },
          { label: 'EU (api.eu.mailgun.net)', value: 'eu' }
        ]
      }
    ]
  }),
  defineProvider({
    slug: 'resend',
    name: 'Resend',
    description: 'Developer-focused transactional email API with domain management.',
    category: 'email',
    icon: 'resend',
    brand: { primaryColor: '#000000', docsUrl: 'https://resend.com/docs' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'RESEND_API_KEY',
        label: 'API key',
        target: 'secret',
        required: true,
        placeholder: 're_...'
      },
      {
        name: 'RESEND_FROM_EMAIL',
        label: 'Default sender email',
        target: 'config',
        required: false,
        inputType: 'email',
        placeholder: 'noreply@example.com'
      }
    ]
  }),
  defineProvider({
    slug: 'postmark',
    name: 'Postmark',
    description: 'Fast transactional email delivery and bounce tracking.',
    category: 'email',
    icon: 'postmark',
    brand: { primaryColor: '#FFDE00', docsUrl: 'https://postmarkapp.com/developer' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'POSTMARK_SERVER_TOKEN',
        label: 'Server API token',
        target: 'secret',
        required: true
      },
      {
        name: 'POSTMARK_FROM_EMAIL',
        label: 'Default sender email',
        target: 'config',
        required: false,
        inputType: 'email',
        placeholder: 'noreply@example.com'
      }
    ]
  }),
  defineProvider({
    slug: 'sendgrid',
    name: 'SendGrid',
    description: 'Transactional and marketing email delivery via Twilio SendGrid.',
    category: 'email',
    icon: 'sendgrid',
    brand: { primaryColor: '#1A82E2', docsUrl: 'https://docs.sendgrid.com' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'SENDGRID_API_KEY',
        label: 'API key',
        target: 'secret',
        required: true,
        placeholder: 'SG...'
      },
      {
        name: 'SENDGRID_FROM_EMAIL',
        label: 'Default sender email',
        target: 'config',
        required: false,
        inputType: 'email',
        placeholder: 'noreply@example.com'
      }
    ]
  }),
  defineProvider({
    slug: 'ses',
    name: 'Amazon SES',
    description: 'High-volume transactional email delivery via AWS Simple Email Service.',
    category: 'email',
    icon: 'amazon-ses',
    brand: { primaryColor: '#DD344C', docsUrl: 'https://docs.aws.amazon.com/ses/' },
    card_shape: 'cloud_key_pair',
    fields: [
      {
        name: 'SES_ACCESS_KEY_ID',
        label: 'Access key ID',
        target: 'secret',
        required: true,
        placeholder: 'AKIA...'
      },
      {
        name: 'SES_SECRET_ACCESS_KEY',
        label: 'Secret access key',
        target: 'secret',
        required: true
      },
      {
        name: 'SES_REGION',
        label: 'AWS region',
        target: 'config',
        required: true,
        placeholder: 'us-east-1'
      },
      {
        name: 'SES_FROM_EMAIL',
        label: 'Default sender email',
        target: 'config',
        required: false,
        inputType: 'email',
        placeholder: 'noreply@example.com'
      }
    ]
  }),
  defineProvider({
    slug: 'smtp',
    name: 'SMTP',
    description: 'Generic SMTP mail relay using standard host, port, and credentials.',
    category: 'email',
    icon: 'cred-smtp',
    brand: { primaryColor: '#64748B' },
    card_shape: 'host_credentials',
    fields: [
      {
        name: 'SMTP_HOST',
        label: 'SMTP host',
        target: 'config',
        required: true,
        placeholder: 'smtp.example.com'
      },
      {
        name: 'SMTP_PORT',
        label: 'Port',
        target: 'config',
        required: true,
        widget: 'NumberInput',
        placeholder: '587',
        step: 1
      },
      {
        name: 'SMTP_USER',
        label: 'Username',
        target: 'config',
        required: false
      },
      {
        name: 'SMTP_PASSWORD',
        label: 'Password',
        target: 'secret',
        required: false
      },
      {
        name: 'SMTP_SECURE',
        label: 'Use TLS',
        target: 'config',
        required: false,
        widget: 'Switch',
        defaultValue: true
      }
    ]
  }),
  defineProvider({
    slug: 'twilio',
    name: 'Twilio',
    description: 'Programmable SMS, voice, and verification messaging.',
    category: 'communications',
    icon: 'twilio',
    brand: { primaryColor: '#F22F46', docsUrl: 'https://www.twilio.com/docs' },
    card_shape: 'cloud_key_pair',
    fields: [
      {
        name: 'TWILIO_ACCOUNT_SID',
        label: 'Account SID',
        target: 'config',
        required: true,
        placeholder: 'AC...'
      },
      {
        name: 'TWILIO_AUTH_TOKEN',
        label: 'Auth token',
        target: 'secret',
        required: true
      },
      {
        name: 'TWILIO_FROM_NUMBER',
        label: 'From phone number',
        target: 'config',
        required: false,
        placeholder: '+15551234567'
      }
    ]
  }),

  // =========================================================================
  // Payments
  // =========================================================================
  defineProvider({
    slug: 'stripe',
    name: 'Stripe',
    description: 'Payments, subscriptions, invoicing, and billing webhooks.',
    category: 'payments',
    icon: 'stripe',
    brand: { primaryColor: '#635BFF', docsUrl: 'https://docs.stripe.com' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'STRIPE_SECRET_KEY',
        label: 'Secret key',
        target: 'secret',
        required: true,
        placeholder: 'sk_live_...'
      },
      {
        name: 'STRIPE_WEBHOOK_SECRET',
        label: 'Webhook signing secret',
        target: 'secret',
        required: false,
        placeholder: 'whsec_...'
      },
      {
        name: 'STRIPE_PUBLISHABLE_KEY',
        label: 'Publishable key',
        target: 'config',
        required: false,
        placeholder: 'pk_live_...'
      }
    ]
  }),

  // =========================================================================
  // Storage & Cloud
  // =========================================================================
  defineProvider({
    slug: 'aws_s3',
    name: 'Amazon S3',
    description: 'S3-compatible object storage for uploads, backups, and static assets.',
    category: 'storage',
    icon: 'amazon-s3',
    brand: { primaryColor: '#569A31', docsUrl: 'https://docs.aws.amazon.com/s3/' },
    card_shape: 'cloud_key_pair',
    fields: [
      {
        name: 'S3_ACCESS_KEY_ID',
        label: 'Access key ID',
        target: 'secret',
        required: true,
        placeholder: 'AKIA...'
      },
      {
        name: 'S3_SECRET_ACCESS_KEY',
        label: 'Secret access key',
        target: 'secret',
        required: true
      },
      {
        name: 'S3_REGION',
        label: 'Region',
        target: 'config',
        required: true,
        placeholder: 'us-east-1'
      },
      {
        name: 'S3_BUCKET',
        label: 'Bucket name',
        target: 'config',
        required: true,
        placeholder: 'my-app-assets'
      },
      {
        name: 'S3_ENDPOINT',
        label: 'Custom endpoint URL',
        target: 'config',
        required: false,
        inputType: 'url',
        description: 'Optional endpoint for S3-compatible providers such as MinIO or Wasabi.'
      }
    ]
  }),
  defineProvider({
    slug: 'cloudflare_r2',
    name: 'Cloudflare R2',
    description: 'Zero-egress S3-compatible object storage on Cloudflare.',
    category: 'storage',
    icon: 'cloudflare-r2',
    brand: { primaryColor: '#F38020', docsUrl: 'https://developers.cloudflare.com/r2/' },
    card_shape: 'cloud_key_pair',
    fields: [
      {
        name: 'R2_ACCESS_KEY_ID',
        label: 'Access key ID',
        target: 'secret',
        required: true
      },
      {
        name: 'R2_SECRET_ACCESS_KEY',
        label: 'Secret access key',
        target: 'secret',
        required: true
      },
      {
        name: 'R2_ACCOUNT_ID',
        label: 'Cloudflare account ID',
        target: 'config',
        required: true
      },
      {
        name: 'R2_BUCKET',
        label: 'Bucket name',
        target: 'config',
        required: true
      }
    ]
  }),
  defineProvider({
    slug: 'cloudflare',
    name: 'Cloudflare',
    description: 'DNS management, edge routing, Workers, and Zero Trust APIs.',
    category: 'cloud',
    icon: 'cloudflare',
    brand: { primaryColor: '#F38020', docsUrl: 'https://developers.cloudflare.com/api/' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'CLOUDFLARE_API_TOKEN',
        label: 'API token',
        target: 'secret',
        required: true
      },
      {
        name: 'CLOUDFLARE_ACCOUNT_ID',
        label: 'Account ID',
        target: 'config',
        required: false
      }
    ]
  }),
  defineProvider({
    slug: 'aws',
    name: 'AWS',
    description: 'Amazon Web Services IAM access key pair for cloud APIs and infrastructure.',
    category: 'cloud',
    icon: 'aws',
    brand: { primaryColor: '#FF9900', docsUrl: 'https://docs.aws.amazon.com' },
    card_shape: 'cloud_key_pair',
    fields: [
      {
        name: 'AWS_ACCESS_KEY_ID',
        label: 'Access key ID',
        target: 'secret',
        required: true,
        placeholder: 'AKIA...'
      },
      {
        name: 'AWS_SECRET_ACCESS_KEY',
        label: 'Secret access key',
        target: 'secret',
        required: true
      },
      {
        name: 'AWS_REGION',
        label: 'Default region',
        target: 'config',
        required: true,
        placeholder: 'us-east-1'
      }
    ]
  }),
  defineProvider({
    slug: 'gcp',
    name: 'Google Cloud',
    description: 'Google Cloud Platform service account credentials for GCP APIs and storage.',
    category: 'cloud',
    icon: 'google-cloud',
    brand: { primaryColor: '#4285F4', docsUrl: 'https://cloud.google.com/docs' },
    card_shape: 'custom',
    fields: [
      {
        name: 'GCP_PROJECT_ID',
        label: 'Project ID',
        target: 'config',
        required: true,
        placeholder: 'my-gcp-project'
      },
      {
        name: 'GCP_SERVICE_ACCOUNT_JSON',
        label: 'Service account JSON',
        target: 'secret',
        required: true,
        widget: 'Textarea',
        description: 'Paste the downloaded service account key JSON.'
      }
    ]
  }),
  defineProvider({
    slug: 'digitalocean',
    name: 'DigitalOcean',
    description: 'DigitalOcean API token for Droplets, Spaces, and Kubernetes clusters.',
    category: 'cloud',
    icon: 'digitalocean',
    brand: { primaryColor: '#0080FF', docsUrl: 'https://docs.digitalocean.com/reference/api/' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'DIGITALOCEAN_TOKEN',
        label: 'Personal access token',
        target: 'secret',
        required: true,
        placeholder: 'dop_v1_...'
      }
    ]
  }),
  defineProvider({
    slug: 'vercel',
    name: 'Vercel',
    description: 'Deployments, domains, and project environment management on Vercel.',
    category: 'cloud',
    icon: 'vercel',
    brand: { primaryColor: '#000000', docsUrl: 'https://vercel.com/docs/rest-api' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'VERCEL_TOKEN',
        label: 'Access token',
        target: 'secret',
        required: true
      },
      {
        name: 'VERCEL_TEAM_ID',
        label: 'Team ID',
        target: 'config',
        required: false,
        placeholder: 'team_...'
      }
    ]
  }),

  // =========================================================================
  // Databases
  // =========================================================================
  defineProvider({
    slug: 'postgres',
    name: 'PostgreSQL',
    description: 'Connect to an external PostgreSQL database by host, port, and credentials.',
    category: 'database',
    icon: 'postgresql',
    brand: { primaryColor: '#336791', docsUrl: 'https://www.postgresql.org/docs/' },
    card_shape: 'host_credentials',
    fields: [
      {
        name: 'PGHOST',
        label: 'Host',
        target: 'config',
        required: true,
        placeholder: 'db.example.com'
      },
      {
        name: 'PGPORT',
        label: 'Port',
        target: 'config',
        required: true,
        widget: 'NumberInput',
        placeholder: '5432',
        step: 1
      },
      {
        name: 'PGDATABASE',
        label: 'Database',
        target: 'config',
        required: true,
        placeholder: 'postgres'
      },
      {
        name: 'PGUSER',
        label: 'Username',
        target: 'config',
        required: true,
        placeholder: 'postgres'
      },
      {
        name: 'PGPASSWORD',
        label: 'Password',
        target: 'secret',
        required: true
      },
      {
        name: 'PGSSLMODE',
        label: 'SSL mode',
        target: 'config',
        required: false,
        widget: 'Select',
        defaultValue: 'require',
        options: [
          { label: 'Require', value: 'require' },
          { label: 'Verify full', value: 'verify-full' },
          { label: 'Prefer', value: 'prefer' },
          { label: 'Disable', value: 'disable' }
        ]
      }
    ]
  }),
  defineProvider({
    slug: 'mysql',
    name: 'MySQL',
    description: 'Connect to an external MySQL or MariaDB instance.',
    category: 'database',
    icon: 'mysql',
    brand: { primaryColor: '#4479A1', docsUrl: 'https://dev.mysql.com/doc/' },
    card_shape: 'host_credentials',
    fields: [
      {
        name: 'MYSQL_HOST',
        label: 'Host',
        target: 'config',
        required: true,
        placeholder: 'db.example.com'
      },
      {
        name: 'MYSQL_PORT',
        label: 'Port',
        target: 'config',
        required: true,
        widget: 'NumberInput',
        placeholder: '3306',
        step: 1
      },
      {
        name: 'MYSQL_DATABASE',
        label: 'Database',
        target: 'config',
        required: true
      },
      {
        name: 'MYSQL_USER',
        label: 'Username',
        target: 'config',
        required: true
      },
      {
        name: 'MYSQL_PASSWORD',
        label: 'Password',
        target: 'secret',
        required: true
      }
    ]
  }),
  defineProvider({
    slug: 'mongodb',
    name: 'MongoDB',
    description: 'Connect to a MongoDB Atlas cluster or self-hosted MongoDB deployment.',
    category: 'database',
    icon: 'mongodb',
    brand: { primaryColor: '#47A248', docsUrl: 'https://www.mongodb.com/docs/' },
    card_shape: 'host_credentials',
    fields: [
      {
        name: 'MONGODB_URI',
        label: 'Connection URI',
        target: 'secret',
        required: true,
        placeholder: 'mongodb+srv://user:pass@cluster.example.com/db'
      }
    ]
  }),
  defineProvider({
    slug: 'redis',
    name: 'Redis',
    description: 'In-memory key-value store for caching, queues, and pub/sub.',
    category: 'database',
    icon: 'redis',
    brand: { primaryColor: '#DC382D', docsUrl: 'https://redis.io/docs/' },
    card_shape: 'host_credentials',
    fields: [
      {
        name: 'REDIS_HOST',
        label: 'Host',
        target: 'config',
        required: true,
        placeholder: 'redis.example.com'
      },
      {
        name: 'REDIS_PORT',
        label: 'Port',
        target: 'config',
        required: true,
        widget: 'NumberInput',
        placeholder: '6379',
        step: 1
      },
      {
        name: 'REDIS_PASSWORD',
        label: 'Password',
        target: 'secret',
        required: false
      },
      {
        name: 'REDIS_TLS',
        label: 'Use TLS',
        target: 'config',
        required: false,
        widget: 'Switch',
        defaultValue: true
      }
    ]
  }),
  defineProvider({
    slug: 'pinecone',
    name: 'Pinecone',
    description: 'Managed vector database for semantic search and retrieval.',
    category: 'database',
    icon: 'pinecone',
    brand: { primaryColor: '#000000', docsUrl: 'https://docs.pinecone.io' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'PINECONE_API_KEY',
        label: 'API key',
        target: 'secret',
        required: true,
        placeholder: 'pcsk_...'
      },
      {
        name: 'PINECONE_INDEX',
        label: 'Default index',
        target: 'config',
        required: false
      }
    ]
  }),
  defineProvider({
    slug: 'qdrant',
    name: 'Qdrant',
    description: 'Vector similarity search engine for embeddings and hybrid search.',
    category: 'database',
    icon: 'qdrant',
    brand: { primaryColor: '#DC244C', docsUrl: 'https://qdrant.tech/documentation/' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'QDRANT_URL',
        label: 'Cluster URL',
        target: 'config',
        required: true,
        inputType: 'url',
        placeholder: 'https://example.cloud.qdrant.io:6333'
      },
      {
        name: 'QDRANT_API_KEY',
        label: 'API key',
        target: 'secret',
        required: true
      }
    ]
  }),

  // =========================================================================
  // OAuth & Productivity / Developer
  // =========================================================================
  defineProvider({
    slug: 'github',
    name: 'GitHub',
    description: 'Repositories, pull requests, issues, and Actions workflows via GitHub OAuth.',
    category: 'developer',
    icon: 'github',
    brand: { primaryColor: '#24292F', docsUrl: 'https://docs.github.com/en/apps/oauth-apps' },
    card_shape: 'oauth',
    fields: [
      {
        name: 'GITHUB_CLIENT_ID',
        label: 'Client ID',
        target: 'config',
        required: true
      },
      {
        name: 'GITHUB_CLIENT_SECRET',
        label: 'Client secret',
        target: 'secret',
        required: true
      },
      {
        name: 'GITHUB_SCOPES',
        label: 'OAuth scopes',
        target: 'config',
        required: false,
        placeholder: 'repo read:user'
      }
    ]
  }),
  defineProvider({
    slug: 'slack',
    name: 'Slack',
    description: 'Channel notifications, interactive messages, and slash commands.',
    category: 'communications',
    icon: 'slack',
    brand: { primaryColor: '#4A154B', docsUrl: 'https://api.slack.com/docs' },
    card_shape: 'oauth',
    fields: [
      {
        name: 'SLACK_CLIENT_ID',
        label: 'Client ID',
        target: 'config',
        required: true
      },
      {
        name: 'SLACK_CLIENT_SECRET',
        label: 'Client secret',
        target: 'secret',
        required: true
      },
      {
        name: 'SLACK_SIGNING_SECRET',
        label: 'Signing secret',
        target: 'secret',
        required: false
      }
    ]
  }),
  defineProvider({
    slug: 'google',
    name: 'Google Workspace',
    description: 'Google Drive, Sheets, Calendar, and Gmail access via Google OAuth.',
    category: 'productivity',
    icon: 'google',
    brand: { primaryColor: '#4285F4', docsUrl: 'https://developers.google.com/identity/protocols/oauth2' },
    card_shape: 'oauth',
    fields: [
      {
        name: 'GOOGLE_CLIENT_ID',
        label: 'Client ID',
        target: 'config',
        required: true,
        placeholder: '....apps.googleusercontent.com'
      },
      {
        name: 'GOOGLE_CLIENT_SECRET',
        label: 'Client secret',
        target: 'secret',
        required: true
      }
    ]
  }),
  defineProvider({
    slug: 'notion',
    name: 'Notion',
    description: 'Read and sync Notion pages, databases, and workspace blocks.',
    category: 'productivity',
    icon: 'notion',
    brand: { primaryColor: '#000000', docsUrl: 'https://developers.notion.com' },
    card_shape: 'oauth',
    fields: [
      {
        name: 'NOTION_CLIENT_ID',
        label: 'OAuth client ID',
        target: 'config',
        required: true
      },
      {
        name: 'NOTION_CLIENT_SECRET',
        label: 'OAuth client secret',
        target: 'secret',
        required: true
      }
    ]
  }),
  defineProvider({
    slug: 'linear',
    name: 'Linear',
    description: 'Issue tracking, projects, and team workflows via Linear OAuth.',
    category: 'developer',
    icon: 'linear',
    brand: { primaryColor: '#5E6AD2', docsUrl: 'https://developers.linear.app' },
    card_shape: 'oauth',
    fields: [
      {
        name: 'LINEAR_CLIENT_ID',
        label: 'Client ID',
        target: 'config',
        required: true
      },
      {
        name: 'LINEAR_CLIENT_SECRET',
        label: 'Client secret',
        target: 'secret',
        required: true
      }
    ]
  }),
  defineProvider({
    slug: 'hubspot',
    name: 'HubSpot',
    description: 'CRM contacts, companies, deals, and marketing automation.',
    category: 'crm',
    icon: 'hubspot',
    brand: { primaryColor: '#FF7A59', docsUrl: 'https://developers.hubspot.com/docs/api/overview' },
    card_shape: 'oauth',
    fields: [
      {
        name: 'HUBSPOT_CLIENT_ID',
        label: 'Client ID',
        target: 'config',
        required: true
      },
      {
        name: 'HUBSPOT_CLIENT_SECRET',
        label: 'Client secret',
        target: 'secret',
        required: true
      }
    ]
  }),
  defineProvider({
    slug: 'salesforce',
    name: 'Salesforce',
    description: 'Salesforce CRM records, SOQL queries, and workflow sync.',
    category: 'crm',
    icon: 'salesforce',
    brand: { primaryColor: '#00A1E0', docsUrl: 'https://developer.salesforce.com/docs' },
    card_shape: 'oauth',
    fields: [
      {
        name: 'SALESFORCE_CLIENT_ID',
        label: 'Consumer key',
        target: 'config',
        required: true
      },
      {
        name: 'SALESFORCE_CLIENT_SECRET',
        label: 'Consumer secret',
        target: 'secret',
        required: true
      },
      {
        name: 'SALESFORCE_INSTANCE_URL',
        label: 'Instance URL',
        target: 'config',
        required: false,
        inputType: 'url',
        placeholder: 'https://your-org.my.salesforce.com'
      }
    ]
  }),
  defineProvider({
    slug: 'discord',
    name: 'Discord',
    description: 'Discord OAuth, guild notifications, and bot integrations.',
    category: 'communications',
    icon: 'discord',
    brand: { primaryColor: '#5865F2', docsUrl: 'https://discord.com/developers/docs' },
    card_shape: 'oauth',
    fields: [
      {
        name: 'DISCORD_CLIENT_ID',
        label: 'Application ID',
        target: 'config',
        required: true
      },
      {
        name: 'DISCORD_CLIENT_SECRET',
        label: 'Client secret',
        target: 'secret',
        required: true
      },
      {
        name: 'DISCORD_BOT_TOKEN',
        label: 'Bot token',
        target: 'secret',
        required: false
      }
    ]
  }),

  // =========================================================================
  // Analytics, Observability & Search
  // =========================================================================
  defineProvider({
    slug: 'posthog',
    name: 'PostHog',
    description: 'Product analytics, feature flags, and event capture.',
    category: 'analytics',
    icon: 'posthog',
    brand: { primaryColor: '#F54E00', docsUrl: 'https://posthog.com/docs' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'POSTHOG_API_KEY',
        label: 'Project API key',
        target: 'secret',
        required: true,
        placeholder: 'phc_...'
      },
      {
        name: 'POSTHOG_HOST',
        label: 'Host URL',
        target: 'config',
        required: false,
        inputType: 'url',
        placeholder: 'https://us.i.posthog.com'
      }
    ]
  }),
  defineProvider({
    slug: 'sentry',
    name: 'Sentry',
    description: 'Error tracking, release health, and performance monitoring.',
    category: 'analytics',
    icon: 'sentry',
    brand: { primaryColor: '#362D59', docsUrl: 'https://docs.sentry.io' },
    card_shape: 'api_key',
    fields: [
      {
        name: 'SENTRY_DSN',
        label: 'DSN',
        target: 'config',
        required: true,
        inputType: 'url',
        placeholder: 'https://...@o0.ingest.sentry.io/0'
      },
      {
        name: 'SENTRY_AUTH_TOKEN',
        label: 'Auth token',
        target: 'secret',
        required: false,
        placeholder: 'sntrys_...'
      }
    ]
  }),
  defineProvider({
    slug: 'algolia',
    name: 'Algolia',
    description: 'Hosted instant search and indexing API.',
    category: 'search',
    icon: 'algolia',
    brand: { primaryColor: '#003DFF', docsUrl: 'https://www.algolia.com/doc/' },
    card_shape: 'cloud_key_pair',
    fields: [
      {
        name: 'ALGOLIA_APP_ID',
        label: 'Application ID',
        target: 'config',
        required: true
      },
      {
        name: 'ALGOLIA_API_KEY',
        label: 'Admin API key',
        target: 'secret',
        required: true
      }
    ]
  }),

  // =========================================================================
  // Webhooks & Custom
  // =========================================================================
  defineProvider({
    slug: 'webhook',
    name: 'Webhook',
    description: 'Deliver signed JSON payloads to any HTTP endpoint.',
    category: 'custom',
    icon: 'cred-webhook',
    brand: { primaryColor: '#0F172A' },
    card_shape: 'webhook',
    submitLabel: 'Save webhook',
    fields: [
      {
        name: 'WEBHOOK_URL',
        label: 'Endpoint URL',
        target: 'config',
        required: true,
        inputType: 'url',
        placeholder: 'https://example.com/webhooks/constructive'
      },
      {
        name: 'WEBHOOK_SECRET',
        label: 'Signing secret',
        target: 'secret',
        required: false,
        description: 'Optional HMAC secret used to sign outbound requests.'
      },
      {
        name: 'WEBHOOK_HEADERS',
        label: 'Custom headers (JSON)',
        target: 'config',
        required: false,
        widget: 'JsonEditor',
        description: 'Optional JSON object of additional HTTP headers.'
      }
    ]
  }),
  defineProvider({
    slug: 'custom_api',
    name: 'Custom API',
    description: 'Connect any external HTTP API with a base URL, API key, and custom headers.',
    category: 'custom',
    icon: 'cred-service-account',
    brand: { primaryColor: '#334155' },
    card_shape: 'custom',
    fields: [
      {
        name: 'API_BASE_URL',
        label: 'Base URL',
        target: 'config',
        required: true,
        inputType: 'url',
        placeholder: 'https://api.example.com/v1'
      },
      {
        name: 'API_KEY',
        label: 'API key or bearer token',
        target: 'secret',
        required: false
      },
      {
        name: 'CUSTOM_HEADERS',
        label: 'Custom headers (JSON)',
        target: 'config',
        required: false,
        widget: 'JsonEditor',
        description: 'Optional JSON object of headers sent with each request.'
      }
    ]
  })
];
