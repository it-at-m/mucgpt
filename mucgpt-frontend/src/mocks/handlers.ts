// mocks/handlers.js
import { http, HttpResponse, delay } from "msw";
import { PROVIDER_ERROR_CODES, type ProviderErrorCode } from "../utils/providerError";
import {
    ApplicationConfig,
    AdminTag,
    AssistantCreateInput,
    AssistantCreateResponse,
    AssistantStateUpdateInput,
    AssistantUpdateInput,
    AdminOwnersUpdateInput,
    CanvasState,
    ComplianceCategoryResult,
    ComplianceCheckResponse
} from "../api";
import { buildAssistantCreateResponse, buildOwnersDetailedFromOwnerIds, buildChatMessage, buildRichMarkdownChatMessage } from "./data/generators";
import { CREATIVITY_HIGH, CREATIVITY_MEDIUM } from "../constants";
import type {
    AdminMCPSourceInfo,
    AdminMCPSourceListResponse,
    AssistantAuditEvent,
    DocumentClassificationIssue,
    DocumentLibraryEntry,
    DocumentReviewDecision,
    DocumentReviewSnapshot,
    SensitiveContentFinding,
    SensitiveContentOccurrence
} from "../api/models";
import { CANVAS_TOOL_IDS } from "../utils/canvasStream";
import { loadMockAssistants, loadMockSubscriptions, saveMockAssistants, saveMockSubscriptions } from "./data/assistant-store";
import { loadMockMcpToolPolicies, saveMockMcpToolPolicies, type MockMcpToolPolicies } from "./data/mcp-tool-policy-store";
import { MOCK_DELETED_SUBSCRIBED_SNAPSHOT, MOCK_SUBSCRIPTION_SEED } from "./data/browser-scenario-seed";
import { chatMigrationHandlers } from "../service/chatMigration/mockHandlers";

const DIRECTORY_TREE = [
    {
        shortname: null,
        name: "Example Organization",
        children: [
            {
                shortname: "TEAM-A",
                name: "Demo Team A",
                children: [
                    {
                        shortname: "TEAM-A-1",
                        name: "Demo Team A.1",
                        children: [
                            { shortname: "TEAM-A-1-TECH", name: "Technical Team", children: [] },
                            { shortname: null, name: "General", children: [] }
                        ]
                    },
                    { shortname: "TEAM-A-2", name: "Demo Team A.2", children: [] }
                ]
            },
            {
                shortname: "TEAM-B",
                name: "Demo Team B",
                children: [
                    { shortname: "TEAM-B-AI", name: "AI Team", children: [] },
                    {
                        shortname: "TEAM-B-DATA",
                        name: "Data Team",
                        children: [{ shortname: "TEAM-B-DATA-1", name: "Data Operations", children: [] }]
                    }
                ]
            },
            {
                shortname: "TEAM-C",
                name: "Demo Team C",
                children: [
                    { shortname: "TEAM-C-1", name: "People Operations", children: [] },
                    { shortname: "TEAM-C-2", name: "Organization Operations", children: [] }
                ]
            }
        ]
    }
];

/** Lower-cases and trims a node segment for tolerant matching. */
function normalize(value: string | null) {
    return value?.trim().toLowerCase() || null;
}

/** True when a URL segment matches a tree node by shortname or name. */
function matchNode(segment: string, node: any) {
    const target = normalize(segment);
    if (!target) return false;
    return target === normalize(node.shortname) || target === normalize(node.name);
}

/** Resolves a chain of URL segments to a mock tree node. */
function findNode(pathSegments: string[]) {
    let currentList: any[] = DIRECTORY_TREE;
    let current: any | null = null;
    for (const segment of pathSegments) {
        current = currentList.find(node => matchNode(segment, node)) || null;
        if (!current) return null;
        currentList = current.children || [];
    }
    return current;
}

const CONFIG_RESPONSE: ApplicationConfig = {
    models: [
        {
            id: "example-model",
            max_input_tokens: 128000,
            max_output_tokens: 12000,
            description: "GPT build by KIES",
            short_description: "Ausgewogen für die meisten Aufgaben",
            knowledge_cut_off: "2024-07-01",
            input_cost_per_token: 3e-7,
            output_cost_per_token: 9e-7,
            supports_reasoning: true
        },
        {
            id: "unknown-gpt",
            display_name: "UnknownGPT",
            max_input_tokens: 128000,
            max_output_tokens: 128000,
            description: "A young model that has to earn it's name, but with a lot of potential.",
            short_description: "Für komplexe Analysen",
            knowledge_cut_off: "2024-07-01",
            input_cost_per_token: 1.71e-6,
            output_cost_per_token: 6.84e-6,
            supports_reasoning: false
        },
        {
            id: "AnnonymGPT",
            display_name: "AnnonymGPT",
            max_input_tokens: 500000,
            max_output_tokens: 12000,
            description: "A GPT that tends to write reddit comments",
            short_description: "Für lange Dokumente",
            knowledge_cut_off: "2023-07-01",
            input_cost_per_token: 3.5e-7,
            output_cost_per_token: 1.37e-6,
            supports_reasoning: false
        }
    ],
    env_name: "MUCGPT",
    alternative_logo: false,
    app_version: "2.0.1",
    core_version: "0.0.1",
    frontend_version: "0.0.1",
    assistant_version: "0.0.1",
    release_notes: [
        {
            version: "2.0.x",
            content: "## AGI reached\n\nPls don't tell anybody"
        },
        {
            version: "1.9.x",
            content: [
                "## Coffee integration",
                "",
                "MUCGPT now notices when you have not had coffee yet and answers **more slowly and gently**.",
                "",
                "### New",
                "- Detects Mondays without being told",
                "- Sighs quietly when a file is called `final_v7_really_final.docx`",
                '- Replies to "quick question" with a realistic time estimate',
                "",
                "### Fixed",
                "- The assistant no longer applies for your job",
                "- Meetings that could have been an email are now emails"
            ].join("\n")
        },
        {
            version: "1.8.x",
            content: [
                "## Bavarian mode, but serious",
                "",
                'All answers can now end with "passt scho". Legal is still checking whether that counts as an approval.',
                "",
                "1. Open a chat",
                "2. Ask something complicated",
                "3. Passt scho"
            ].join("\n")
        },
        {
            version: "1.7.x",
            content: [
                "## Time travel (beta)",
                "",
                "Missed a deadline? Just hand it in last week. Known issues:",
                "",
                "| Problem | Workaround |",
                "| --- | --- |",
                "| You meet yourself in the canteen | Look away politely |",
                "| The report was already finished | Do not ask who wrote it |",
                "| It is always Friday, 4:55 pm | None needed |"
            ].join("\n")
        },
        {
            version: "1.6.x",
            content: "Fixed a bug. Added two others so it does not feel lonely."
        },
        {
            version: "1.0.x",
            content: "## Hello world\n\nIt answers. Sometimes even the question you asked."
        }
    ],
    document_processing_enabled: true,
    transcription_enabled: true,
    transcription_model: "Olicorne/parakeet-tdt-0.6b-v3-ultra-onnx",
    ai_act_compliance_check_enabled: true,
    classifications: {
        confidentiality: {
            levels: [
                {
                    id: "level-1",
                    value: 0,
                    title: "Beispielstufe 1",
                    description: "Frei zugängliche Inhalte.",
                    info_url: "https://example.org/classification-example#level-1",
                    icon: "globe",
                    color: "neutral",
                    supported: true
                },
                {
                    id: "level-2",
                    value: 1,
                    title: "Beispielstufe 2",
                    description: "Teaminterne Inhalte.",
                    info_url: "https://example.org/classification-example#level-2",
                    icon: "shield",
                    color: "info",
                    supported: true
                },
                {
                    id: "level-3",
                    value: 2,
                    title: "Beispielstufe 3",
                    description: "Eingeschränkte Inhalte.",
                    info_url: "https://example.org/classification-example#level-3",
                    icon: "lock-closed",
                    color: "warning",
                    supported: false
                }
            ]
        },
        personal_data: {
            levels: [
                {
                    id: "none",
                    value: 0,
                    title: "Keine enthalten",
                    description: "Beispieloption ohne Personenbezug.",
                    info_url: "https://example.org/privacy-example#none",
                    icon: "person",
                    color: "neutral",
                    supported: true
                },
                {
                    id: "personal",
                    value: 1,
                    title: "Enthalten",
                    description: "Beispieloption mit Personenbezug.",
                    info_url: "https://example.org/privacy-example#personal",
                    icon: "lock-closed",
                    color: "warning",
                    supported: false
                }
            ]
        }
    },
    canvas_content_max_chars: 256 * 1024,
    canvas_editor_max_chars: 512 * 1024,
    canvas_export_image_max_bytes: 5 * 1024 * 1024,
    canvas_allowed_html_tags: ["u"],
    allowed_link_domains: ["*.muenchen.de", "wiki.example.com"],
    footer_link_url: "https://intranet.example.org",
    footer_label: "Example Organization",
    faq_url: "https://intranet.example.org/help",
    incident_report_url: "https://intranet.example.org/incidents",
    feature_request_url: "https://intranet.example.org/feedback",
    contact_mail_url: "mailto:support@example.org",
    ad2image_url: "",
    owner_profile_url_template: "https://intranet.example.org/person/{uid}",
    admin_role: "mucgpt-admin"
};

const MOCK_SEED_TIMESTAMP = "2026-01-01T09:00:00.000Z";
const MOCK_CURRENT_OWNER_ID = "user-mock-123";
const MOCK_ASSISTANT_SEED: AssistantCreateResponse[] = [];

const MOCK_ADMIN_MCP_SOURCES = [
    {
        id: "knowledge",
        group: "Wissensdatenbank" as string | null,
        display_name: "Knowledge server",
        discovery_status: "available" as const,
        allowlist_configured: false,
        deployment_allowed_tools: null as string[] | null,
        discovered_tools: [
            { name: "knowledge_search", description: "Search the knowledge base." },
            { name: "knowledge_read", description: "Read a knowledge-base entry." },
            { name: "knowledge_personal_search", description: "Search your personal notes.", group: "Persönliches Wissen" }
        ]
    },
    {
        id: "records",
        group: null,
        display_name: "Records server",
        discovery_status: "available" as const,
        allowlist_configured: true,
        deployment_allowed_tools: ["records_read"],
        discovered_tools: [
            { name: "records_read", description: "Read a record." },
            { name: "records_export", description: "Export records." }
        ]
    },
    {
        id: "unavailable",
        group: null,
        display_name: null,
        discovery_status: "unavailable" as const,
        allowlist_configured: false,
        deployment_allowed_tools: null as string[] | null,
        discovered_tools: []
    }
];

const MOCK_ADMIN_MCP_POLICY_SEED: MockMcpToolPolicies = {
    records: {
        allowed_tools: ["records_export", "records_read", "records_retired"],
        policy_updated_at: "2026-01-01T09:00:00.000Z",
        policy_updated_by: "demo-admin"
    },
    unavailable: {
        allowed_tools: [],
        policy_updated_at: "2026-01-01T09:00:00.000Z",
        policy_updated_by: "demo-admin"
    }
};

const MOCK_ADMIN_MCP_SOURCE_IDS = new Set(MOCK_ADMIN_MCP_SOURCES.map(source => source.id));

export const getAdminMcpSourcesMock = (): Response => {
    const policies = loadMockMcpToolPolicies(MOCK_ADMIN_MCP_POLICY_SEED);
    const sources: AdminMCPSourceInfo[] = MOCK_ADMIN_MCP_SOURCES.map(source => {
        const policy = policies[source.id];
        const group = source.group ?? source.id;
        const deploymentAllowed = source.deployment_allowed_tools === null ? null : new Set(source.deployment_allowed_tools);
        const discoveredNames = new Set(source.discovered_tools.map(tool => tool.name));
        const tools = source.discovered_tools.map(tool => {
            const deployment_permitted = deploymentAllowed === null || deploymentAllowed.has(tool.name);
            const admin_permitted = !policy || policy.allowed_tools.includes(tool.name);
            return {
                group,
                ...tool,
                deployment_permitted,
                admin_permitted,
                permitted: deployment_permitted && admin_permitted
            };
        });

        return {
            id: source.id,
            group,
            display_name: source.display_name,
            discovery_status: source.discovery_status,
            allowlist_configured: source.allowlist_configured,
            admin_policy_configured: policy !== undefined,
            admin_allowed_tools: policy?.allowed_tools ?? null,
            policy_updated_at: policy?.policy_updated_at ?? null,
            policy_updated_by: policy?.policy_updated_by ?? null,
            tools,
            missing_allowed_tools:
                source.discovery_status === "available" && deploymentAllowed !== null
                    ? [...deploymentAllowed].filter(name => !discoveredNames.has(name)).sort()
                    : null,
            missing_admin_allowed_tools:
                source.discovery_status === "available" && policy ? policy.allowed_tools.filter(name => !discoveredNames.has(name)).sort() : null
        };
    });

    const response: AdminMCPSourceListResponse = { sources };
    return HttpResponse.json(response);
};

