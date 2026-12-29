import type { CuratedBlueprint } from "./curated";

export const agent: CuratedBlueprint = {
  "$schema": "https://constructive.io/schemas/blueprint.json",
  "name": "agent",
  "display_name": "Agent",
  "description": "Minimal v1 primitives for AI/LLM agents: agent_thread (Conversation), agent_message (Message with TextPart + ToolPart in jsonb parts), and agent_task (Task). Tool state and approvals live inside ToolPart on the message; embeddings, runs/steps, annotations, tool-call rows and tool-approval rows are intentionally deferred. Entity-scoped via DataOwnershipInEntity on agent_thread; descendants inherit entity_id via DataInheritFromParent.",
  "tables": [
    {
      "table_name": "agent_thread",
      "smart_tags": {
        "agentThread": true
      },
      "description": "Top-level AI/LLM conversation. Owns the chat-mode + model + system-prompt snapshot for the lifetime of the conversation, and is the entity-scoping anchor \u2014 descendants (agent_message, agent_task) inherit entity_id from this row via DataInheritFromParent. RLS is owner-only (AuthzDirectOwner); entity_id is a grouping dimension, not a security dimension.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity"
        },
        {
          "$type": "DataStatusField",
          "data": {
            "field_name": "status",
            "default_value": {
              "value": "active"
            }
          }
        }
      ],
      "fields": [
        {
          "name": "title",
          "type": {
            "name": "text"
          },
          "description": "Human-readable conversation title. Typically auto-generated from the first user message and editable by the user. NULL until a title has been computed."
        },
        {
          "name": "mode",
          "type": {
            "name": "text"
          },
          "is_required": true,
          "default": {
            "value": "ask"
          },
          "description": "Conversation mode: 'ask' for plain Q&A (no tool execution) or 'agent' for tool-enabled execution. Stored as free-text (no CHECK) so new modes can be added without migration."
        },
        {
          "name": "model",
          "type": {
            "name": "text"
          },
          "description": "Snapshot of the LLM model id this thread is bound to (e.g. 'gpt-5', 'claude-sonnet-4'). Captured on creation so a resumed conversation stays on the same model even if app defaults change. NULL means use the app default at request time."
        },
        {
          "name": "system_prompt",
          "type": {
            "name": "text"
          },
          "description": "Snapshot of the system prompt active for this thread. Stored on the thread (rather than referenced from a registry) so the conversation remains reproducible even if a future system_prompt registry changes its canonical text. NULL means use the app default at request time."
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "policies": [
        {
          "$type": "AuthzDirectOwner",
          "data": {
            "entity_field": "owner_id"
          },
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "agent_message",
      "smart_tags": {
        "agentMessage": true
      },
      "description": "A single message in an agent_thread. The full client-rendered content (TextPart and ToolPart, including the ToolPart state machine and inline approval object) lives in the `parts` jsonb column \u2014 there is no separate agent_tool_call or agent_tool_approval table in v1. Cascade-deleted with the parent thread; RLS is owner-only.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataDirectOwner",
          "data": {
            "owner_field_name": "owner_id"
          }
        },
        {
          "$type": "DataInheritFromParent",
          "data": {
            "parent_fk_field": "thread_id",
            "parent_table": "agent_thread",
            "fields": [
              "entity_id"
            ]
          }
        },
        {
          "$type": "DataJsonb",
          "data": {
            "field_name": "parts"
          }
        }
      ],
      "fields": [
        {
          "name": "thread_id",
          "type": {
            "name": "uuid"
          },
          "is_required": true,
          "description": "Foreign key to agent_thread. Required; the FK constraint and cascade-delete behaviour are declared in the blueprint's relations[]. Declared explicitly in fields[] (rather than left for RelationBelongsTo to create) so that the DataInheritFromParent generator can validate this field exists when it provisions the entity_id-inheritance trigger."
        },
        {
          "name": "entity_id",
          "type": {
            "name": "uuid"
          },
          "is_required": true,
          "description": "Entity (org/group/personal-org id) this message is filed under. Populated automatically by the DataInheritFromParent BEFORE INSERT trigger, which copies it from agent_thread.entity_id via thread_id; the application never sets this column directly. Used for org-scoped grouping queries (e.g. 'all my messages in org X'), NOT for RLS \u2014 RLS is owner-only."
        },
        {
          "name": "author_role",
          "type": {
            "name": "text"
          },
          "is_required": true,
          "description": "Who authored this message: 'user' or 'assistant'. Stored as free-text (no CHECK) so additional roles can be introduced without migration. Tool inputs/outputs do NOT get their own role \u2014 they appear as ToolPart entries inside the assistant message's `parts` array."
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "policies": [
        {
          "$type": "AuthzDirectOwner",
          "data": {
            "entity_field": "owner_id"
          },
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "permissive": true
        }
      ],
      "indexes": [
        {
          "column": "entity_id",
          "access_method": "btree"
        }
      ]
    },
    {
      "table_name": "agent_task",
      "smart_tags": {
        "agentTask": true
      },
      "description": "An agent- or user-authored todo item attached to an agent_thread. Captures the planning surface for agent-mode conversations: each row is a single discrete unit of work with a status lifecycle (pending \u2192 in-progress \u2192 done|failed). Cascade-deleted with the parent thread; RLS is owner-only.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataDirectOwner",
          "data": {
            "owner_field_name": "owner_id"
          }
        },
        {
          "$type": "DataInheritFromParent",
          "data": {
            "parent_fk_field": "thread_id",
            "parent_table": "agent_thread",
            "fields": [
              "entity_id"
            ]
          }
        },
        {
          "$type": "DataStatusField",
          "data": {
            "field_name": "status",
            "default_value": {
              "value": "pending"
            }
          }
        }
      ],
      "fields": [
        {
          "name": "thread_id",
          "type": {
            "name": "uuid"
          },
          "is_required": true,
          "description": "Foreign key to agent_thread. Required; the FK constraint and cascade-delete behaviour are declared in the blueprint's relations[]. Declared explicitly in fields[] (rather than left for RelationBelongsTo to create) so that the DataInheritFromParent generator can validate this field exists when it provisions the entity_id-inheritance trigger."
        },
        {
          "name": "entity_id",
          "type": {
            "name": "uuid"
          },
          "is_required": true,
          "description": "Entity (org/group/personal-org id) this task is filed under. Populated automatically by the DataInheritFromParent BEFORE INSERT trigger from agent_thread.entity_id via thread_id; the application never sets this column directly."
        },
        {
          "name": "description",
          "type": {
            "name": "text"
          },
          "is_required": true,
          "description": "Natural-language description of the work to do. Required."
        },
        {
          "name": "source",
          "type": {
            "name": "text"
          },
          "is_required": true,
          "default": {
            "value": "agent"
          },
          "description": "Who created the task: 'agent' (added by the LLM during planning) or 'user' (added manually by the human). Stored as free-text (no CHECK) so additional sources can be introduced later."
        },
        {
          "name": "error",
          "type": {
            "name": "text"
          },
          "description": "Error message captured when the task transitioned to 'failed'. NULL while the task is still pending/in-progress, or when it completed successfully."
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "policies": [
        {
          "$type": "AuthzDirectOwner",
          "data": {
            "entity_field": "owner_id"
          },
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "permissive": true
        }
      ],
      "indexes": [
        {
          "column": "entity_id",
          "access_method": "btree"
        }
      ]
    }
  ],
  "relations": [
    {
      "$type": "RelationBelongsTo",
      "source_table": "agent_message",
      "target_table": "agent_thread",
      "field_name": "thread_id",
      "is_required": true,
      "delete_action": "c"
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "agent_task",
      "target_table": "agent_thread",
      "field_name": "thread_id",
      "is_required": true,
      "delete_action": "c"
    }
  ],
  "unique_constraints": []
};
export const agentic_crm: CuratedBlueprint = {
  "$schema": "https://constructive.io/schemas/blueprint.json",
  "name": "agentic_crm",
  "display_name": "Agentic CRM",
  "description": "Org-scoped CRM ported from agentic-db: contacts, companies, deals, interactions, notes, tags and their link tables. Every row carries owner_id + entity_id (DataOwnershipInEntity) and is readable/writable by any member of the owning org (AuthzEntityMembership on entity_id). Full-text + trigram search on people, companies, deals, interactions and notes.",
  "categories": [
    "crm",
    "sales"
  ],
  "tags": [
    "crm",
    "contacts",
    "deals",
    "pipeline",
    "agentic-db",
    "fundraising",
    "projects"
  ],
  "complexity": "moderate",
  "storage": [
    {
      "scope": "org",
      "buckets": [
        {
          "name": "images",
          "is_public": false,
          "tags": [
            "images"
          ],
          "description": "Private images referenced from record columns (contacts.avatar, companies.logo)",
          "allowed_mime_types": [
            "image/png",
            "image/jpeg",
            "image/gif",
            "image/webp",
            "image/svg+xml"
          ]
        },
        {
          "name": "attachments",
          "is_public": false,
          "tags": [
            "attachments",
            "documents",
            "default"
          ],
          "description": "Private files linked to CRM records through the attachments table; tagged documents so the extraction worker can read them"
        }
      ]
    }
  ],
  "tables": [
    {
      "table_name": "contacts",
      "scope": "org",
      "description": "A person. Denormalized primary email/phone live here for fast display and search; the full lists are contact_emails / contact_phones. avatar is an image reference into the org images bucket.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "DataFileRef",
          "data": {
            "field": "avatar",
            "storage": {
              "scope": "org"
            },
            "bucket": "images"
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "first_name",
                  "weight": "A"
                },
                {
                  "field": "last_name",
                  "weight": "A"
                },
                {
                  "field": "headline",
                  "weight": "B"
                },
                {
                  "field": "bio",
                  "weight": "C"
                }
              ]
            },
            "trgm_fields": [
              "first_name",
              "last_name"
            ],
            "source_fields": [
              "first_name",
              "last_name",
              "headline",
              "bio",
              "location",
              "how_we_met"
            ],
            "embedding": {
              "field_name": "embedding",
              "chunks": {
                "chunk_size": 1000,
                "chunk_overlap": 200,
                "chunk_strategy": "paragraph"
              }
            }
          }
        }
      ],
      "fields": [
        {
          "name": "first_name",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "last_name",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "email",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "phone",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "headline",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "bio",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "location",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "birthday",
          "type": {
            "name": "date"
          }
        },
        {
          "name": "how_we_met",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "relationship_types",
          "type": {
            "name": "text"
          },
          "array_dimensions": 1
        },
        {
          "name": "avatar",
          "type": {
            "name": "image"
          },
          "description": "Profile photo: a projection of an org_files row in the private images bucket (id, key, mime, bucket_id, size, filename)."
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "companies",
      "scope": "org",
      "description": "An organization a contact belongs to or a deal is with (fund, firm, portfolio company). logo is an image reference into the org images bucket.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "DataFileRef",
          "data": {
            "field": "logo",
            "storage": {
              "scope": "org"
            },
            "bucket": "images"
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "name",
                  "weight": "A"
                },
                {
                  "field": "description",
                  "weight": "B"
                },
                {
                  "field": "industry",
                  "weight": "C"
                }
              ]
            },
            "trgm_fields": [
              "name"
            ],
            "source_fields": [
              "name",
              "industry",
              "description"
            ],
            "embedding": {
              "field_name": "embedding",
              "chunks": {
                "chunk_size": 1000,
                "chunk_overlap": 200,
                "chunk_strategy": "paragraph"
              }
            }
          }
        }
      ],
      "fields": [
        {
          "name": "name",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "domain",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "industry",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "description",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "logo",
          "type": {
            "name": "image"
          },
          "description": "Company logo: a projection of an org_files row in the private images bucket."
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "deals",
      "scope": "org",
      "description": "A pipeline item (e.g. an investor conversation). stage is free text so pipelines can be renamed without migration.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "DataStatusField",
          "data": {
            "field_name": "stage",
            "default_value": {
              "value": "lead"
            },
            "allowed_values": [
              "lead",
              "contacted",
              "meeting",
              "diligence",
              "term_sheet",
              "committed",
              "closed",
              "passed"
            ]
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "name",
                  "weight": "A"
                },
                {
                  "field": "notes_text",
                  "weight": "B"
                }
              ]
            },
            "trgm_fields": [
              "name"
            ],
            "source_fields": [
              "name",
              "notes_text"
            ],
            "embedding": {
              "field_name": "embedding",
              "chunks": {
                "chunk_size": 1000,
                "chunk_overlap": 200,
                "chunk_strategy": "paragraph"
              }
            }
          }
        }
      ],
      "fields": [
        {
          "name": "name",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "value",
          "type": {
            "name": "numeric"
          }
        },
        {
          "name": "currency",
          "type": {
            "name": "text"
          },
          "is_required": true,
          "default": {
            "value": "USD"
          }
        },
        {
          "name": "expected_close_date",
          "type": {
            "name": "date"
          }
        },
        {
          "name": "notes_text",
          "type": {
            "name": "text"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "interactions",
      "scope": "org",
      "description": "A logged touchpoint with a contact: call, email, meeting, intro. Optionally pinned to a deal.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "summary",
                  "weight": "A"
                },
                {
                  "field": "type",
                  "weight": "C"
                }
              ]
            },
            "trgm_fields": [],
            "source_fields": [
              "type",
              "summary"
            ],
            "embedding": {
              "field_name": "embedding",
              "chunks": {
                "chunk_size": 1000,
                "chunk_overlap": 200,
                "chunk_strategy": "paragraph"
              }
            }
          }
        }
      ],
      "fields": [
        {
          "name": "type",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "occurred_at",
          "type": {
            "name": "timestamptz"
          },
          "is_required": true
        },
        {
          "name": "summary",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "sentiment",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "direction",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "channel",
          "type": {
            "name": "text"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "notes",
      "scope": "org",
      "description": "Free-form note attached to at most one of contact / company / deal.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "abstract",
                  "weight": "A"
                },
                {
                  "field": "content",
                  "weight": "B"
                }
              ]
            },
            "trgm_fields": [],
            "source_fields": [
              "abstract",
              "content"
            ],
            "embedding": {
              "field_name": "embedding",
              "chunks": {
                "chunk_size": 1000,
                "chunk_overlap": 200,
                "chunk_strategy": "paragraph"
              }
            }
          }
        }
      ],
      "fields": [
        {
          "name": "content",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "abstract",
          "type": {
            "name": "text"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "attachments",
      "scope": "org",
      "description": "Generic file attachment on any CRM record: record_type names the table (contacts, companies, deals, interactions, notes, ...) and record_id the row. file is an attachment reference into the private org attachments bucket; text-like files are extracted and embedded so the org agent can retrieve them.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "DataFileRef",
          "data": {
            "field": "file",
            "storage": {
              "scope": "org"
            },
            "bucket": "attachments"
          }
        },
        {
          "$type": "ProcessExtraction",
          "data": {
            "file_field": "file",
            "events": [
              "INSERT",
              "UPDATE"
            ],
            "mime_patterns": [
              "application/pdf",
              "text/%",
              "application/json",
              "application/msword",
              "application/vnd.openxmlformats-officedocument.%",
              "application/vnd.ms-excel",
              "application/vnd.ms-powerpoint",
              "image/png",
              "image/jpeg",
              "image/tiff"
            ],
            "routes": [
              {
                "mime_patterns": [
                  "application/vnd.openxmlformats-officedocument.%",
                  "application/msword",
                  "application/vnd.ms-excel",
                  "application/vnd.ms-powerpoint",
                  "text/html%",
                  "application/xhtml+xml%",
                  "message/rfc822%"
                ],
                "task_identifier": "office:extract_file_text"
              },
              {
                "mime_patterns": [
                  "audio/%",
                  "video/%"
                ],
                "task_identifier": "media:extract_file_text"
              }
            ]
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "title",
                  "weight": "A"
                },
                {
                  "field": "description",
                  "weight": "B"
                },
                {
                  "field": "extracted_text",
                  "weight": "C"
                }
              ]
            },
            "trgm_fields": [
              "title"
            ],
            "source_fields": [
              "title",
              "description",
              "extracted_text"
            ],
            "embedding": {
              "field_name": "embedding",
              "chunks": {
                "chunk_size": 1000,
                "chunk_overlap": 200,
                "chunk_strategy": "paragraph"
              }
            }
          }
        }
      ],
      "fields": [
        {
          "name": "record_type",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "record_id",
          "type": {
            "name": "uuid"
          },
          "is_required": true
        },
        {
          "name": "title",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "description",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "file",
          "type": {
            "name": "upload"
          },
          "is_required": true,
          "description": "Projection of an org_files row in the private attachments bucket."
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": [
        {
          "columns": [
            "record_type",
            "record_id"
          ],
          "access_method": "btree"
        }
      ]
    },
    {
      "table_name": "tags",
      "scope": "org",
      "description": "Org-wide tag vocabulary.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "name",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "color",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "category",
          "type": {
            "name": "text"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "contact_emails",
      "scope": "org",
      "description": "All email addresses for a contact.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "email",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "email_type",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "is_primary",
          "type": {
            "name": "boolean"
          },
          "is_required": true,
          "default": {
            "value": false
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "contact_phones",
      "scope": "org",
      "description": "All phone numbers for a contact.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "phone",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "phone_type",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "is_primary",
          "type": {
            "name": "boolean"
          },
          "is_required": true,
          "default": {
            "value": false
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "contact_companies",
      "scope": "org",
      "description": "Contact <-> company with role (e.g. Partner, CFO).",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "role",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "is_current",
          "type": {
            "name": "boolean"
          },
          "is_required": true,
          "default": {
            "value": true
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "deal_contacts",
      "scope": "org",
      "description": "Deal <-> contact with role (lead, champion, blocker).",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "role",
          "type": {
            "name": "text"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "tag_links",
      "scope": "org",
      "description": "Polymorphic tag attachment: exactly one of contact_id / company_id / deal_id is set.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "projects",
      "scope": "org",
      "description": "A body of work tracked as a board, e.g. a fundraise round. Each project has its own ordered stages (project_stages); contacts move through them as project_contacts.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "DataStatusField",
          "data": {
            "field_name": "status",
            "default_value": {
              "value": "active"
            },
            "allowed_values": [
              "active",
              "paused",
              "completed",
              "archived"
            ]
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "name",
                  "weight": "A"
                },
                {
                  "field": "description",
                  "weight": "B"
                }
              ]
            },
            "trgm_fields": [
              "name"
            ]
          }
        }
      ],
      "fields": [
        {
          "name": "name",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "description",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "kind",
          "type": {
            "name": "text"
          },
          "description": "Free-text project type, e.g. fundraise, hiring, partnerships."
        },
        {
          "name": "target_amount",
          "type": {
            "name": "numeric"
          },
          "description": "Optional goal, e.g. the round size."
        },
        {
          "name": "currency",
          "type": {
            "name": "text"
          },
          "is_required": true,
          "default": {
            "value": "USD"
          }
        },
        {
          "name": "starts_on",
          "type": {
            "name": "date"
          }
        },
        {
          "name": "ends_on",
          "type": {
            "name": "date"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "project_stages",
      "scope": "org",
      "description": "An ordered column on a project's board (introduced, pitched, diligence, committed, passed, ...). Stages belong to one project so every board defines its own pipeline.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "name",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "position",
          "type": {
            "name": "integer"
          },
          "is_required": true,
          "default": {
            "value": 0
          },
          "description": "Column order on the board, ascending."
        },
        {
          "name": "color",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "is_closed",
          "type": {
            "name": "boolean"
          },
          "is_required": true,
          "default": {
            "value": false
          },
          "description": "Marks an end stage (won or lost) so open work can be filtered out."
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "project_contacts",
      "scope": "org",
      "description": "A contact's card on a project board: which stage it is in, its order within the stage, and an optional company and amount. One contact can be on many projects at different stages.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "position",
          "type": {
            "name": "numeric"
          },
          "is_required": true,
          "default": {
            "value": 0
          },
          "description": "Card order within its stage, ascending; fractional so a card can be dropped between two others."
        },
        {
          "name": "role",
          "type": {
            "name": "text"
          },
          "description": "The contact's part in the project, e.g. lead investor."
        },
        {
          "name": "amount",
          "type": {
            "name": "numeric"
          },
          "description": "e.g. the amount an investor is considering or committed."
        },
        {
          "name": "notes_text",
          "type": {
            "name": "text"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    }
  ],
  "relations": [
    {
      "$type": "RelationBelongsTo",
      "source_table": "deals",
      "target_table": "companies",
      "field_name": "company_id",
      "is_required": false,
      "delete_action": "n",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "interactions",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "interactions",
      "target_table": "deals",
      "field_name": "deal_id",
      "is_required": false,
      "delete_action": "n",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "notes",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": false,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "notes",
      "target_table": "companies",
      "field_name": "company_id",
      "is_required": false,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "notes",
      "target_table": "deals",
      "field_name": "deal_id",
      "is_required": false,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "contact_emails",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "contact_phones",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "contact_companies",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "contact_companies",
      "target_table": "companies",
      "field_name": "company_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "deal_contacts",
      "target_table": "deals",
      "field_name": "deal_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "deal_contacts",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "tag_links",
      "target_table": "tags",
      "field_name": "tag_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "tag_links",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": false,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "tag_links",
      "target_table": "companies",
      "field_name": "company_id",
      "is_required": false,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "tag_links",
      "target_table": "deals",
      "field_name": "deal_id",
      "is_required": false,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "project_stages",
      "target_table": "projects",
      "field_name": "project_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "project_contacts",
      "target_table": "projects",
      "field_name": "project_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "project_contacts",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "project_contacts",
      "target_table": "companies",
      "field_name": "company_id",
      "is_required": false,
      "delete_action": "n",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "project_contacts",
      "target_table": "project_stages",
      "field_name": "stage_id",
      "is_required": false,
      "delete_action": "n",
      "scope_fields": [
        "project_id"
      ]
    }
  ],
  "unique_constraints": [
    {
      "table_name": "contact_companies",
      "columns": [
        "contact_id",
        "company_id"
      ]
    },
    {
      "table_name": "deal_contacts",
      "columns": [
        "deal_id",
        "contact_id"
      ]
    },
    {
      "table_name": "tags",
      "columns": [
        "entity_id",
        "name"
      ]
    },
    {
      "table_name": "project_stages",
      "columns": [
        "project_id",
        "name"
      ]
    },
    {
      "table_name": "project_contacts",
      "columns": [
        "project_id",
        "contact_id"
      ]
    }
  ],
  "agents": [
    {
      "scope": "org",
      "has_agents": true,
      "has_participants": true,
      "has_resources": true,
      "has_runs": true
    }
  ]
};
export const data_room: CuratedBlueprint = {
  "$schema": "https://constructive.io/schemas/blueprint.json",
  "name": "data_room",
  "display_name": "Data Room",
  "description": "Granular-access data rooms under an org: per-room membership, capability-gated reads, folder/file path shares to outside collaborators, invites, quotas, versioning and audit log.",
  "categories": [
    "storage",
    "collaboration"
  ],
  "tags": [
    "data-room",
    "diligence",
    "files",
    "path-shares",
    "fundraising"
  ],
  "complexity": "moderate",
  "tables": [
    {
      "module": {
        "type": "storage",
        "scope": "data_room",
        "table": "files"
      },
      "nodes": [
        {
          "$type": "ProcessArtifact",
          "data": {
            "kind": "card",
            "task_identifier": "file:auto"
          }
        },
        {
          "$type": "ProcessArtifact",
          "data": {
            "kind": "table_schema",
            "task_identifier": "file:profile_table",
            "families": [
              "tabular"
            ]
          }
        },
        {
          "$type": "ProcessExtraction",
          "data": {
            "mime_patterns": [
              "application/pdf",
              "text/%",
              "application/json",
              "application/msword",
              "application/vnd.openxmlformats-officedocument.%",
              "application/vnd.ms-excel",
              "application/vnd.ms-powerpoint",
              "image/png",
              "image/jpeg",
              "image/tiff"
            ],
            "routes": [
              {
                "mime_patterns": [
                  "application/vnd.openxmlformats-officedocument.%",
                  "application/msword",
                  "application/vnd.ms-excel",
                  "application/vnd.ms-powerpoint",
                  "text/html%",
                  "application/xhtml+xml%",
                  "message/rfc822%"
                ],
                "task_identifier": "office:extract_file_text"
              },
              {
                "mime_patterns": [
                  "audio/%",
                  "video/%"
                ],
                "task_identifier": "media:extract_file_text"
              }
            ]
          }
        },
        {
          "$type": "SearchVector",
          "data": {
            "field_name": "embedding",
            "source_fields": [
              "extracted_text"
            ],
            "chunks": {
              "chunk_size": 1000,
              "chunk_overlap": 200,
              "chunk_strategy": "paragraph"
            }
          }
        }
      ]
    }
  ],
  "entity_types": [
    {
      "name": "Data Room",
      "prefix": "data_room",
      "description": "A private document room owned by an org. Only direct members can see the room or its files.",
      "parent_entity": "org",
      "is_visible": false,
      "has_limits": true,
      "has_profiles": true,
      "has_invites": true,
      "functions": [
        {}
      ],
      "storage": [
        {
          "key": "default",
          "buckets": [
            {
              "name": "documents",
              "is_public": false,
              "description": "Room documents; the extraction worker resolves this bucket by its documents tag",
              "tags": [
                "documents",
                "default"
              ]
            }
          ],
          "restrict_reads": true,
          "has_path_shares": true,
          "has_versioning": true,
          "has_audit_log": true,
          "has_content_hash": true,
          "upload_url_expiry_seconds": 600,
          "download_url_expiry_seconds": 1200,
          "default_max_file_size": 1073741824
        }
      ],
      "agents": [
        {
          "has_agents": true,
          "has_participants": true,
          "has_resources": true,
          "has_runs": true,
          "has_attachments": true
        }
      ]
    }
  ]
};
export const fundraise: CuratedBlueprint = {
  "$schema": "https://constructive.io/schemas/blueprint.json",
  "name": "fundraise",
  "display_name": "Fundraise",
  "description": "Agentic CRM + granular Data Room in one blueprint for running a raise: track investors as contacts/companies/deals at org scope, and share diligence documents through per-deal Data Rooms whose files are gated by room membership, capabilities and path shares. The two domains are joined by deals.data_room_id, which is a pointer and never an access grant.",
  "categories": [
    "crm",
    "storage",
    "collaboration"
  ],
  "tags": [
    "fundraising",
    "crm",
    "data-room",
    "diligence",
    "investors",
    "projects"
  ],
  "complexity": "complex",
  "storage": [
    {
      "scope": "org",
      "buckets": [
        {
          "name": "images",
          "is_public": false,
          "tags": [
            "images"
          ],
          "description": "Private images referenced from record columns (contacts.avatar, companies.logo)",
          "allowed_mime_types": [
            "image/png",
            "image/jpeg",
            "image/gif",
            "image/webp",
            "image/svg+xml"
          ]
        },
        {
          "name": "attachments",
          "is_public": false,
          "tags": [
            "attachments",
            "documents",
            "default"
          ],
          "description": "Private files linked to CRM records through the attachments table; tagged documents so the extraction worker can read them"
        }
      ]
    }
  ],
  "tables": [
    {
      "table_name": "contacts",
      "scope": "org",
      "description": "A person. Denormalized primary email/phone live here for fast display and search; the full lists are contact_emails / contact_phones. avatar is an image reference into the org images bucket.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "DataFileRef",
          "data": {
            "field": "avatar",
            "storage": {
              "scope": "org"
            },
            "bucket": "images"
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "first_name",
                  "weight": "A"
                },
                {
                  "field": "last_name",
                  "weight": "A"
                },
                {
                  "field": "headline",
                  "weight": "B"
                },
                {
                  "field": "bio",
                  "weight": "C"
                }
              ]
            },
            "trgm_fields": [
              "first_name",
              "last_name"
            ],
            "source_fields": [
              "first_name",
              "last_name",
              "headline",
              "bio",
              "location",
              "how_we_met"
            ],
            "embedding": {
              "field_name": "embedding",
              "chunks": {
                "chunk_size": 1000,
                "chunk_overlap": 200,
                "chunk_strategy": "paragraph"
              }
            }
          }
        }
      ],
      "fields": [
        {
          "name": "first_name",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "last_name",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "email",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "phone",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "headline",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "bio",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "location",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "birthday",
          "type": {
            "name": "date"
          }
        },
        {
          "name": "how_we_met",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "relationship_types",
          "type": {
            "name": "text"
          },
          "array_dimensions": 1
        },
        {
          "name": "avatar",
          "type": {
            "name": "image"
          },
          "description": "Profile photo: a projection of an org_files row in the private images bucket (id, key, mime, bucket_id, size, filename)."
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "companies",
      "scope": "org",
      "description": "An organization a contact belongs to or a deal is with (fund, firm, portfolio company). logo is an image reference into the org images bucket.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "DataFileRef",
          "data": {
            "field": "logo",
            "storage": {
              "scope": "org"
            },
            "bucket": "images"
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "name",
                  "weight": "A"
                },
                {
                  "field": "description",
                  "weight": "B"
                },
                {
                  "field": "industry",
                  "weight": "C"
                }
              ]
            },
            "trgm_fields": [
              "name"
            ],
            "source_fields": [
              "name",
              "industry",
              "description"
            ],
            "embedding": {
              "field_name": "embedding",
              "chunks": {
                "chunk_size": 1000,
                "chunk_overlap": 200,
                "chunk_strategy": "paragraph"
              }
            }
          }
        }
      ],
      "fields": [
        {
          "name": "name",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "domain",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "industry",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "description",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "logo",
          "type": {
            "name": "image"
          },
          "description": "Company logo: a projection of an org_files row in the private images bucket."
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "deals",
      "scope": "org",
      "description": "A pipeline item (e.g. an investor conversation). stage is free text so pipelines can be renamed without migration.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "DataStatusField",
          "data": {
            "field_name": "stage",
            "default_value": {
              "value": "lead"
            },
            "allowed_values": [
              "lead",
              "contacted",
              "meeting",
              "diligence",
              "term_sheet",
              "committed",
              "closed",
              "passed"
            ]
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "name",
                  "weight": "A"
                },
                {
                  "field": "notes_text",
                  "weight": "B"
                }
              ]
            },
            "trgm_fields": [
              "name"
            ],
            "source_fields": [
              "name",
              "notes_text"
            ],
            "embedding": {
              "field_name": "embedding",
              "chunks": {
                "chunk_size": 1000,
                "chunk_overlap": 200,
                "chunk_strategy": "paragraph"
              }
            }
          }
        }
      ],
      "fields": [
        {
          "name": "name",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "value",
          "type": {
            "name": "numeric"
          }
        },
        {
          "name": "currency",
          "type": {
            "name": "text"
          },
          "is_required": true,
          "default": {
            "value": "USD"
          }
        },
        {
          "name": "expected_close_date",
          "type": {
            "name": "date"
          }
        },
        {
          "name": "notes_text",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "data_room_id",
          "type": {
            "name": "uuid"
          },
          "description": "The Data Room shared with this investor. A pointer only: it grants no access to the room or its files - the investor must be added as a room member."
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": [
        {
          "column": "data_room_id",
          "access_method": "btree"
        }
      ]
    },
    {
      "table_name": "interactions",
      "scope": "org",
      "description": "A logged touchpoint with a contact: call, email, meeting, intro. Optionally pinned to a deal.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "summary",
                  "weight": "A"
                },
                {
                  "field": "type",
                  "weight": "C"
                }
              ]
            },
            "trgm_fields": [],
            "source_fields": [
              "type",
              "summary"
            ],
            "embedding": {
              "field_name": "embedding",
              "chunks": {
                "chunk_size": 1000,
                "chunk_overlap": 200,
                "chunk_strategy": "paragraph"
              }
            }
          }
        }
      ],
      "fields": [
        {
          "name": "type",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "occurred_at",
          "type": {
            "name": "timestamptz"
          },
          "is_required": true
        },
        {
          "name": "summary",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "sentiment",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "direction",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "channel",
          "type": {
            "name": "text"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "notes",
      "scope": "org",
      "description": "Free-form note attached to at most one of contact / company / deal.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "abstract",
                  "weight": "A"
                },
                {
                  "field": "content",
                  "weight": "B"
                }
              ]
            },
            "trgm_fields": [],
            "source_fields": [
              "abstract",
              "content"
            ],
            "embedding": {
              "field_name": "embedding",
              "chunks": {
                "chunk_size": 1000,
                "chunk_overlap": 200,
                "chunk_strategy": "paragraph"
              }
            }
          }
        }
      ],
      "fields": [
        {
          "name": "content",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "abstract",
          "type": {
            "name": "text"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "attachments",
      "scope": "org",
      "description": "Generic file attachment on any CRM record: record_type names the table (contacts, companies, deals, interactions, notes, ...) and record_id the row. file is an attachment reference into the private org attachments bucket; text-like files are extracted and embedded so the org agent can retrieve them.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "DataFileRef",
          "data": {
            "field": "file",
            "storage": {
              "scope": "org"
            },
            "bucket": "attachments"
          }
        },
        {
          "$type": "ProcessExtraction",
          "data": {
            "file_field": "file",
            "events": [
              "INSERT",
              "UPDATE"
            ],
            "mime_patterns": [
              "application/pdf",
              "text/%",
              "application/json",
              "application/msword",
              "application/vnd.openxmlformats-officedocument.%",
              "application/vnd.ms-excel",
              "application/vnd.ms-powerpoint",
              "image/png",
              "image/jpeg",
              "image/tiff"
            ],
            "routes": [
              {
                "mime_patterns": [
                  "application/vnd.openxmlformats-officedocument.%",
                  "application/msword",
                  "application/vnd.ms-excel",
                  "application/vnd.ms-powerpoint",
                  "text/html%",
                  "application/xhtml+xml%",
                  "message/rfc822%"
                ],
                "task_identifier": "office:extract_file_text"
              },
              {
                "mime_patterns": [
                  "audio/%",
                  "video/%"
                ],
                "task_identifier": "media:extract_file_text"
              }
            ]
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "title",
                  "weight": "A"
                },
                {
                  "field": "description",
                  "weight": "B"
                },
                {
                  "field": "extracted_text",
                  "weight": "C"
                }
              ]
            },
            "trgm_fields": [
              "title"
            ],
            "source_fields": [
              "title",
              "description",
              "extracted_text"
            ],
            "embedding": {
              "field_name": "embedding",
              "chunks": {
                "chunk_size": 1000,
                "chunk_overlap": 200,
                "chunk_strategy": "paragraph"
              }
            }
          }
        }
      ],
      "fields": [
        {
          "name": "record_type",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "record_id",
          "type": {
            "name": "uuid"
          },
          "is_required": true
        },
        {
          "name": "title",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "description",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "file",
          "type": {
            "name": "upload"
          },
          "is_required": true,
          "description": "Projection of an org_files row in the private attachments bucket."
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": [
        {
          "columns": [
            "record_type",
            "record_id"
          ],
          "access_method": "btree"
        }
      ]
    },
    {
      "table_name": "tags",
      "scope": "org",
      "description": "Org-wide tag vocabulary.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "name",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "color",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "category",
          "type": {
            "name": "text"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "contact_emails",
      "scope": "org",
      "description": "All email addresses for a contact.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "email",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "email_type",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "is_primary",
          "type": {
            "name": "boolean"
          },
          "is_required": true,
          "default": {
            "value": false
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "contact_phones",
      "scope": "org",
      "description": "All phone numbers for a contact.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "phone",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "phone_type",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "is_primary",
          "type": {
            "name": "boolean"
          },
          "is_required": true,
          "default": {
            "value": false
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "contact_companies",
      "scope": "org",
      "description": "Contact <-> company with role (e.g. Partner, CFO).",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "role",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "is_current",
          "type": {
            "name": "boolean"
          },
          "is_required": true,
          "default": {
            "value": true
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "deal_contacts",
      "scope": "org",
      "description": "Deal <-> contact with role (lead, champion, blocker).",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "role",
          "type": {
            "name": "text"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "tag_links",
      "scope": "org",
      "description": "Polymorphic tag attachment: exactly one of contact_id / company_id / deal_id is set.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "projects",
      "scope": "org",
      "description": "A body of work tracked as a board, e.g. a fundraise round. Each project has its own ordered stages (project_stages); contacts move through them as project_contacts.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        },
        {
          "$type": "DataStatusField",
          "data": {
            "field_name": "status",
            "default_value": {
              "value": "active"
            },
            "allowed_values": [
              "active",
              "paused",
              "completed",
              "archived"
            ]
          }
        },
        {
          "$type": "SearchUnified",
          "data": {
            "full_text_search": {
              "field_name": "search_tsv",
              "source_fields": [
                {
                  "field": "name",
                  "weight": "A"
                },
                {
                  "field": "description",
                  "weight": "B"
                }
              ]
            },
            "trgm_fields": [
              "name"
            ]
          }
        }
      ],
      "fields": [
        {
          "name": "name",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "description",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "kind",
          "type": {
            "name": "text"
          },
          "description": "Free-text project type, e.g. fundraise, hiring, partnerships."
        },
        {
          "name": "target_amount",
          "type": {
            "name": "numeric"
          },
          "description": "Optional goal, e.g. the round size."
        },
        {
          "name": "currency",
          "type": {
            "name": "text"
          },
          "is_required": true,
          "default": {
            "value": "USD"
          }
        },
        {
          "name": "starts_on",
          "type": {
            "name": "date"
          }
        },
        {
          "name": "ends_on",
          "type": {
            "name": "date"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "project_stages",
      "scope": "org",
      "description": "An ordered column on a project's board (introduced, pitched, diligence, committed, passed, ...). Stages belong to one project so every board defines its own pipeline.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "name",
          "type": {
            "name": "text"
          },
          "is_required": true
        },
        {
          "name": "position",
          "type": {
            "name": "integer"
          },
          "is_required": true,
          "default": {
            "value": 0
          },
          "description": "Column order on the board, ascending."
        },
        {
          "name": "color",
          "type": {
            "name": "text"
          }
        },
        {
          "name": "is_closed",
          "type": {
            "name": "boolean"
          },
          "is_required": true,
          "default": {
            "value": false
          },
          "description": "Marks an end stage (won or lost) so open work can be filtered out."
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "table_name": "project_contacts",
      "scope": "org",
      "description": "A contact's card on a project board: which stage it is in, its order within the stage, and an optional company and amount. One contact can be on many projects at different stages.",
      "nodes": [
        "DataId",
        "DataTimestamps",
        {
          "$type": "DataOwnershipInEntity",
          "data": {
            "entity_field": "entity_id"
          }
        }
      ],
      "fields": [
        {
          "name": "position",
          "type": {
            "name": "numeric"
          },
          "is_required": true,
          "default": {
            "value": 0
          },
          "description": "Card order within its stage, ascending; fractional so a card can be dropped between two others."
        },
        {
          "name": "role",
          "type": {
            "name": "text"
          },
          "description": "The contact's part in the project, e.g. lead investor."
        },
        {
          "name": "amount",
          "type": {
            "name": "numeric"
          },
          "description": "e.g. the amount an investor is considering or committed."
        },
        {
          "name": "notes_text",
          "type": {
            "name": "text"
          }
        }
      ],
      "grants": [
        {
          "roles": [
            "authenticated"
          ],
          "privileges": [
            [
              "select",
              "*"
            ],
            [
              "insert",
              "*"
            ],
            [
              "update",
              "*"
            ],
            [
              "delete",
              "*"
            ]
          ]
        }
      ],
      "use_rls": true,
      "policies": [
        {
          "$type": "AuthzEntityMembership",
          "privileges": [
            "select",
            "insert",
            "update",
            "delete"
          ],
          "data": {
            "entity_field": "entity_id",
            "entity_type": "org"
          },
          "permissive": true
        }
      ],
      "indexes": []
    },
    {
      "module": {
        "type": "storage",
        "scope": "data_room",
        "table": "files"
      },
      "nodes": [
        {
          "$type": "ProcessArtifact",
          "data": {
            "kind": "card",
            "task_identifier": "file:auto"
          }
        },
        {
          "$type": "ProcessArtifact",
          "data": {
            "kind": "table_schema",
            "task_identifier": "file:profile_table",
            "families": [
              "tabular"
            ]
          }
        },
        {
          "$type": "ProcessExtraction",
          "data": {
            "mime_patterns": [
              "application/pdf",
              "text/%",
              "application/json",
              "application/msword",
              "application/vnd.openxmlformats-officedocument.%",
              "application/vnd.ms-excel",
              "application/vnd.ms-powerpoint",
              "image/png",
              "image/jpeg",
              "image/tiff"
            ],
            "routes": [
              {
                "mime_patterns": [
                  "application/vnd.openxmlformats-officedocument.%",
                  "application/msword",
                  "application/vnd.ms-excel",
                  "application/vnd.ms-powerpoint",
                  "text/html%",
                  "application/xhtml+xml%",
                  "message/rfc822%"
                ],
                "task_identifier": "office:extract_file_text"
              },
              {
                "mime_patterns": [
                  "audio/%",
                  "video/%"
                ],
                "task_identifier": "media:extract_file_text"
              }
            ]
          }
        },
        {
          "$type": "SearchVector",
          "data": {
            "field_name": "embedding",
            "source_fields": [
              "extracted_text"
            ],
            "chunks": {
              "chunk_size": 1000,
              "chunk_overlap": 200,
              "chunk_strategy": "paragraph"
            }
          }
        }
      ]
    }
  ],
  "relations": [
    {
      "$type": "RelationBelongsTo",
      "source_table": "deals",
      "target_table": "companies",
      "field_name": "company_id",
      "is_required": false,
      "delete_action": "n",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "interactions",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "interactions",
      "target_table": "deals",
      "field_name": "deal_id",
      "is_required": false,
      "delete_action": "n",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "notes",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": false,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "notes",
      "target_table": "companies",
      "field_name": "company_id",
      "is_required": false,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "notes",
      "target_table": "deals",
      "field_name": "deal_id",
      "is_required": false,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "contact_emails",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "contact_phones",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "contact_companies",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "contact_companies",
      "target_table": "companies",
      "field_name": "company_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "deal_contacts",
      "target_table": "deals",
      "field_name": "deal_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "deal_contacts",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "tag_links",
      "target_table": "tags",
      "field_name": "tag_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "tag_links",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": false,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "tag_links",
      "target_table": "companies",
      "field_name": "company_id",
      "is_required": false,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "tag_links",
      "target_table": "deals",
      "field_name": "deal_id",
      "is_required": false,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "project_stages",
      "target_table": "projects",
      "field_name": "project_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "project_contacts",
      "target_table": "projects",
      "field_name": "project_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "project_contacts",
      "target_table": "contacts",
      "field_name": "contact_id",
      "is_required": true,
      "delete_action": "c",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "project_contacts",
      "target_table": "companies",
      "field_name": "company_id",
      "is_required": false,
      "delete_action": "n",
      "scope_fields": [
        "entity_id"
      ]
    },
    {
      "$type": "RelationBelongsTo",
      "source_table": "project_contacts",
      "target_table": "project_stages",
      "field_name": "stage_id",
      "is_required": false,
      "delete_action": "n",
      "scope_fields": [
        "project_id"
      ]
    }
  ],
  "unique_constraints": [
    {
      "table_name": "contact_companies",
      "columns": [
        "contact_id",
        "company_id"
      ]
    },
    {
      "table_name": "deal_contacts",
      "columns": [
        "deal_id",
        "contact_id"
      ]
    },
    {
      "table_name": "tags",
      "columns": [
        "entity_id",
        "name"
      ]
    },
    {
      "table_name": "project_stages",
      "columns": [
        "project_id",
        "name"
      ]
    },
    {
      "table_name": "project_contacts",
      "columns": [
        "project_id",
        "contact_id"
      ]
    }
  ],
  "entity_types": [
    {
      "name": "Data Room",
      "prefix": "data_room",
      "description": "A private document room owned by an org. Only direct members can see the room or its files.",
      "parent_entity": "org",
      "is_visible": false,
      "has_limits": true,
      "has_profiles": true,
      "has_invites": true,
      "functions": [
        {}
      ],
      "storage": [
        {
          "key": "default",
          "buckets": [
            {
              "name": "documents",
              "is_public": false,
              "description": "Room documents; the extraction worker resolves this bucket by its documents tag",
              "tags": [
                "documents",
                "default"
              ]
            }
          ],
          "restrict_reads": true,
          "has_path_shares": true,
          "has_versioning": true,
          "has_audit_log": true,
          "has_content_hash": true,
          "upload_url_expiry_seconds": 600,
          "download_url_expiry_seconds": 1200,
          "default_max_file_size": 1073741824
        }
      ],
      "agents": [
        {
          "has_agents": true,
          "has_participants": true,
          "has_resources": true,
          "has_runs": true,
          "has_attachments": true
        }
      ]
    }
  ],
  "agents": [
    {
      "scope": "org",
      "has_agents": true,
      "has_participants": true,
      "has_resources": true,
      "has_runs": true
    }
  ]
};