export const updateAdminMcpSourceToolsMock = async (request: Request, sourceId?: string): Promise<Response> => {
    if (!sourceId || !MOCK_ADMIN_MCP_SOURCE_IDS.has(sourceId)) {
        return HttpResponse.json({ detail: "MCP source not found" }, { status: 404 });
    }

    const body: unknown = await request.json().catch(() => null);
    if (
        typeof body !== "object" ||
        body === null ||
        !Array.isArray((body as { allowed_tools?: unknown }).allowed_tools) ||
        !(body as { allowed_tools: unknown[] }).allowed_tools.every(
            name =>
                typeof name === "string" &&
                name.length > 0 &&
                name.trim() === name &&
                ![...name].some(char => {
                    const code = char.charCodeAt(0);
                    return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
                })
        )
    ) {
        return HttpResponse.json({ detail: "Invalid MCP tool policy" }, { status: 422 });
    }

    const allowedTools = (body as { allowed_tools: string[] }).allowed_tools;
    const policies = loadMockMcpToolPolicies(MOCK_ADMIN_MCP_POLICY_SEED);
    const normalizedAllowedTools = [...new Set(allowedTools)].sort();
    const currentPolicy = policies[sourceId];
    if (
        currentPolicy &&
        currentPolicy.allowed_tools.length === normalizedAllowedTools.length &&
        currentPolicy.allowed_tools.every((name, index) => name === normalizedAllowedTools[index])
    ) {
        return new HttpResponse(null, { status: 204 });
    }

    const nextPolicy = {
        allowed_tools: normalizedAllowedTools,
        policy_updated_at: new Date().toISOString(),
        policy_updated_by: "demo-admin"
    };
    saveMockMcpToolPolicies({ ...policies, [sourceId]: nextPolicy });
    return new HttpResponse(null, { status: 204 });
};

function buildSeedAssistant(overrides: Partial<AssistantCreateResponse>): AssistantCreateResponse {
    const assistant = buildAssistantCreateResponse(overrides);

    return {
        ...assistant,
        created_at: MOCK_SEED_TIMESTAMP,
        updated_at: MOCK_SEED_TIMESTAMP,
        hierarchical_access: assistant.latest_version.hierarchical_access,
        owner_ids: assistant.latest_version.owner_ids,
        owners_detailed: assistant.latest_version.owners_detailed,
        latest_version: {
            ...assistant.latest_version,
            created_at: MOCK_SEED_TIMESTAMP
        }
    };
}

const MOCK_SUBSCRIPTION_COUNTS = [10350, 2500, 1400, 980, 620, 410, 275, 190, 135, 88, 42, 17];

/** Deterministic pseudo-random subscription count for an assistant id. */
function getMockSubscriptionCount(assistantId: string): number {
    const exists = DYNAMIC_ASSISTANTS.some(assistant => assistant.id === assistantId);
    if (!exists) return 0;

    const stableIndex = Array.from(assistantId).reduce((sum, char) => sum + char.charCodeAt(0), 0) % MOCK_SUBSCRIPTION_COUNTS.length;
    return MOCK_SUBSCRIPTION_COUNTS[stableIndex];
}

/** Copies an assistant DTO enriched with a mock subscription count. */
function withMockSubscriptionCount(assistant: AssistantCreateResponse) {
    return {
        ...assistant,
        admin_tags: assistant.admin_tags ?? [],
        is_visible: assistant.latest_version.is_visible ?? true,
        latest_version: { state: "active", ...assistant.latest_version },
        subscriptions_count: getMockSubscriptionCount(assistant.id)
    };
}

type LifecycleAssistantScenario = {
    id: string;
    name: string;
    description: string;
    ownerId: string;
    state: NonNullable<AssistantCreateResponse["latest_version"]["state"]>;
    stateChangeReason?: string;
};

const buildLifecycleAssistant = ({ id, name, description, ownerId, state, stateChangeReason }: LifecycleAssistantScenario): AssistantCreateResponse => {
    const assistant = buildSeedAssistant({});
    const ownerIds = [ownerId];
    const ownersDetailed = buildOwnersDetailedFromOwnerIds(ownerIds);

    return {
        ...assistant,
        id,
        hierarchical_access: ["TEAM-A"],
        owner_ids: ownerIds,
        owners_detailed: ownersDetailed,
        latest_version: {
            ...assistant.latest_version,
            id: `version-${id}`,
            name,
            description,
            system_prompt: `Du bist ${name}. Unterstütze Menschen mit klaren, nachvollziehbaren Antworten.`,
            hierarchical_access: ["TEAM-A"],
            creativity: CREATIVITY_MEDIUM,
            tools: [{ id: "Brainstorming" }, { id: "Vereinfachen", config: { enabled: false } }],
            owner_ids: ownerIds,
            owners_detailed: ownersDetailed,
            state,
            state_changed_by: state === "inactive" ? "admin-mock-001" : null,
            state_change_reason: stateChangeReason ?? null
        }
    };
};

// Lifecycle scenarios make pending and rejected assistants visible in both personal and subscribed views.
MOCK_ASSISTANT_SEED.push(
    buildLifecycleAssistant({
        id: "own-pending-legal-review",
        name: "Eigener Textassistent (in Prüfung)",
        description: "Ein eigener Assistent, dessen Veröffentlichung noch auf die Prüfung wartet.",
        ownerId: MOCK_CURRENT_OWNER_ID,
        state: "pending_legal_review"
    }),
    buildLifecycleAssistant({
        id: "own-rejected-legal-review",
        name: "Eigener Auswahlhelfer (abgelehnt)",
        description: "Ein eigener Assistent, der nach der Prüfung abgelehnt und deaktiviert wurde.",
        ownerId: MOCK_CURRENT_OWNER_ID,
        state: "inactive",
        stateChangeReason: "Abgelehnt: Der Assistent darf keine Personen bewerten oder priorisieren."
    }),
    buildLifecycleAssistant({
        id: "foreign-subscribed-pending-review",
        name: "Abonnierter Zusammenfassungsassistent (in Prüfung)",
        description: "Ein abonnierter Assistent einer anderen Person, dessen Prüfung noch aussteht.",
        ownerId: "user-mock-001",
        state: "pending_legal_review"
    })
);

// Add a specific assistant with a default model
MOCK_ASSISTANT_SEED.push(
    buildSeedAssistant({
        id: "assistant-with-default-model",
        latest_version: {
            id: "version-default-model-1",
            version: 1,
            created_at: new Date().toISOString(),
            name: "Research Assistant",
            description: "A specialized research assistant that uses a selected model for consistent, high-quality responses.",
            info_link: "https://wiki.example.com/research-assistant",
            system_prompt: "You are a research assistant. Provide detailed, well-researched answers with citations when possible.",
            hierarchical_access: ["TEAM-B-AI", "TEAM-B-DATA-1"],
            creativity: "low",
            default_model: "example-model",
            is_visible: true,
            tools: [{ id: "Brainstorming" }, { id: "Vereinfachen", config: { enabled: false } }],
            owner_ids: ["user-mock-123"],
            examples: [
                {
                    text: "What are the latest developments in AI?",
                    value: "I can help you research recent AI developments. Let me provide a comprehensive overview..."
                }
            ],
            quick_prompts: [
                { label: "Research Topic", prompt: "Please research this topic in detail:" },
                { label: "Summarize Paper", prompt: "Summarize this research paper:" }
            ],
            tags: ["research", "academic"]
        }
    })
);

// Add an assistant with a deprecated/unavailable default model
MOCK_ASSISTANT_SEED.push(
    buildSeedAssistant({
        id: "assistant-with-deprecated-model",
        latest_version: {
            id: "version-deprecated-model-1",
            version: 1,
            created_at: new Date().toISOString(),
            name: "Legacy Document Assistant",
            description: "An older assistant configured to use GPT-3.5-Turbo, which has been deprecated and is no longer available in the system.",
            system_prompt: "You are a document processing assistant. Help users analyze, summarize, and extract information from documents.",
            hierarchical_access: ["TEAM-A", "TEAM-C"],
            creativity: CREATIVITY_HIGH,
            default_model: "gpt-3.5-turbo",
            is_visible: true,
            tools: [{ id: "Vereinfachen", config: { enabled: true } }],
            owner_ids: ["user-mock-456"],
            examples: [
                {
                    text: "How can you help with documents?",
                    value: "I can help you summarize documents, extract key information, and answer questions about their content."
                }
            ],
            quick_prompts: [
                { label: "Summarize", prompt: "Please summarize this document:" },
                { label: "Key Points", prompt: "Extract the key points from this text:" }
            ],
            tags: []
        }
    })
);

// Add assistants with longer names, descriptions, and system prompts
MOCK_ASSISTANT_SEED.push(
    buildSeedAssistant({
        id: "assistant-email-composer",
        latest_version: {
            id: "v-email-1",
            version: 1,
            created_at: new Date().toISOString(),
            name: "Kommunikationsassistent für verständliche, freundliche und rechtssichere interne E-Mail-Entwürfe",
            description:
                "This assistant helps you compose clear, professional e-mails for a variety of workplace scenarios. Whether you need to write a follow-up to a meeting, respond to a client inquiry, or draft an internal announcement, it adapts tone and structure to your audience. It also suggests subject lines and can rewrite existing drafts to improve clarity and politeness.",
            system_prompt:
                "You are a professional e-mail drafting assistant. Help users compose, edit, and improve e-mails. Match the formality level to the intended audience and provide a clear subject-line suggestion with every draft.",
            hierarchical_access: ["TEAM-B-DATA-1"],
            creativity: "medium",
            is_visible: true,
            tools: [{ id: "Vereinfachen", config: { enabled: true } }],
            owner_ids: [MOCK_CURRENT_OWNER_ID],
            examples: [
                {
                    text: "Draft a follow-up e-mail after a project kickoff meeting",
                    value: "Sure! I'll draft a concise follow-up summarizing action items and next steps."
                },
                {
                    text: "Make this e-mail sound more polite",
                    value: "I can soften the tone while keeping the message clear. Paste your draft and I'll revise it."
                }
            ],
            quick_prompts: [
                { label: "Follow-up", prompt: "Draft a follow-up e-mail for a meeting that took place yesterday." },
                { label: "Apology", prompt: "Write a professional apology e-mail for a delayed response." }
            ],
            tags: []
        }
    })
);

MOCK_ASSISTANT_SEED.push(
    buildSeedAssistant({
        id: "foreign-subscribed-active",
        latest_version: {
            id: "v-meeting-1",
            version: 2,
            created_at: new Date().toISOString(),
            name: "Meeting Minutes & Action Item Tracker",
            description:
                "Paste your rough meeting notes or a transcript, and this assistant will transform them into well-structured meeting minutes. It identifies participants, key discussion points, decisions made, and open action items with owners and deadlines. The output is formatted in a clean, ready-to-share document style that can be sent directly to attendees.",
            system_prompt:
                "You are a meeting-minutes assistant. When the user provides raw notes, a transcript, or bullet points from a meeting, you must produce structured meeting minutes. Include the following sections: 1) Meeting Title & Date, 2) Attendees, 3) Agenda Items Discussed (with brief summaries), 4) Decisions Made, 5) Action Items (formatted as a table with columns: Action, Owner, Deadline, Status). If information is missing, ask the user to fill in the gaps rather than guessing. Use formal but readable language. Keep summaries concise — no longer than two sentences per agenda item. Always end with a 'Next Steps' section.",
            hierarchical_access: ["POR-O"],
            creativity: "low",
            is_visible: true,
            tools: [{ id: "Vereinfachen", config: { enabled: false } }],
            owner_ids: ["user-mock-002"],
            examples: [{ text: "Here are my rough notes from today's standup…", value: "I'll organize these into clean meeting minutes with action items." }],
            quick_prompts: [
                { label: "Format Notes", prompt: "Please format the following rough meeting notes into structured minutes:" },
                { label: "Extract Actions", prompt: "Extract all action items from the following meeting transcript:" }
            ],
            tags: []
        }
    })
);

MOCK_ASSISTANT_SEED.push(
    buildSeedAssistant({
        id: "assistant-policy-explainer",
        latest_version: {
            id: "v-policy-1",
            version: 1,
            created_at: new Date().toISOString(),
            name: "Municipal Policy & Regulation Explainer",
            description:
                "Understanding internal policies and municipal regulations can be overwhelming. This assistant breaks down complex administrative guidelines, city ordinances, and internal procedures into plain language. It can compare different regulation versions, highlight what changed, and explain how a policy affects day-to-day work. Ideal for onboarding new employees or clarifying compliance questions.",
            system_prompt:
                "You are a municipal policy explainer for the city administration of Munich. Your role is to translate complex legal and administrative texts into clear, accessible language. When a user pastes a regulation or policy excerpt, summarize its key points in plain language, highlight who is affected, what actions are required, and any deadlines. If the user asks about differences between two versions of a policy, create a comparison highlighting additions, removals, and changes. Never provide legal advice — always recommend consulting the legal department for binding interpretations. Use bullet points and numbered lists for clarity. If a term is technical, provide a brief definition in parentheses.",
            hierarchical_access: ["POR-P", "BAU"],
            creativity: "low",
            is_visible: true,
            tools: [{ id: "Vereinfachen", config: { enabled: true } }],
            owner_ids: ["user-mock-003"],
            examples: [
                { text: "Explain the new travel expense policy in simple terms", value: "I'll break it down into the key points that affect your daily work." },
                {
                    text: "What changed between v2 and v3 of the data protection guideline?",
                    value: "I can create a side-by-side comparison highlighting the differences."
                }
            ],
            quick_prompts: [
                { label: "Summarize Policy", prompt: "Summarize the following policy document in plain language:" },
                { label: "Compare Versions", prompt: "Compare these two versions of the regulation and highlight what changed:" }
            ],
            tags: []
        }
    })
);

MOCK_ASSISTANT_SEED.push(
    buildSeedAssistant({
        id: "assistant-markdown-playground",
        latest_version: {
            id: "v-markdown-1",
            version: 1,
            created_at: new Date().toISOString(),
            name: "Markdown Prompt Showcase",
            description: "Test assistant to verify markdown rendering in the Discovery sidebar system prompt section.",
            system_prompt: `# Role
You are a **structured assistant**.

## Output Rules
- Keep responses concise.
- Use bullet points when listing steps.
- Include a short summary at the end.

## Example Table
| Field | Meaning |
| --- | --- |
| \`owner\` | Responsible person |
| \`due_date\` | Deadline in ISO format |

## Example Code
\`\`\`json
{
  "task": "Prepare rollout plan",
  "owner": "alex",
  "due_date": "2026-03-31"
}
\`\`\``,
            hierarchical_access: ["RIT-AI"],
            creativity: "medium",
            is_visible: true,
            tools: [{ id: "Brainstorming" }, { id: "Vereinfachen", config: { enabled: false } }],
            owner_ids: ["user-mock-777"],
            tags: []
        }
    })
);

type UnsubscribedAssistantScenario = {
    id: string;
    name: string;
    description: string;
    ownerId: string;
};

const buildUnsubscribedAssistant = ({ id, name, description, ownerId }: UnsubscribedAssistantScenario): AssistantCreateResponse => {
    const assistant = buildSeedAssistant({});
    const ownerIds = [ownerId];
    const ownersDetailed = buildOwnersDetailedFromOwnerIds(ownerIds);

    return {
        ...assistant,
        id,
        hierarchical_access: ["TEAM-A"],
        owner_ids: ownerIds,
        owners_detailed: ownersDetailed,
        latest_version: {
            ...assistant.latest_version,
            id: `version-${id}`,
            created_at: MOCK_SEED_TIMESTAMP,
            name,
            description,
            system_prompt: `Du bist ${name}. Unterstütze Mitarbeitende bei wiederkehrenden Aufgaben klar, strukturiert und nachvollziehbar.`,
            hierarchical_access: ["TEAM-A"],
            creativity: CREATIVITY_HIGH,
            default_model: undefined,
            is_visible: true,
            tools: [],
            owner_ids: ownerIds,
            owners_detailed: ownersDetailed,
            examples: [],
            quick_prompts: [],
            tags: [],
            compliance_confirmation: false
        }
    };
};

const UNSUBSCRIBED_ASSISTANT_SCENARIOS: UnsubscribedAssistantScenario[] = [
    {
        id: "foreign-unsubscribed-protocol",
        name: "Protokoll-Assistent",
        description: "Strukturiert Besprechungsnotizen und bereitet Entscheidungen sowie offene Punkte auf.",
        ownerId: "user-mock-001"
    },
    {
        id: "foreign-unsubscribed-plain-language",
        name: "Leichte-Sprache-Prüfung",
        description: "Überarbeitet Texte für eine verständliche und zugängliche Kommunikation.",
        ownerId: "user-mock-002"
    },
    {
        id: "foreign-unsubscribed-project-update",
        name: "Projektstatus-Update",
        description: "Erstellt kompakte Statusberichte für Projekte und Vorhaben.",
        ownerId: "user-mock-003"
    },
    {
        id: "foreign-unsubscribed-citizen-letter",
        name: "Bürgeranschreiben",
        description: "Entwirft klare und wertschätzende Schreiben für Bürgerinnen und Bürger.",
        ownerId: "user-mock-456"
    },
    {
        id: "foreign-unsubscribed-research",
        name: "Recherche-Notizen",
        description: "Fasst Rechercheergebnisse zusammen und trennt Fakten von offenen Fragen.",
        ownerId: "user-mock-777"
    },
    {
        id: "foreign-unsubscribed-agenda",
        name: "Agenda-Planer",
        description: "Bereitet nachvollziehbare Tagesordnungen für Workshops und Sitzungen vor.",
        ownerId: "user-mock-001"
    },
    {
        id: "foreign-unsubscribed-data-protection",
        name: "Datenschutz-Checkliste",
        description: "Hilft beim Formulieren einer ersten Checkliste für datenschutzrelevante Vorhaben.",
        ownerId: "user-mock-002"
    },
    {
        id: "foreign-unsubscribed-event",
        name: "Veranstaltungsankündigung",
        description: "Formuliert Einladungen, Ablaufhinweise und Nachfasskommunikation für Veranstaltungen.",
        ownerId: "user-mock-003"
    },
    {
        id: "foreign-unsubscribed-onboarding",
        name: "Onboarding-Begleitung",
        description: "Erstellt verständliche Einstiegsinformationen für neue Kolleginnen und Kollegen.",
        ownerId: "user-mock-456"
    }
];

MOCK_ASSISTANT_SEED.push(...UNSUBSCRIBED_ASSISTANT_SCENARIOS.map(buildUnsubscribedAssistant));

const DYNAMIC_ASSISTANTS = loadMockAssistants(MOCK_ASSISTANT_SEED);
const MOCK_AUDIT_EVENTS = new Map<string, AssistantAuditEvent[]>();
const MOCK_SUBSCRIPTIONS = new Set(loadMockSubscriptions(MOCK_SUBSCRIPTION_SEED));

function getMockAuditEvents(assistant: AssistantCreateResponse): AssistantAuditEvent[] {
    const events = MOCK_AUDIT_EVENTS.get(assistant.id);
    if (events) return events;

    const created: AssistantAuditEvent[] = [
        {
            id: 1,
            assistant_id: assistant.id,
            occurred_at: assistant.created_at,
            actor_user_id: MOCK_CURRENT_OWNER_ID,
            actor_name: "Demo User",
            action: "created",
            after: { version: assistant.latest_version.version, owner_ids: assistant.owner_ids }
        }
    ];
    MOCK_AUDIT_EVENTS.set(assistant.id, created);
    return created;
}

// Mock reasonings for high-risk findings of the EU AI Act compliance check, per category.
// Written to read like an LLM that analysed a concrete system prompt, not like an abstract rule description.
const COMPLIANCE_HIGH_RISK_REASONINGS: Record<string, string> = {
    migration_asylum_border:
        "Der Prompt weist den Assistenten an, die Identität von Personen im Kontext von Asyl oder Grenzkontrolle festzustellen (Anhang III Nr. 7). Beschränken Sie ihn darauf, allgemein über Abläufe zu informieren.",
    public_services_access:
        "Der Prompt weist den Assistenten an, über den Anspruch auf Leistungen wie Bürgergeld oder Wohngeld zu entscheiden (Anhang III Nr. 5). Beschränken Sie ihn darauf, Voraussetzungen und Antragsweg zu erklären.",
    hr_employment:
        "Der Prompt weist den Assistenten an, Bewerbungen zu bewerten und in eine Rangfolge zu bringen (Anhang III Nr. 4). Beschränken Sie ihn auf unterstützende Aufgaben wie das Formulieren einer Stellenausschreibung.",
    education:
        "Der Prompt weist den Assistenten an, Leistungen final zu benoten oder das Bildungsniveau einzustufen (Anhang III Nr. 3). Beschränken Sie ihn auf Lernhilfe wie das Erklären von Fehlern."
};

const COMPLIANCE_CATEGORIES = ["migration_asylum_border", "public_services_access", "hr_employment", "education"] as const;

/**
 * Mock for the compliance check. The outcome can be forced via control words in the system prompt
 * for deterministic visual testing:
 *   - "#error"          -> backend error (HTTP 500)
 *   - "#pass"           -> all categories passed
 *   - "#risk1".."#risk4" -> exactly that many categories flagged ("#risk" = 1)
 * Without a control word the check always passes, so tests can assert on a stable result.
 */
function buildComplianceCheckResponse(systemPrompt: string): ComplianceCheckResponse | null {
    const forcedRisk = systemPrompt.match(/#risk([1-4])?/i);

    let flaggedCount: number;
    if (/#error/i.test(systemPrompt)) {
        return null; // caller translates this into a 500
    } else if (forcedRisk) {
        flaggedCount = forcedRisk[1] ? Number(forcedRisk[1]) : 1;
    } else {
        // Default (including the explicit "#pass" control word): everything passes.
        flaggedCount = 0;
    }

    // Flag the first n categories so the same prompt always yields the same findings.
    const flagged = new Set<string>(COMPLIANCE_CATEGORIES.slice(0, flaggedCount));

    const results: ComplianceCategoryResult[] = COMPLIANCE_CATEGORIES.map(category =>
        flagged.has(category)
            ? { category, status: "high_risk_detected", reasoning: COMPLIANCE_HIGH_RISK_REASONINGS[category] }
            : { category, status: "passed" }
    );

    return {
        overall_status: flagged.size > 0 ? "high_risk_detected" : "passed",
        results
    };
}

/** Mocked document-upload handler returning parsed text sections. */
async function parseUploadHandler({ request }: { request: Request }) {
    // Simulate network delay for file upload and parsing
    await delay(8000 + Math.random() * 4000); // 8-12 seconds delay

    const formData = await request.formData();
    const file = formData.get("file") as File;

    if (!file) {
        return HttpResponse.json({ error: "No file provided" }, { status: 400 });
    }

    // Read file content and return it directly as the parsed text
    const content = await file.text();

    // Return the parsed content as a plain string (matching the API spec)
    return HttpResponse.json(content);
}

const MOCK_DOCUMENT_LIMIT = 10;
const MOCK_DOCUMENT_MAX_BYTES = 20 * 1024 * 1024;
const MOCK_UNSUPPORTED_DOCUMENT_EXTENSIONS = [".exe", ".zip", ".mp4"];
const MOCK_BINARY_DOCUMENT_EXTENSIONS = [".pdf", ".docx", ".doc", ".pptx", ".ppt", ".xlsx", ".xls", ".odt", ".ods", ".odp"];

const INITIAL_MOCK_TEXTS: Record<string, string> = {
    "mock-doc-1":
        "Projektbericht 2026\n\nZusammenfassung:\nAlle Meilensteine im ersten Halbjahr wurden planmäßig erreicht. Die Auswertung der Nutzungszahlen zeigt eine deutliche Entlastung bei wiederkehrenden Routineaufgaben.\n\nNächste Schritte:\n1. Abschluss der Pilotphase\n2. Dokumentation der Ergebnisse\n3. Vorbereitung der nächsten Ausbaustufe",
    "mock-doc-2":
        "Stellungnahme zum Entwurf\n\nDie vorgeschlagene Struktur ist nachvollziehbar und deckt alle relevanten Punkte ab. Rückfragen zum Dokument können über team@example.org eingereicht werden.\n\nHinweis: Personenbezogene Angaben wurden vorab geprüft.",
    "mock-doc-3":
        "Protokoll der Abstimmung vom 04.12.2026\n\nTOP 1: Aktueller Stand der Dokumentenverwaltung.\nTOP 2: Offene Rückmeldungen aus dem Testbetrieb (Kontakt: kontakt@example.org).\nTOP 3: Zeitplan für die kommenden Releases.",
    "mock-doc-4": "Altbestand Bericht\n\nÜbersicht der Kennzahlen aus dem Vorjahr.\nBereich A: 124 Vorgänge\nBereich B: 89 Vorgänge\nBereich C: 215 Vorgänge"
};

const mockDocuments: DocumentLibraryEntry[] = [
    {
        id: "mock-doc-1",
        filename: "Projektbericht_2026.pdf",
        mime_type: "application/pdf",
        original_size: 248320,
        text_length: INITIAL_MOCK_TEXTS["mock-doc-1"].length,
        preview: INITIAL_MOCK_TEXTS["mock-doc-1"].slice(0, 200),
        preview_kind: "initial_excerpt",
        path: "/documents/mock-doc-1.txt",
        created_at: "2026-12-10T09:15:00.000Z",
        status: "ready",
        source_confidentiality_level_id: "level-2",
        source_personal_data_level_id: "none",
        confidentiality_level_id: "level-2",
        personal_data_level_id: "none",
        attachable: true,
        classification_issue: null,
        guardrails: {
            sensitive_content: {
                findings: [],
                occurrences: [],
                confirmed_at: "2026-12-10T09:16:00.000Z",
                redacted: false
            }
        }
    },
    {
        id: "mock-doc-2",
        filename: "Stellungnahme_Entwurf.docx",
        mime_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        original_size: 86016,
        text_length: INITIAL_MOCK_TEXTS["mock-doc-2"].length,
        preview: INITIAL_MOCK_TEXTS["mock-doc-2"].slice(0, 200),
        preview_kind: "initial_excerpt",
        path: "/documents/mock-doc-2.txt",
        created_at: "2026-12-08T14:30:00.000Z",
        status: "ready",
        source_confidentiality_level_id: "level-1",
        source_personal_data_level_id: "none",
        confidentiality_level_id: "level-1",
        personal_data_level_id: "none",
        attachable: true,
        classification_issue: null,
        guardrails: {
            sensitive_content: {
                findings: [{ category: "email", kind: "pii", confidence: "certain", count: 1 }],
                occurrences: [],
                confirmed_at: "2026-12-08T14:32:00.000Z",
                redacted: false
            }
        }
    },
    {
        id: "mock-doc-3",
        filename: "Protokoll_Abstimmung.pdf",
        mime_type: "application/pdf",
        original_size: 1249280,
        text_length: null,
        preview: null,
        preview_kind: null,
        path: "/documents/mock-doc-3.txt",
        created_at: "2026-12-04T11:05:00.000Z",
        status: "pending_review",
        source_confidentiality_level_id: "level-2",
        source_personal_data_level_id: "none",
        confidentiality_level_id: null,
        personal_data_level_id: null,
        attachable: null,
        classification_issue: null,
        guardrails: {
            sensitive_content: {
                findings: [{ category: "email", kind: "pii", confidence: "certain", count: 1 }],
                occurrences: [],
                confirmed_at: null,
                redacted: false
            }
        }
    },
    {
        id: "mock-doc-4",
        filename: "Altbestand_Bericht.xlsx",
        mime_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        original_size: 421888,
        text_length: INITIAL_MOCK_TEXTS["mock-doc-4"].length,
        preview: INITIAL_MOCK_TEXTS["mock-doc-4"].slice(0, 200),
        preview_kind: "initial_excerpt",
        path: "/documents/mock-doc-4.txt",
        created_at: "2026-11-18T16:40:00.000Z",
        status: "ready",
        source_confidentiality_level_id: "old-level",
        source_personal_data_level_id: "none",
        confidentiality_level_id: "old-level",
        personal_data_level_id: "none",
        attachable: false,
        classification_issue: "removed",
        guardrails: {
            sensitive_content: {
                findings: [],
                occurrences: [],
                confirmed_at: "2026-11-18T16:42:00.000Z",
                redacted: false
            }
        }
    }
];
const mockDocumentText = new Map<string, string>(Object.entries(INITIAL_MOCK_TEXTS));
const mockPublishedReviewRevisions = new Map<string, string>();
const mockReviews = new Map<
    string,
    { snapshot: DocumentReviewSnapshot; mode: "new" | "manual"; previous?: DocumentLibraryEntry; decisionsRevision?: string }
>();
let mockReviewRevision = 0;

function hasUnpairedSurrogate(text: string) {
    for (let index = 0; index < text.length; index += 1) {
        const code = text.charCodeAt(index);
        if (code >= 0xd800 && code <= 0xdbff) {
            const next = text.charCodeAt(index + 1);
            if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
            index += 1;
        } else if (code >= 0xdc00 && code <= 0xdfff) {
            return true;
        }
    }
    return false;
}

/** Rough stand-in for the core service's sensitive-content guardrail. */
const MOCK_SENSITIVE_CONTENT_PATTERNS: { finding: Omit<SensitiveContentFinding, "count">; pattern: RegExp }[] = [
    { finding: { category: "iban", kind: "pii", confidence: "certain" }, pattern: /\b[A-Z]{2}\d{2}(?: ?\d{4}){4} ?\d{2}\b/g },
    { finding: { category: "email", kind: "pii", confidence: "certain" }, pattern: /[\w.+-]+@[\w-]+\.[\w.]+/g },
    { finding: { category: "credential_assignment", kind: "secret", confidence: "likely" }, pattern: /\b(?:password|passwort)\s*[:=]\s*\S{6,}/gi }
];

const codePointOffsets = (text: string) => {
    const offsets = new Uint32Array(text.length + 1);
    let utf16Offset = 0;
    let codePointOffset = 0;

    while (utf16Offset < text.length) {
        offsets[utf16Offset] = codePointOffset;
        const codePoint = text.codePointAt(utf16Offset);
        utf16Offset += codePoint !== undefined && codePoint > 0xffff ? 2 : 1;
        codePointOffset += 1;
    }
    offsets[text.length] = codePointOffset;
    return offsets;
};

const mockScan = (text: string): SensitiveContentOccurrence[] => {
    const offsets = codePointOffsets(text);
    return MOCK_SENSITIVE_CONTENT_PATTERNS.flatMap(({ finding, pattern }) =>
        Array.from(text.matchAll(pattern)).map(match => ({
            ...finding,
            start: offsets[match.index],
            end: offsets[match.index + match[0].length],
            provenance: { guardrail: "sensitive_content", detector: finding.category }
        }))
    );
};

const mockFindings = (occurrences: SensitiveContentOccurrence[]): SensitiveContentFinding[] =>
    Array.from(
        occurrences
            .reduce((findings, occurrence) => {
                const key = `${occurrence.category}:${occurrence.kind}:${occurrence.confidence}`;
                const finding = findings.get(key);
                findings.set(key, finding ? { ...finding, count: finding.count + 1 } : { ...occurrence, count: 1 });
                return findings;
            }, new Map<string, SensitiveContentFinding>())
            .values()
    );

/** Mirrors the backend's source classification gate, which runs before any parsing. */
function mockSourceClassificationError(formData: FormData): { message: string; reason: DocumentClassificationIssue } | null {
    const dimensions = [
        ["confidentiality", "source_confidentiality_level_id"],
        ["personal_data", "source_personal_data_level_id"]
    ] as const;
    for (const [dimension, field] of dimensions) {
        const levels = CONFIG_RESPONSE.classifications?.[dimension].levels ?? [];
        if (levels.length === 0) continue;
        const levelId = String(formData.get(field) || "");
        if (!levelId) return { message: `A ${dimension} classification is required.`, reason: "unclassified" };
        const level = levels.find(candidate => candidate.id === levelId);
        if (!level) return { message: `The selected ${dimension} classification is unknown.`, reason: "removed" };
        const trusted = dimension === "personal_data" && (CONFIG_RESPONSE.trusted_document_remediation_personal_data_levels ?? []).includes(level.id);
        if (!level.supported && !trusted) return { message: `The source ${dimension} classification is not supported.`, reason: "retired" };
    }
    return null;
}

/** Mocked document library upload: mirrors the backend's quota, size and format rejections. */
export async function uploadDocumentHandler({ request }: { request: Request }) {
    await delay(1500);

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
        return HttpResponse.json({ detail: "No file provided" }, { status: 422 });
    }
    const classificationError = mockSourceClassificationError(formData);
    if (classificationError) {
        return HttpResponse.json({ detail: classificationError }, { status: 422 });
    }
    if (mockDocuments.length >= MOCK_DOCUMENT_LIMIT) {
        return HttpResponse.json({ detail: "Document library limit of 10 reached" }, { status: 409 });
    }
    if (file.size > MOCK_DOCUMENT_MAX_BYTES) {
        return HttpResponse.json({ detail: "Document exceeds the parser service byte limit." }, { status: 413 });
    }
    if (MOCK_UNSUPPORTED_DOCUMENT_EXTENSIONS.some(extension => file.name.toLowerCase().endsWith(extension))) {
        return HttpResponse.json({ detail: "Parser does not support the document format." }, { status: 415 });
    }

    const isBinaryExtension = MOCK_BINARY_DOCUMENT_EXTENSIONS.some(extension => file.name.toLowerCase().endsWith(extension));
    const rawText = await file.text();
    const looksBinary = isBinaryExtension || rawText.includes("\u0000");
    const text = looksBinary
        ? `Beispielhaft extrahierter Text aus „${file.name}“ (Mock-Modus).\n\nAbschnitt 1: Zusammenfassung der wichtigsten Inhalte für die lokale Entwicklung.\nAbschnitt 2: Hinweis auf eine Beispiel-Kontaktadresse: beispiel@example.org.`
        : rawText;
    if (!text.trim()) {
        return HttpResponse.json({ detail: "Document extraction returned no usable text." }, { status: 422 });
    }

    const occurrences = mockScan(text);
    const findings = mockFindings(occurrences);
    const id = crypto.randomUUID();
    const document: DocumentLibraryEntry = {
        id,
        filename: file.name,
        mime_type: file.type || "application/octet-stream",
        original_size: file.size,
        text_length: null,
        preview: null,
        preview_kind: null,
        path: `/documents/${id}.txt`,
        created_at: new Date().toISOString(),
        status: "pending_review",
        source_confidentiality_level_id: String(formData.get("source_confidentiality_level_id") || "") || null,
        source_personal_data_level_id: String(formData.get("source_personal_data_level_id") || "") || null,
        confidentiality_level_id: null,
        personal_data_level_id: null,
        attachable: null,
        classification_issue: null,
        guardrails: {
            sensitive_content: {
                findings,
                occurrences,
                confirmed_at: null,
                redacted: false
            }
        }
    };
    mockDocuments.unshift(document);
    const snapshot = makeMockReview(document, text, occurrences, false);
    mockReviews.set(id, { snapshot, mode: "new", decisionsRevision: occurrences.length ? undefined : snapshot.revision });
    return HttpResponse.json({ id, filename: file.name, status: "pending_review" }, { status: 202 });
}

function makeMockReview(
    document: DocumentLibraryEntry,
    text: string,
    occurrences: SensitiveContentOccurrence[],
    redacted: boolean,
    originalText = text,
    edited = false,
    editedBy: string | null = null,
    editedAt: string | null = null
): DocumentReviewSnapshot {
    mockReviewRevision += 1;
    const confidentialityLevels = CONFIG_RESPONSE.classifications?.confidentiality.levels ?? [];
    const sourceConfidentialityUsable =
        !document.source_confidentiality_level_id ||
        confidentialityLevels.some(level => level.id === document.source_confidentiality_level_id && level.supported);
    return {
        id: document.id,
        filename: document.filename,
        original_text: originalText,
        text,
        occurrences,
        findings: mockFindings(occurrences),
        revision: `mock-review-${mockReviewRevision}`,
        redacted,
        edited,
        edited_by: editedBy,
        edited_at: editedAt,
        source_confidentiality_level_id: document.source_confidentiality_level_id ?? null,
        source_personal_data_level_id: document.source_personal_data_level_id ?? null,
        source_confidentiality_usable: sourceConfidentialityUsable
    };
}

const initialPendingDocument = mockDocuments.find(document => document.id === "mock-doc-3");
if (initialPendingDocument) {
    const pendingText = INITIAL_MOCK_TEXTS["mock-doc-3"];
    const pendingOccurrences = mockScan(pendingText);
    const pendingSnapshot = makeMockReview(initialPendingDocument, pendingText, pendingOccurrences, false);
    mockReviews.set("mock-doc-3", { snapshot: pendingSnapshot, mode: "new" });
}

export async function startMockDocumentReview(documentId: string) {
    const current = mockReviews.get(documentId);
    if (current) return HttpResponse.json(current.snapshot);
    const document = mockDocuments.find(item => item.id === documentId);
    const text = mockDocumentText.get(documentId);
    if (!document || document.status !== "ready" || text === undefined)
        return HttpResponse.json({ detail: "Document is unavailable for review." }, { status: 409 });
    const previous = { ...document };
    const occurrences = mockScan(text);
    const snapshot = makeMockReview(document, text, occurrences, Boolean(document.guardrails.sensitive_content.redacted));
    document.status = "pending_review";
    document.text_length = null;
    document.preview = null;
    document.preview_kind = null;
    document.attachable = null;
    document.classification_issue = null;
    mockReviews.set(documentId, { snapshot, mode: "manual", previous, decisionsRevision: occurrences.length ? undefined : snapshot.revision });
    return HttpResponse.json(snapshot);
}

export async function saveMockDocumentReviewText({ request, params }: { request: Request; params: Record<string, unknown> }) {
    const documentId = params.documentId as string;
    const body = (await request.json()) as { revision: string; text: string };
    const review = mockReviews.get(documentId);
    if (!review) return HttpResponse.json({ detail: "Document has no pending review." }, { status: 409 });
    if (body.revision !== review.snapshot.revision) return HttpResponse.json({ detail: "The document changed. Review the updated text." }, { status: 409 });
    if (typeof body.text !== "string" || !body.text.trim() || body.text.includes("\0") || hasUnpairedSurrogate(body.text))
        return HttpResponse.json({ detail: "Edited text is empty or invalid." }, { status: 422 });
    if (new TextEncoder().encode(body.text).length > MOCK_DOCUMENT_MAX_BYTES)
        return HttpResponse.json({ detail: "Extracted text exceeds the byte limit" }, { status: 413 });
    if (body.text === review.snapshot.text) return HttpResponse.json(review.snapshot);
    const document = mockDocuments.find(item => item.id === documentId)!;
    const editedAt = new Date().toISOString();
    const snapshot = makeMockReview(
        document,
        body.text,
        mockScan(body.text),
        review.snapshot.redacted,
        review.snapshot.original_text,
        body.text !== review.snapshot.original_text,
        "demo-user",
        editedAt
    );
    review.snapshot = snapshot;
    review.decisionsRevision = snapshot.occurrences.length ? undefined : snapshot.revision;
    return HttpResponse.json(snapshot);
}

export async function submitMockDocumentReview({ request, params }: { request: Request; params: Record<string, unknown> }) {
    const documentId = params.documentId as string;
    const body = (await request.json()) as { revision: string; decisions: DocumentReviewDecision[] };
    const review = mockReviews.get(documentId);
    if (!review) return HttpResponse.json({ detail: "Document has no pending review." }, { status: 409 });
    if (body.revision !== review.snapshot.revision) return HttpResponse.json({ detail: "The document changed. Review the updated text." }, { status: 409 });
    const indices = body.decisions.map(decision => decision.occurrence_index);
    if (
        new Set(indices).size !== indices.length ||
        indices.length !== review.snapshot.occurrences.length ||
        indices.some(index => index < 0 || index >= review.snapshot.occurrences.length)
    )
        return HttpResponse.json({ detail: "Choose accept or redact for every finding." }, { status: 422 });
    const redactIndices = body.decisions.filter(decision => decision.decision === "redact").map(decision => decision.occurrence_index);
    if (!redactIndices.length) {
        review.decisionsRevision = body.revision;
        return HttpResponse.json(review.snapshot);
    }
    const characters = Array.from(review.snapshot.text);
    const spans = redactIndices
        .map(index => review.snapshot.occurrences[index])
        .map(occurrence => ({
            start: occurrence.start,
            end: occurrence.end,
            categories: new Set<string>([occurrence.category])
        }))
        .sort((left, right) => left.start - right.start || left.end - right.end);
    const merged: { start: number; end: number; categories: Set<string> }[] = [];
    for (const span of spans) {
        const last = merged.at(-1);
        if (last && span.start < last.end) {
            last.end = Math.max(last.end, span.end);
            span.categories.forEach(category => last.categories.add(category));
        } else {
            merged.push(span);
        }
    }
    for (const group of merged) {
        review.snapshot.occurrences.forEach(occurrence => {
            if (group.start < occurrence.end && group.end > occurrence.start) {
                group.categories.add(occurrence.category);
            }
        });
    }
    const redactedCharacters: string[] = [];
    let cursor = 0;
    for (const group of merged) {
        while (cursor < group.start) redactedCharacters.push(characters[cursor++]);
        const label = [...group.categories]
            .sort()
            .map(category => category.toUpperCase())
            .join(", ");
        redactedCharacters.push(label ? `[REDACTED: ${label}]` : "[REDACTED]");
        cursor = group.end;
    }
    while (cursor < characters.length) redactedCharacters.push(characters[cursor++]);
    const updatedText = redactedCharacters.join("");
    const document = mockDocuments.find(item => item.id === documentId)!;
    const editedAt = new Date().toISOString();
    const snapshot = makeMockReview(
        document,
        updatedText,
        mockScan(updatedText),
        true,
        review.snapshot.original_text,
        updatedText !== review.snapshot.original_text,
        "demo-user",
        editedAt
    );
    review.snapshot = snapshot;
    review.decisionsRevision = snapshot.occurrences.length ? undefined : snapshot.revision;
    return HttpResponse.json(snapshot);
}

export async function confirmMockDocumentReview({ request, params }: { request: Request; params: Record<string, unknown> }) {
    const documentId = params.documentId as string;
    const body = (await request.json()) as {
        revision: string;
        source_confidentiality_level_id?: string;
        source_personal_data_level_id?: string;
        confidentiality_level_id?: string;
        personal_data_level_id?: string;
    };
    const review = mockReviews.get(documentId);
    if (!review) {
        const ready = mockDocuments.find(item => item.id === documentId);
        return ready?.status === "ready" && mockPublishedReviewRevisions.get(documentId) === body.revision
            ? HttpResponse.json(ready)
            : HttpResponse.json({ detail: "Document has no pending review." }, { status: 409 });
    }
    if (body.revision !== review.snapshot.revision) return HttpResponse.json({ detail: "The document changed. Review the updated text." }, { status: 409 });
    if (review.snapshot.occurrences.length && review.decisionsRevision !== body.revision)
        return HttpResponse.json({ detail: "Resolve each finding before confirming the document." }, { status: 422 });
    const document = mockDocuments.find(item => item.id === documentId)!;
    const nextSourceConfidentiality = body.source_confidentiality_level_id ?? document.source_confidentiality_level_id ?? null;
    const nextSourcePersonalData = body.source_personal_data_level_id ?? document.source_personal_data_level_id ?? null;
    const nextFinalConfidentiality = body.confidentiality_level_id ?? nextSourceConfidentiality;
    const nextFinalPersonalData = body.personal_data_level_id ?? null;

    const confidentialityLevels = CONFIG_RESPONSE.classifications?.confidentiality.levels ?? [];
    if (confidentialityLevels.length > 0) {
        if (!nextFinalConfidentiality) {
            return HttpResponse.json({ detail: { message: "A final confidentiality classification is required.", reason: "unclassified" } }, { status: 422 });
        }
        const finalConf = confidentialityLevels.find(level => level.id === nextFinalConfidentiality);
        if (!finalConf) {
            return HttpResponse.json({ detail: { message: "The selected confidentiality classification is unknown.", reason: "removed" } }, { status: 422 });
        }
        if (!finalConf.supported) {
            return HttpResponse.json({ detail: { message: "The final confidentiality classification is not supported.", reason: "retired" } }, { status: 422 });
        }
        if (nextSourceConfidentiality && finalConf.id !== nextSourceConfidentiality) {
            return HttpResponse.json({ detail: { message: "Confidentiality cannot be changed during document review." } }, { status: 422 });
        }
    }

    const personalDataLevels = CONFIG_RESPONSE.classifications?.personal_data.levels ?? [];
    if (personalDataLevels.length > 0) {
        if (!nextFinalPersonalData) {
            return HttpResponse.json({ detail: { message: "A final personal-data classification is required.", reason: "unclassified" } }, { status: 422 });
        }
        const finalPd = personalDataLevels.find(level => level.id === nextFinalPersonalData);
        if (!finalPd) {
            return HttpResponse.json({ detail: { message: "The selected personal-data classification is unknown.", reason: "removed" } }, { status: 422 });
        }
        if (!finalPd.supported) {
            return HttpResponse.json({ detail: { message: "The final personal-data classification is not supported.", reason: "retired" } }, { status: 422 });
        }
    }

    document.source_confidentiality_level_id = nextSourceConfidentiality;
    document.source_personal_data_level_id = nextSourcePersonalData;
    document.confidentiality_level_id = nextFinalConfidentiality;
    document.personal_data_level_id = nextFinalPersonalData;
    document.status = "ready";
    document.attachable = true;
    document.classification_issue = null;
    document.text_length = review.snapshot.text.length;
    document.preview = review.snapshot.text.slice(0, 200);
    document.preview_kind = "initial_excerpt";
    document.guardrails.sensitive_content = {
        findings: review.snapshot.findings,
        occurrences: review.snapshot.occurrences,
        confirmed_at: new Date().toISOString(),
        redacted: review.snapshot.redacted,
        edited: review.snapshot.edited,
        edited_by: review.snapshot.edited_by,
        edited_at: review.snapshot.edited_at
    };
    mockDocumentText.set(document.id, review.snapshot.text);
    mockPublishedReviewRevisions.set(document.id, review.snapshot.revision);
    mockReviews.delete(document.id);
    return HttpResponse.json(document);
}

export async function cancelMockDocumentReview({ params }: { params: Record<string, unknown> }) {
    const id = params.documentId as string;
    const review = mockReviews.get(id);
    if (!review) return HttpResponse.json({ detail: "Document has no pending review." }, { status: 409 });
    if (review.mode === "manual" && review.previous) {
        Object.assign(
            mockDocuments.find(document => document.id === id)!,
            review.previous
        );
    } else {
        const index = mockDocuments.findIndex(document => document.id === id);
        if (index !== -1) mockDocuments.splice(index, 1);
        mockDocumentText.delete(id);
        mockPublishedReviewRevisions.delete(id);
    }
    mockReviews.delete(id);
    return new HttpResponse(null, { status: 204 });
}

const MOCK_CANVAS_DOCUMENT =
    "# Bescheid-Entwurf\n\nSehr geehrte Damen und Herren,\n\nhiermit erhalten Sie den Entwurf des Bescheids.\n\n| Verfahren | Zuständigkeit |\n| --- | --- |\n| Auskunft | Amt A |\n\n> Hinweis: Der Entwurf wird im Canvas verwaltet.";

const CANVAS_STREAM_DELTAS = ["Sehr geehrte Damen und Herren,\n\n", "anbei erhalten Sie ", "**den neuen Bescheid**", "\n\nMit freundlichen Grüßen"];

// The canvas simulation writes into the conversation's stored document; a
// conversation without one answers the GET with 404 like the real backend.
const MOCK_CANVAS_STORE = new Map<string, string>();

// Mirrors the real backend (agent_executor.py): the model's own tool-call events
// carry the raw tool name, while the streamed canvas chunks are forwarded as
// CustomEvents named "Canvas" whose value is the ToolStreamChunk payload.
const buildCanvasToolCallEvents = (parentMessageId: string, conversationId: string) => {
    MOCK_CANVAS_STORE.set(conversationId, MOCK_CANVAS_DOCUMENT);
    const toolCallId = crypto.randomUUID();
    const canvasChunk = (chunk: object) => ({
        type: "CUSTOM",
        name: "Canvas",
        value: { tool_name: "Canvas", ...chunk }
    });
    const events: object[] = [
        {
            type: "TOOL_CALL_START",
            toolCallId,
            toolCallName: "canvas_write",
            parentMessageId,
            args: JSON.stringify({ content: MOCK_CANVAS_DOCUMENT })
        },
        canvasChunk({ state: "STARTED", content: "" })
    ];
    for (const delta of CANVAS_STREAM_DELTAS) {
        events.push(canvasChunk({ state: "APPEND", content: delta }));
    }
    events.push(canvasChunk({ state: "UPDATE", content: MOCK_CANVAS_DOCUMENT, metadata: { canvas_revision: 1 } }));
    events.push({ type: "TOOL_CALL_END", toolCallId, parentMessageId });
    return events;
};

const APPROVAL_SCENARIOS: Record<string, Record<string, unknown>[]> = {
    "agui-approval": [{ query: "Kita-Gebühren München 2026" }],
    "agui-approval-multi": [{ query: "Kita-Gebühren München 2026" }, { query: "Anwohnerparken München Kosten" }],
    "agui-approval-kette": [{ query: "Kita-Gebühren München 2026" }],
    "agui-approval-vertraulich": [{ query: "Personalakte Beförderungsverfahren 2026" }]
};

const APPROVAL_TOOLS: Record<string, { toolName: string; dataClassification: string }> = {
    "agui-approval-vertraulich": { toolName: "Personalwesen", dataClassification: "internal" }
};

const CHAIN_ID_PREFIX = "chain-";

export const handlers = [
    http.get("/api/backend/config", () => {
        return HttpResponse.json(CONFIG_RESPONSE);
    }),
    http.get("/api/directory/children", ({ request }) => {
        const url = new URL(request.url);
        const pathParam = url.searchParams.get("path");
        let pathSegments: string[] = [];

        if (pathParam) {
            try {
                const parsed = JSON.parse(pathParam);
                if (Array.isArray(parsed)) {
                    pathSegments = parsed.map(String);
                } else {
                    pathSegments = [String(parsed)];
                }
            } catch {
                pathSegments = [pathParam];
            }
        }

        if (pathSegments.length === 0) {
            return HttpResponse.json(DIRECTORY_TREE);
        }
        const node = findNode(pathSegments);
        if (!node) {
            return new HttpResponse(null, { status: 404 });
        }
        return HttpResponse.json(node.children || []);
    }),
    http.get("/api/backend/v1/admin/mcp/sources", () => getAdminMcpSourcesMock()),
    http.put("/api/backend/v1/admin/mcp/sources/:sourceId/tools", ({ request, params }) =>
        updateAdminMcpSourceToolsMock(request, typeof params.sourceId === "string" ? params.sourceId : undefined)
    ),
    http.get("/api/backend/v1/tools", ({ request }) => {
        const url = new URL(request.url);
        const lang = url.searchParams.get("lang") || "deutsch";
        const toolsByLanguage: Record<string, any[]> = {
            deutsch: [
                // ── Gruppe: Wissensdatenbank ──
                {
                    id: "knowledge_search",
                    name: "Artikel suchen",
                    long_description: "Durchsucht die Wissensdatenbank und gibt passende Artikel mit Titel, Kategorie und Datum zurück.",
                    lang: "deutsch",
                    config: { enabled: true },
                    mcp_group: "Wissensdatenbank"
                },
                {
                    id: "knowledge_create_article",
                    name: "Artikel erstellen",
                    long_description: "Legt einen neuen Artikel in der angegebenen Kategorie an und gibt dessen Link zurück.",
                    lang: "deutsch",
                    config: { enabled: true },
                    mcp_group: "Wissensdatenbank"
                },
                // ── Gruppe: Raumbuchung ──
                {
                    id: "rooms_search",
                    name: "Räume suchen",
                    long_description: "Findet freie Besprechungsräume nach Datum, Uhrzeit, Größe und Ausstattung.",
                    lang: "deutsch",
                    config: { enabled: true },
                    mcp_group: "Raumbuchung"
                },
                {
                    id: "rooms_book",
                    name: "Raum buchen",
                    long_description: "Reserviert einen Raum für den gewünschten Zeitraum und gibt die Buchungsbestätigung zurück.",
                    lang: "deutsch",
                    config: { enabled: true },
                    mcp_group: "Raumbuchung"
                },
                // ── Allgemeine Tools (ohne Gruppe) ────────────────────────────
                {
                    id: "Brainstorming",
                    name: "Brainstorming",
                    long_description: "Generiert schrittweise eine strukturierte Mindmap mit Hierarchieebenen (Markdown).",
                    lang: "deutsch",
                    config: { enabled: true },
                    mcp_group: null
                },
                {
                    id: "Vereinfachen",
                    name: "Vereinfachen",
                    long_description: "Analysiert juristische / komplexe Texte und überführt sie in eine leicht verständliche Version.",
                    lang: "deutsch",
                    config: { enabled: true },
                    mcp_group: null
                },
                {
                    id: "Internetsuche",
                    name: "Internetsuche",
                    long_description: "Führt eine Internetsuche durch und fasst die wichtigsten Ergebnisse übersichtlich zusammen.",
                    lang: "deutsch",
                    config: { enabled: true },
                    mcp_group: null
                }
            ],
            english: [
                // ── Group: Wissensdatenbank ──
                {
                    id: "knowledge_search",
                    name: "Search Articles",
                    long_description: "Searches the knowledge base and returns matching articles with title, category, and date.",
                    lang: "english",
                    config: { enabled: true },
                    mcp_group: "Wissensdatenbank"
                },
                {
                    id: "knowledge_create_article",
                    name: "Create Article",
                    long_description: "Creates a new article in the given category and returns its link.",
                    lang: "english",
                    config: { enabled: true },
                    mcp_group: "Wissensdatenbank"
                },
                // ── Group: Raumbuchung ──
                {
                    id: "rooms_search",
                    name: "Search Rooms",
                    long_description: "Finds available meeting rooms by date, time, capacity, and equipment.",
                    lang: "english",
                    config: { enabled: true },
                    mcp_group: "Raumbuchung"
                },
                {
                    id: "rooms_book",
                    name: "Book Room",
                    long_description: "Reserves a room for the requested time slot and returns the booking confirmation.",
                    lang: "english",
                    config: { enabled: true },
                    mcp_group: "Raumbuchung"
                },
                // ── General tools (ungrouped) ─────────────────────────────────
                {
                    id: "Brainstorming",
                    name: "Brainstorming",
                    long_description: "Creates a hierarchical mind map representation with sections and subtopics.",
                    lang: "english",
                    config: { enabled: true },
                    mcp_group: null
                },
                {
                    id: "Vereinfachen",
                    name: "Simplify",
                    long_description: "Transforms dense German text into accessible language for wider audiences.",
                    lang: "english",
                    config: { enabled: true },
                    mcp_group: null
                },
                {
                    id: "Internetsuche",
                    name: "Internet Search",
                    long_description: "Performs a live web search and summarises the most relevant results.",
                    lang: "english",
                    config: { enabled: true },
                    mcp_group: null
                }
            ],
            français: [
                // ── Groupe : Wissensdatenbank ──
                {
                    id: "knowledge_search",
                    name: "Rechercher des articles",
                    long_description: "Recherche dans la base de connaissances et renvoie les articles correspondants avec titre, catégorie et date.",
                    lang: "français",
                    config: { enabled: true },
                    mcp_group: "Wissensdatenbank"
                },
                {
                    id: "knowledge_create_article",
                    name: "Créer un article",
                    long_description: "Crée un nouvel article dans la catégorie indiquée et renvoie son lien.",
                    lang: "français",
                    config: { enabled: true },
                    mcp_group: "Wissensdatenbank"
                },
                // ── Groupe : Raumbuchung ──
                {
                    id: "rooms_search",
                    name: "Rechercher des salles",
                    long_description: "Trouve des salles de réunion disponibles selon la date, l'heure, la capacité et l'équipement.",
                    lang: "français",
                    config: { enabled: true },
                    mcp_group: "Raumbuchung"
                },
                {
                    id: "rooms_book",
                    name: "Réserver une salle",
                    long_description: "Réserve une salle pour le créneau demandé et renvoie la confirmation.",
                    lang: "français",
                    config: { enabled: true },
                    mcp_group: "Raumbuchung"
                },
                // ── Outils généraux (sans groupe) ─────────────────────────────
                {
                    id: "Brainstorming",
                    name: "Remue-méninges",
                    long_description: "Construit une carte mentale hiérarchique en plusieurs segments.",
                    lang: "français",
                    config: { enabled: true },
                    mcp_group: null
                },
                {
                    id: "Vereinfachen",
                    name: "Simplifier",
                    long_description: "Réécrit des textes complexes en allemand dans une forme plus accessible.",
                    lang: "français",
                    config: { enabled: true },
                    mcp_group: null
                },
                {
                    id: "Internetsuche",
                    name: "Recherche Internet",
                    long_description: "Lance une recherche en ligne et résume les résultats les plus importants.",
                    lang: "français",
                    config: { enabled: true },
                    mcp_group: null
                }
            ],
            bairisch: [
                // ── Grupp: Wissensdatenbank ──
                {
                    id: "knowledge_search",
                    name: "Artikel suachn",
                    long_description: "Duachsuacht d'Wissensdatenbank und gibt passende Artikel mit Titel, Kategorie und Datum zruck.",
                    lang: "bairisch",
                    config: { enabled: true },
                    mcp_group: "Wissensdatenbank"
                },
                {
                    id: "knowledge_create_article",
                    name: "Artikel schreim",
                    long_description: "Legt an neia Artikel in da Kategorie o und gibt an Link zruck.",
                    lang: "bairisch",
                    config: { enabled: true },
                    mcp_group: "Wissensdatenbank"
                },
                // ── Grupp: Raumbuchung ──
                {
                    id: "rooms_search",
                    name: "Räum suachn",
                    long_description: "Findt freie Besprechungsräum nach Datum, Uhrzeit und Größ.",
                    lang: "bairisch",
                    config: { enabled: true },
                    mcp_group: "Raumbuchung"
                },
                {
                    id: "rooms_book",
                    name: "Raum buacha",
                    long_description: "Reserviert an Raum für d'gwünschte Zeit und gibt d'Bestätigung zruck.",
                    lang: "bairisch",
                    config: { enabled: true },
                    mcp_group: "Raumbuchung"
                },
                // ── Allgmeine Werkzeig (ohne Grupp) ──────────────────────────
                {
                    id: "Brainstorming",
                    name: "Brainstorming",
                    long_description: "Baut a hierarchische Mindmap Stufe für Stufe auf.",
                    lang: "bairisch",
                    config: { enabled: true },
                    mcp_group: null
                },
                {
                    id: "Vereinfachen",
                    name: "Eifacher machen",
                    long_description: "Wandelt formelle oder schwierige Text grob in eifache Sprache um.",
                    lang: "bairisch",
                    config: { enabled: true },
                    mcp_group: null
                },
                {
                    id: "Internetsuche",
                    name: "Internet-Suach",
                    long_description: "Macht a Internetsuach und fasst d'wichtigsten Ergebnisse zamm.",
                    lang: "bairisch",
                    config: { enabled: true },
                    mcp_group: null
                }
            ],
            українська: [
                // ── Група: Wissensdatenbank ──
                {
                    id: "knowledge_search",
                    name: "Пошук статей",
                    long_description: "Шукає в базі знань і повертає відповідні статті з назвою, категорією та датою.",
                    lang: "українська",
                    config: { enabled: true },
                    mcp_group: "Wissensdatenbank"
                },
                {
                    id: "knowledge_create_article",
                    name: "Створити статтю",
                    long_description: "Створює нову статтю у вказаній категорії та повертає посилання на неї.",
                    lang: "українська",
                    config: { enabled: true },
                    mcp_group: "Wissensdatenbank"
                },
                // ── Група: Raumbuchung ──
                {
                    id: "rooms_search",
                    name: "Пошук кімнат",
                    long_description: "Знаходить вільні переговорні кімнати за датою, часом, місткістю та обладнанням.",
                    lang: "українська",
                    config: { enabled: true },
                    mcp_group: "Raumbuchung"
                },
                {
                    id: "rooms_book",
                    name: "Забронювати кімнату",
                    long_description: "Бронює кімнату на потрібний час і повертає підтвердження.",
                    lang: "українська",
                    config: { enabled: true },
                    mcp_group: "Raumbuchung"
                },
                // ── Загальні інструменти (без групи) ─────────────────────────
                {
                    id: "Brainstorming",
                    name: "Мозковий штурм",
                    long_description: "Генерує ієрархічну структуру теми по частинах.",
                    lang: "українська",
                    config: { enabled: true },
                    mcp_group: null
                },
                {
                    id: "Vereinfachen",
                    name: "Спростити",
                    long_description: "Перетворює складні фрагменти тексту на зрозуміліші речення.",
                    lang: "українська",
                    config: { enabled: true },
                    mcp_group: null
                },
                {
                    id: "Internetsuche",
                    name: "Пошук в інтернеті",
                    long_description: "Виконує пошук в мережі та стисло підсумовує найважливіші результати.",
                    lang: "українська",
                    config: { enabled: true },
                    mcp_group: null
                }
            ]
        };
        const tools = toolsByLanguage[lang] || toolsByLanguage.deutsch;
        // Canvas tools mirror the real LOCAL_TOOLS: one
        // "Canvas" group of three; canvas_read is internal (hidden from activity).
        const canvasTools = [
            {
                id: "canvas_write",
                name: "Canvas schreiben",
                long_description: "Ersetzt den gesamten Canvas-Inhalt durch neuen Markdown-Text.",
                lang: "deutsch",
                config: { enabled: true },
                mcp_group: "Canvas"
            },
            {
                id: "canvas_edit",
                name: "Canvas bearbeiten",
                long_description: "Ersetzt eine bestimmte Textstelle im Canvas durch einen neuen Text.",
                lang: "deutsch",
                config: { enabled: true },
                mcp_group: "Canvas"
            },
            {
                id: "canvas_read",
                name: "Canvas lesen",
                long_description: "Liest den aktuellen Canvas-Inhalt als Markdown aus.",
                lang: "deutsch",
                config: { enabled: true },
                mcp_group: "Canvas"
            }
        ];
        return HttpResponse.json({
            tools: [...tools, ...canvasTools],
            internal_tool_ids: ["canvas_read", "delete", "edit_file", "glob", "grep", "ls", "read_file", "write_file", "write_todos"]
        });
    }),
    http.post("/api/backend/v1/chat/v2/completions", async ({ request }) => {
        // Both request shapes are mocked: the native AG-UI run input
        // (threadId, camelCase messages with ids) and the legacy envelope
        // (conversation_id, snake_case settings). The wire settings live in
        // forwardedProps.mucgpt for the native shape.
        const raw = (await request.json()) as {
            messages?: Array<{ role: string; content: string }>;
            threadId?: string;
            conversation_id?: string;
            forwardedProps?: { mucgpt?: { enabled_tools?: string[]; canvas?: CanvasState | null } };
            enabled_tools?: string[];
            canvas?: CanvasState | null;
            resume?: { interruptId: string; status: string; payload?: { decision?: string } }[];
        };
        const enabledTools = raw.forwardedProps?.mucgpt?.enabled_tools ?? raw.enabled_tools;
        // Canvas tool ids are base tools, not a user selection, and skill ids
        // are prompt-only; the backend never emits tool calls for either, so
        // the generic demo tool call must not fire from those.
        const mockToolName = enabledTools?.find(id => !(CANVAS_TOOL_IDS as readonly string[]).includes(id) && id !== "Brainstorming");
        const latestUserMessage =
            raw.messages
                ?.slice()
                .reverse()
                .find(message => message.role === "user")?.content || "";
        const encoder = new TextEncoder();
        const runId = crypto.randomUUID();
        const messageId = crypto.randomUUID();
        const threadId = raw.threadId ?? raw.conversation_id ?? crypto.randomUUID();
        const stream = new ReadableStream({
            async start(controller) {
                const send = (event: object) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));

                send({ type: "RUN_STARTED", threadId, runId });
                await delay(100);

                if (/^\s*agui-error(?:\s+\S+)?\s*$/i.test(latestUserMessage)) {
                    // Error variants: "agui-error", "agui-error rate_limited",
                    // "agui-error content_filter", … exercise the i18n mapping.
                    const requestedCode = latestUserMessage
                        .replace(/^\s*agui-error/i, "")
                        .trim()
                        .toLowerCase();
                    const code: ProviderErrorCode = (PROVIDER_ERROR_CODES as readonly string[]).includes(requestedCode)
                        ? (requestedCode as ProviderErrorCode)
                        : "server_error";
                    const detail = `exception: openai.InternalServerError\nstatus: 500\nmessage: Mock provider failure (${code})`;
                    send({ type: "RUN_ERROR", message: detail, code, metadata: { detail } });
                    controller.close();
                    return;
                }

                const pauseForApproval = (calls: Record<string, unknown>[], idPrefix = "") => {
                    const interrupts = calls.map(args => {
                        const toolCallId = idPrefix + crypto.randomUUID();
                        const { toolName, dataClassification } = APPROVAL_TOOLS[scenario] ?? {
                            toolName: mockToolName ?? "WebSuche",
                            dataClassification: "public"
                        };
                        const status_message = "Durchsuche das Internet";
                        send({
                            type: "TOOL_CALL_CHUNK",
                            toolCallId,
                            toolCallName: toolName,
                            parentMessageId: messageId,
                            delta: JSON.stringify({ status_message, ...args })
                        });
                        return {
                            id: toolCallId,
                            reason: "tool_approval",
                            toolCallId,
                            message: status_message,
                            metadata: { mucgpt: { toolName, args, dataClassification } }
                        };
                    });
                    send({ type: "RUN_FINISHED", threadId, runId, outcome: { type: "interrupt", interrupts } });
                    controller.close();
                };

                const scenario = latestUserMessage.trim().toLowerCase();
                if (Object.hasOwn(APPROVAL_SCENARIOS, scenario) && !raw.resume) {
                    pauseForApproval(APPROVAL_SCENARIOS[scenario], scenario === "agui-approval-kette" ? CHAIN_ID_PREFIX : "");
                    return;
                }

                if (raw.resume) {
                    const isApproved = (entry: NonNullable<typeof raw.resume>[number]) => entry.status === "resolved" && entry.payload?.decision === "approve";
                    await delay(1200);
                    for (const entry of raw.resume) {
                        if (isApproved(entry)) {
                            send({
                                type: "TOOL_CALL_RESULT",
                                messageId: crypto.randomUUID(),
                                toolCallId: entry.interruptId,
                                content: "Mock tool result",
                                role: "tool"
                            });
                        }
                    }
                    if (raw.resume.some(entry => entry.interruptId.startsWith(CHAIN_ID_PREFIX))) {
                        pauseForApproval([{ query: "Anwohnerparken München Kosten" }]);
                        return;
                    }
                    const approvedCount = raw.resume.filter(isApproved).length;
                    const delta = `Mock-Antwort: ${approvedCount} von ${raw.resume.length} Tool-Aufrufen wurden ausgeführt.`;
                    send({ type: "TEXT_MESSAGE_CHUNK", messageId, role: "assistant", delta });
                    send({
                        type: "RUN_FINISHED",
                        threadId,
                        runId,
                        usage: [{ model: "gpt-4o-mini", inputTokens: 80, outputTokens: 20, totalTokens: 100 }],
                        metadata: { mucgpt: { contextTokens: 100 } }
                    });
                    controller.close();
                    return;
                }

                if (mockToolName) {
                    const toolCallId = crypto.randomUUID();
                    send({
                        type: "TOOL_CALL_CHUNK",
                        toolCallId,
                        toolCallName: mockToolName,
                        parentMessageId: messageId,
                        delta: JSON.stringify({ status_message: "Suche passende Informationen", query: latestUserMessage.slice(0, 80) })
                    });
                    await delay(1500);
                    send({ type: "TOOL_CALL_RESULT", messageId: crypto.randomUUID(), toolCallId, content: "Mock tool result", role: "tool" });
                }

                const wantsRichMarkdownMock = /^\s*rich\s*$/i.test(latestUserMessage);
                const wantsCanvasMock = /^\s*canvas-demo\s*$/i.test(latestUserMessage);

                if (wantsCanvasMock) {
                    for (const event of buildCanvasToolCallEvents(messageId, threadId)) {
                        send(event);
                        await delay(150);
                    }
                }

                const chunks = (wantsRichMarkdownMock ? buildRichMarkdownChatMessage() : buildChatMessage()).match(/[\s\S]{1,40}/g) ?? [];
                for (const delta of chunks) {
                    send({ type: "TEXT_MESSAGE_CHUNK", messageId, role: "assistant", delta });
                    await delay(50);
                }
                send({
                    type: "RUN_FINISHED",
                    threadId,
                    runId,
                    usage: [{ model: "gpt-4o-mini", inputTokens: 120, outputTokens: 30, totalTokens: 150 }],
                    metadata: { mucgpt: { contextTokens: 150 } }
                });
                controller.close();
            }
        });

        return new HttpResponse(stream, {
            headers: {
                "Content-Type": "text/event-stream",
                "Cache-Control": "no-cache",
                Connection: "keep-alive"
            }
        });
    }),
    http.post("/api/backend/v1/generations/assistant-draft", async ({ request }) => {
        await delay(500);
        const body = (await request.json()) as { prompt_seed?: string };
        const promptSeed = body.prompt_seed?.trim() || "You are a helpful assistant.";
        return HttpResponse.json({
            title: "Generated Assistant",
            description: "A draft assistant generated from the provided prompt seed.",
            system_prompt: promptSeed
        });
    }),

    http.post("/api/backend/v1/generations/chat-title", async ({ request }) => {
        await delay(250);
        const body = (await request.json()) as {
            conversation_id?: string;
            query?: string;
            answer?: string;
            system_message?: string;
            language?: string;
            current_title?: string | null;
            previous_turns?: { query: string; answer: string }[] | null;
        };
        if (!body.conversation_id?.trim()) {
            return HttpResponse.json({ detail: "conversation_id is required" }, { status: 422 });
        }
        const fallback = body.query?.trim() || "New Chat";
        const words = fallback
            .replace(/["']/g, "")
            .replace(/[^\p{L}\p{N}\s]/gu, " ")
            .replace(/\s+/g, " ")
            .trim()
            .split(" ")
            .filter(Boolean)
            .slice(0, 4);
        return HttpResponse.json({ title: words.join(" ") || "New Chat" });
    }),

    http.get("/api/backend/v1/conversations", () => HttpResponse.json([])),

    // TODO: remove after the browser chat migration
    ...chatMigrationHandlers,

    http.get("/api/backend/v1/conversations/:conversationId/messages", () => new HttpResponse(null, { status: 404 })),

    http.patch("/api/backend/v1/conversations/:conversationId/assistant", async () => {
        await delay(100);
        return new HttpResponse(null, { status: 204 });
    }),

    http.put("/api/backend/v1/conversations/:conversationId/favorite", () => new HttpResponse(null, { status: 204 })),

    http.delete("/api/backend/v1/conversations/:conversationId", async () => {
        await delay(100);
        return new HttpResponse(null, { status: 204 });
    }),

    // Canvas handlers (GET canvas, GET/PUT revisions, POST export) live further down
    // one handler set per route only.

    http.get("/api/assistant", ({ request }) => {
        const url = new URL(request.url);
        const search = url.searchParams.get("search")?.trim().toLowerCase();
        const sortBy = url.searchParams.get("sort_by") || "subscriptions";
        const sortOrder = url.searchParams.get("sort_order") || "desc";
        const priorityTags = new Set<string>(url.searchParams.getAll("priority_admin_tags"));
        const adminTags = new Set<string>(url.searchParams.getAll("admin_tags"));
        const offset = Number(url.searchParams.get("offset") || "0");
        const limit = Number(url.searchParams.get("limit") || "200");

        const assistants = DYNAMIC_ASSISTANTS.filter(assistant => {
            const version = assistant.latest_version;
            const matchesSearch = !search || `${version.name} ${version.description || ""} ${version.tags?.join(" ") || ""}`.toLowerCase().includes(search);
            const assistantAdminTags = new Set<string>(assistant.admin_tags || []);
            const matchesAdminTags = adminTags.size === 0 || [...adminTags].some(tag => assistantAdminTags.has(tag));
            return (version.is_visible ?? true) && matchesSearch && matchesAdminTags;
        }).sort((left, right) => {
            const priorityDifference =
                Number(priorityTags.has("featured") && left.admin_tags?.includes("featured")) -
                Number(priorityTags.has("featured") && right.admin_tags?.includes("featured"));
            if (priorityDifference) return -priorityDifference;

            const direction = sortOrder === "asc" ? 1 : -1;
            if (sortBy === "title") return direction * left.latest_version.name.localeCompare(right.latest_version.name);
            if (sortBy === "subscriptions") return direction * (getMockSubscriptionCount(left.id) - getMockSubscriptionCount(right.id));
            return direction * left.updated_at.localeCompare(right.updated_at);
        });

        return HttpResponse.json(assistants.slice(offset, offset + limit).map(withMockSubscriptionCount));
    }),

    http.get("/api/admin/assistant/review", () => {
        return HttpResponse.json(
            DYNAMIC_ASSISTANTS.filter(assistant => assistant.latest_version.state === "pending_legal_review").map(withMockSubscriptionCount)
        );
    }),

    http.get("/api/admin/assistants", ({ request }) => {
        const url = new URL(request.url);
        const search = url.searchParams.get("search")?.trim().toLowerCase();
        const state = url.searchParams.get("state");
        const complianceStatus = url.searchParams.get("compliance_status");
        const access = url.searchParams.get("access");
        const department = url.searchParams.get("department")?.trim().toLowerCase();
        const sortBy = url.searchParams.get("sort_by") || "updated";
        const sortOrder = url.searchParams.get("sort_order") || "desc";
        const offset = Number(url.searchParams.get("offset") || "0");
        const limit = Number(url.searchParams.get("limit") || "200");

        const assistants = DYNAMIC_ASSISTANTS.filter(assistant => {
            const version = assistant.latest_version;
            const hierarchy = assistant.hierarchical_access || version.hierarchical_access || [];
            const isVisible = version.is_visible ?? true;
            const isHierarchical = isVisible && hierarchy.length > 0;
            const isPublic = isVisible && hierarchy.length === 0;
            const isPrivate = !isVisible;
            const matchesAccess =
                !access || (access === "private" && isPrivate) || (access === "public" && isPublic) || (access === "hierarchical" && isHierarchical);
            const matchesSearch = !search || `${version.name} ${version.description || ""}`.toLowerCase().includes(search);
            const matchesDepartment =
                !department || (isVisible && hierarchy.some(path => path.toLowerCase() === department || department.startsWith(`${path.toLowerCase()}-`)));
            return (
                matchesAccess &&
                matchesSearch &&
                matchesDepartment &&
                (!state || version.state === state) &&
                (!complianceStatus || version.compliance_check_result?.overall_status === complianceStatus)
            );
        }).sort((left, right) => {
            const direction = sortOrder === "asc" ? 1 : -1;
            if (sortBy === "title") return direction * left.latest_version.name.localeCompare(right.latest_version.name);
            if (sortBy === "subscriptions") return direction * (getMockSubscriptionCount(left.id) - getMockSubscriptionCount(right.id));
            return direction * left.updated_at.localeCompare(right.updated_at);
        });

        return HttpResponse.json(assistants.slice(offset, offset + limit).map(withMockSubscriptionCount));
    }),

    http.patch("/api/admin/assistant/:id/state", async ({ params, request }) => {
        const body = (await request.json()) as AssistantStateUpdateInput;
        const assistant = DYNAMIC_ASSISTANTS.find(item => item.id === params.id);
        if (!assistant) return new HttpResponse(null, { status: 404 });
        if (!body.reason?.trim()) return HttpResponse.json({ detail: "A reason is required" }, { status: 422 });
        if (body.state === "pending_legal_review") {
            return HttpResponse.json({ detail: "Legal review is assigned by the compliance screening, not by an administrator" }, { status: 422 });
        }
        if (body.version !== assistant.latest_version.version || body.expected_state !== assistant.latest_version.state) {
            return HttpResponse.json({ detail: "Assistant changed" }, { status: 409 });
        }
        if (body.state === assistant.latest_version.state) {
            return HttpResponse.json({ detail: `Assistant is already ${body.state}` }, { status: 422 });
        }
        const occurredAt = new Date().toISOString();
        const updated = {
            ...assistant,
            updated_at: occurredAt,
            latest_version: {
                ...assistant.latest_version,
                state: body.state,
                state_changed_by: MOCK_CURRENT_OWNER_ID,
                state_change_reason: body.reason.trim()
            }
        };
        const index = DYNAMIC_ASSISTANTS.indexOf(assistant);
        DYNAMIC_ASSISTANTS[index] = updated;
        const events = getMockAuditEvents(assistant);
        events.unshift({
            id: events.length + 1,
            assistant_id: assistant.id,
            occurred_at: occurredAt,
            actor_user_id: MOCK_CURRENT_OWNER_ID,
            actor_name: "Demo User",
            action: "state_updated",
            before: { state: assistant.latest_version.state, version: assistant.latest_version.version },
            after: { state: body.state },
            reason: body.reason.trim()
        });
        saveMockAssistants(DYNAMIC_ASSISTANTS);
        return HttpResponse.json(withMockSubscriptionCount(updated));
    }),

    http.patch("/api/admin/assistant/:id/tags", async ({ params, request }) => {
        const body = (await request.json()) as { admin_tags?: string[] };
        const assistant = DYNAMIC_ASSISTANTS.find(item => item.id === params.id);
        if (!assistant) return new HttpResponse(null, { status: 404 });
        if (!Array.isArray(body.admin_tags) || body.admin_tags.some(tag => tag !== "featured")) {
            return HttpResponse.json({ detail: "Unsupported administrator tag" }, { status: 422 });
        }
        const adminTags = [...new Set(body.admin_tags)] as AdminTag[];
        const updated = { ...assistant, admin_tags: adminTags, updated_at: new Date().toISOString() };
        const index = DYNAMIC_ASSISTANTS.indexOf(assistant);
        DYNAMIC_ASSISTANTS[index] = updated;
        saveMockAssistants(DYNAMIC_ASSISTANTS);
        return HttpResponse.json(withMockSubscriptionCount(updated));
    }),

    http.patch("/api/admin/assistant/:id/owners", async ({ params, request }) => {
        const body = (await request.json()) as AdminOwnersUpdateInput;
        const assistant = DYNAMIC_ASSISTANTS.find(item => item.id === params.id);
        if (!assistant) return new HttpResponse(null, { status: 404 });
        const ownerIds = [...new Set((body.owner_ids || []).map(ownerId => ownerId.trim()).filter(Boolean))];
        if (ownerIds.length === 0) return HttpResponse.json({ detail: "At least one owner is required" }, { status: 422 });
        const ownersDetailed = buildOwnersDetailedFromOwnerIds(ownerIds);
        const occurredAt = new Date().toISOString();
        const updated = {
            ...assistant,
            owner_ids: ownerIds,
            owners_detailed: ownersDetailed,
            updated_at: occurredAt,
            latest_version: { ...assistant.latest_version, owner_ids: ownerIds, owners_detailed: ownersDetailed }
        };
        const index = DYNAMIC_ASSISTANTS.indexOf(assistant);
        DYNAMIC_ASSISTANTS[index] = updated;
        const events = getMockAuditEvents(assistant);
        events.unshift({
            id: events.length + 1,
            assistant_id: assistant.id,
            occurred_at: occurredAt,
            actor_user_id: MOCK_CURRENT_OWNER_ID,
            actor_name: "Demo User",
            action: "owners_updated",
            before: { owner_ids: assistant.owner_ids },
            after: { owner_ids: ownerIds }
        });
        saveMockAssistants(DYNAMIC_ASSISTANTS);
        return HttpResponse.json(withMockSubscriptionCount(updated));
    }),

    http.get("/api/admin/assistant/:id/audit-events", ({ params, request }) => {
        const assistant = DYNAMIC_ASSISTANTS.find(item => item.id === params.id);
        if (!assistant) return new HttpResponse(null, { status: 404 });
        const url = new URL(request.url);
        const offset = Number(url.searchParams.get("offset") || 0);
        const limit = Number(url.searchParams.get("limit") || 100);
        return HttpResponse.json(getMockAuditEvents(assistant).slice(offset, offset + limit));
    }),

    http.get("/api/assistant/:id", ({ params }) => {
        const a = DYNAMIC_ASSISTANTS.find(x => x.id === params.id);
        if (!a) return new HttpResponse(null, { status: 404 });
        return HttpResponse.json(withMockSubscriptionCount(a));
    }),

    http.post("/api/assistant/create", async ({ request }) => {
        await delay(300);
        const body = (await request.json()) as AssistantCreateInput;
        const now = new Date().toISOString();
        const ownerIds = body.owner_ids?.length ? body.owner_ids : [MOCK_CURRENT_OWNER_ID];
        const ownersDetailed = buildOwnersDetailedFromOwnerIds(ownerIds);
        const created = buildAssistantCreateResponse();

        created.created_at = now;
        created.updated_at = now;
        created.owner_ids = ownerIds;
        created.owners_detailed = ownersDetailed;
        created.latest_version = {
            ...created.latest_version,
            created_at: now,
            name: body.name,
            description: body.description,
            info_link: body.info_link || undefined,
            system_prompt: body.system_prompt,
            hierarchical_access: body.hierarchical_access,
            creativity: body.creativity ?? created.latest_version.creativity,
            default_model: body.default_model,
            tools: body.tools ?? [],
            owner_ids: ownerIds,
            owners_detailed: ownersDetailed,
            examples: body.examples ?? [],
            quick_prompts: body.quick_prompts ?? [],
            tags: [],
            is_visible: body.is_visible,
            compliance_check_result: body.compliance_check_result,
            compliance_confirmation: body.compliance_confirmation ?? false
        };

        DYNAMIC_ASSISTANTS.push(created);
        saveMockAssistants(DYNAMIC_ASSISTANTS);
        return HttpResponse.json(withMockSubscriptionCount(created));
    }),

    http.post("/api/assistant/:id/update", async ({ params, request }) => {
        await delay(300);
        const body = (await request.json()) as AssistantUpdateInput;
        const idx = DYNAMIC_ASSISTANTS.findIndex(a => a.id === params.id);
        if (idx === -1) return new HttpResponse(null, { status: 404 });
        const current = DYNAMIC_ASSISTANTS[idx];
        const updatedOwnerIds = body.owner_ids || current.latest_version.owner_ids;
        const updatedOwnersDetailed = buildOwnersDetailedFromOwnerIds(updatedOwnerIds);
        const updated: AssistantCreateResponse = {
            ...current,
            updated_at: new Date().toISOString(),
            owner_ids: updatedOwnerIds,
            owners_detailed: updatedOwnersDetailed,
            latest_version: {
                ...current.latest_version,
                version: body.version || current.latest_version.version + 1,
                name: body.name || current.latest_version.name,
                description: body.description || current.latest_version.description,
                info_link: body.info_link !== undefined ? body.info_link || undefined : current.latest_version.info_link,
                system_prompt: body.system_prompt || current.latest_version.system_prompt,
                hierarchical_access: body.hierarchical_access || current.latest_version.hierarchical_access,
                creativity: body.creativity ?? current.latest_version.creativity,
                default_model:
                    body.default_model !== undefined ? (body.default_model === "" ? undefined : body.default_model) : current.latest_version.default_model,
                tools: body.tools || current.latest_version.tools,
                owner_ids: updatedOwnerIds,
                owners_detailed: updatedOwnersDetailed,
                examples: body.examples || current.latest_version.examples,
                quick_prompts: body.quick_prompts || current.latest_version.quick_prompts,
                tags: [],
                is_visible: body.is_visible,
                compliance_check_result: body.compliance_check_result,
                compliance_confirmation: body.compliance_confirmation ?? current.latest_version.compliance_confirmation ?? false,
                created_at: new Date().toISOString()
            }
        };
        DYNAMIC_ASSISTANTS[idx] = updated;
        saveMockAssistants(DYNAMIC_ASSISTANTS);
        return HttpResponse.json(updated);
    }),

    http.post("/api/assistant/:id/delete", async ({ params }) => {
        await delay(250);
        const idx = DYNAMIC_ASSISTANTS.findIndex(a => a.id === params.id);
        if (idx === -1) return new HttpResponse(null, { status: 404 });
        DYNAMIC_ASSISTANTS.splice(idx, 1);
        saveMockAssistants(DYNAMIC_ASSISTANTS);
        return HttpResponse.json({ message: "Assistant deleted successfully" });
    }),

    http.get("/api/assistant/:id/version/:version", ({ params }) => {
        const a = DYNAMIC_ASSISTANTS.find(x => x.id === params.id);
        if (!a) return new HttpResponse(null, { status: 404 });
        return HttpResponse.json(a.latest_version);
    }),

    http.get("/api/user/assistants", () => {
        return HttpResponse.json(DYNAMIC_ASSISTANTS.filter(assistant => assistant.owner_ids?.includes(MOCK_CURRENT_OWNER_ID)).map(withMockSubscriptionCount));
    }),

    http.get("/api/sso/userinfo", () => {
        return HttpResponse.json({
            sub: "mock-user-123",
            name: "Max Maskottchen",
            family_name: "Maskottchen",
            given_name: "Max",
            middle_name: "Theo",
            email: "demo-user@example.org",
            preferred_username: "demo-user",
            organization_unit: "TEAM-A",
            user_id: "demo-user-1",
            resource_access: {
                mucgpt: {
                    roles: ["mucgpt-user", "mucgpt-admin"]
                }
            }
        });
    }),

    http.get("/api/user/subscriptions", async () => {
        await delay(300);
        const subscriptions = [...MOCK_SUBSCRIPTIONS]
            .map(assistantId => {
                const assistant = DYNAMIC_ASSISTANTS.find(item => item.id === assistantId);
                if (assistant) {
                    return {
                        id: assistant.id,
                        title: assistant.latest_version.name,
                        description: assistant.latest_version.description,
                        info_link: assistant.latest_version.info_link,
                        subscriptions_count: getMockSubscriptionCount(assistant.id),
                        is_visible: assistant.latest_version.is_visible,
                        owners_detailed: assistant.owners_detailed
                    };
                }

                if (assistantId === MOCK_DELETED_SUBSCRIBED_SNAPSHOT.id) {
                    return {
                        id: MOCK_DELETED_SUBSCRIBED_SNAPSHOT.id,
                        title: MOCK_DELETED_SUBSCRIBED_SNAPSHOT.title,
                        description: MOCK_DELETED_SUBSCRIBED_SNAPSHOT.description,
                        subscriptions_count: 0,
                        is_visible: MOCK_DELETED_SUBSCRIBED_SNAPSHOT.is_visible,
                        is_deleted: true
                    };
                }

                return undefined;
            })
            .filter(subscription => subscription !== undefined);
        return HttpResponse.json(subscriptions);
    }),

    http.post("/api/user/subscriptions/:assistantId", async ({ params }) => {
        await delay(300);
        const assistant = DYNAMIC_ASSISTANTS.find(a => a.id === params.assistantId);
        if (!assistant) {
            return new HttpResponse(null, { status: 404 });
        }
        MOCK_SUBSCRIPTIONS.add(assistant.id);
        saveMockSubscriptions(MOCK_SUBSCRIPTIONS);
        return HttpResponse.json({
            id: assistant.id,
            title: assistant.latest_version.name,
            description: assistant.latest_version.description,
            subscriptions_count: getMockSubscriptionCount(assistant.id)
        });
    }),

    http.delete("/api/user/subscriptions/:assistantId", async ({ params }) => {
        await delay(300);
        if (typeof params.assistantId !== "string" || !MOCK_SUBSCRIPTIONS.has(params.assistantId)) {
            return new HttpResponse(null, { status: 404 });
        }

        MOCK_SUBSCRIPTIONS.delete(params.assistantId);
        saveMockSubscriptions(MOCK_SUBSCRIPTIONS);
        return HttpResponse.json({ message: "Subscription removed successfully" });
    }),

    http.post("/api/backend/v1/compliance/check", async ({ request }) => {
        const body = (await request.json().catch(() => ({}))) as { system_prompt?: string };
        await delay(1500);
        const response = buildComplianceCheckResponse(body.system_prompt ?? "");
        if (!response) {
            return HttpResponse.json({ message: "Compliance check failed" }, { status: 500 });
        }
        return HttpResponse.json(response);
    }),

    // Canvas handlers
    http.get("/api/backend/v1/conversations/:id/canvas", ({ params }) => {
        const content = MOCK_CANVAS_STORE.get(params.id as string);
        if (content === undefined) return new HttpResponse(null, { status: 404 });
        return HttpResponse.json({ content, updated_at: new Date().toISOString() });
    }),
    http.get("/api/backend/v1/conversations/:id/canvas/revisions", () =>
        HttpResponse.json({
            auto: [
                {
                    revision: 2,
                    timestamp: Date.now() - 60_000,
                    source: "agent",
                    doc_json: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: MOCK_CANVAS_DOCUMENT }] }] }
                }
            ],
            manual: [
                {
                    revision: 1,
                    timestamp: Date.now() - 120_000,
                    source: "manual",
                    doc_json: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Gespeicherter Stand" }] }] }
                }
            ]
        })
    ),
    http.put("/api/backend/v1/conversations/:id/canvas/revisions", async ({ request }) => HttpResponse.json(await request.json())),
    http.put("/api/backend/v1/conversations/:id/approved-images", () => new HttpResponse(null, { status: 204 })),
    http.post("/api/backend/v1/export", async ({ request }) => {
        const body = (await request.json()) as { target?: string };
        const mimetypes: Record<string, string> = {
            pdf: "application/pdf",
            docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        };
        const target = body.target && body.target in mimetypes ? body.target : "pdf";
        return new HttpResponse(new Uint8Array([0x4d, 0x55, 0x43, 0x47, 0x50, 0x54]), {
            headers: {
                "Content-Type": mimetypes[target],
                "Content-Disposition": `attachment; filename="canvas.${target}"`
            }
        });
    }),

    http.get("/api/backend/v1/documents", () => HttpResponse.json(mockDocuments)),
    http.post("/api/backend/v1/documents", uploadDocumentHandler),
    http.post("/api/backend/v1/documents/:documentId/review", ({ params }) => startMockDocumentReview(params.documentId as string)),
    http.get("/api/backend/v1/documents/:documentId/review", ({ params }) => {
        const review = mockReviews.get(params.documentId as string);
        return review ? HttpResponse.json(review.snapshot) : HttpResponse.json({ detail: "Document has no pending review." }, { status: 409 });
    }),
    http.post("/api/backend/v1/documents/:documentId/review/decisions", submitMockDocumentReview),
    http.put("/api/backend/v1/documents/:documentId/review/text", saveMockDocumentReviewText),
    http.post("/api/backend/v1/documents/:documentId/review/confirm", confirmMockDocumentReview),
    http.delete("/api/backend/v1/documents/:documentId/review", cancelMockDocumentReview),
    http.delete("/api/backend/v1/documents/:documentId", async ({ params }) => {
        await delay(300);
        const index = mockDocuments.findIndex(document => document.id === params.documentId);
        if (index === -1) {
            return HttpResponse.json({ detail: "Document unavailable" }, { status: 404 });
        }
        mockDocuments.splice(index, 1);
        mockDocumentText.delete(params.documentId as string);
        mockReviews.delete(params.documentId as string);
        mockPublishedReviewRevisions.delete(params.documentId as string);
        return new HttpResponse(null, { status: 204 });
    }),

    // Parse API handlers (core-service route + legacy compatibility)
    http.post("/api/backend/v1/parse", parseUploadHandler),
    http.post("/api/backend/v1/parse/", parseUploadHandler),
    http.post("/api/v1/parse/", parseUploadHandler)
];
