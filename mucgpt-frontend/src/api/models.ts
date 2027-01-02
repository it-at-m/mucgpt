import { StarterPromptModel } from "../components/StarterPrompt";
import { FollowUpActionModel } from "../components/FollowUpAction";
import type { ActivityStep } from "../utils/agUiActivity";

export type AskResponse = {
    answer: string;
    error?: string;
    tokens?: number;
};

export type ChatResponse = {
    answer: string;
    error?: string;
    tokens?: number;
    user_tokens?: number;
    context_tokens?: number;
    usage_cost?: number;
    usage_model?: string;
    usage_max_input_tokens?: number | null;
    usage_context_warning_threshold_percent?: number;
    usage_context_critical_threshold_percent?: number;
    activeTools?: Array<{
        name: string;
        message: string;
        state: "STARTED" | "ENDED" | null;
        timestamp: number;
    }>;
    /** Tool steps the agent took for this answer (AG-UI only). */
    activitySteps?: ActivityStep[];
};

export type ChatTurn = {
    user: string;
    assistant?: string;
};

export type DataSource = {
    title: string;
    content: string;
    metadata?: Record<string, string | number | boolean | null | undefined>;
};

/** Canvas document state sent with each turn when the canvas is open. */
export type CanvasState = {
    /** Full GFM markdown document */
    content: string;
    /** Exact markdown substring covering the selection, if any; structural
     * operators ("- ", "# ", "**") included only when the selection covers
     * their boundary side. Table selections use a coordinate annotation
     * instead of a verbatim substring. */
    selection: string | null;
    /** Offset of the user's focus in the markdown: caret, or selection start
     * while a passage is selected; sent whenever one exists. */
    cursor?: number | null;
    /** True when the editor document exceeds the persistence limit and content
     * is only its beginning: the backend then skips persistence and the canvas
     * tools refuse the partial document. */
    truncated?: boolean;
};

/** Mirrors `SensitiveContentCategory` in the core service guardrail. */
export type SensitiveContentCategory =
    | "email"
    | "phone"
    | "iban"
    | "credit_card"
    | "tax_id"
    | "social_security_number"
    | "id_document_number"
    | "date_of_birth"
    | "private_key"
    | "access_token"
    | "jwt"
    | "connection_string"
    | "credential_assignment"
    | "high_entropy_secret";

/** Likely personal data or secrets found in a document's text; counts only, never the values. */
export type SensitiveContentFinding = {
    category: SensitiveContentCategory;
    kind: "pii" | "secret";
    confidence: "certain" | "likely";
    count: number;
};

/** A value-free detector result positioned in the exact stored extracted text. */
export type SensitiveContentOccurrence = {
    category: SensitiveContentCategory;
    kind: "pii" | "secret";
    confidence: "certain" | "likely";
    /** End-exclusive Unicode code-point offsets, not UTF-16 string indices. */
    start: number;
    end: number;
    provenance: {
        guardrail: "sensitive_content";
        detector: string;
    };
};

export type SensitiveContentGuardrail = {
    findings: SensitiveContentFinding[] | null;
    occurrences: SensitiveContentOccurrence[] | null;
    confirmed_at: string | null;
    redacted?: boolean;
    edited?: boolean;
    edited_by?: string | null;
    edited_at?: string | null;
};

export type DocumentGuardrails = {
    sensitive_content: SensitiveContentGuardrail;
};

export type DocumentClassificationIssue = "unclassified" | "removed" | "retired" | "reranked" | "unknown";

export type DocumentMetadata = {
    id: string;
    filename: string;
    mime_type: string;
    original_size: number;
    text_length: number;
    preview: string;
    preview_kind: string;
    path: string;
    created_at: string;
    guardrails: DocumentGuardrails;
    source_confidentiality_level_id?: string | null;
    source_personal_data_level_id?: string | null;
    confidentiality_level_id?: string | null;
    personal_data_level_id?: string | null;
    attachable?: boolean | null;
    classification_issue?: DocumentClassificationIssue | null;
};

export type DocumentLibraryEntry = Omit<DocumentMetadata, "text_length" | "preview" | "preview_kind"> & {
    text_length: number | null;
    preview: string | null;
    preview_kind: string | null;
    status: "processing" | "pending_review" | "ready" | "deleting";
};

export type PendingDocumentReviewReference = {
    id: string;
    filename: string;
    status: "pending_review";
};

export type DocumentReviewSnapshot = {
    id: string;
    filename: string;
    original_text: string;
    text: string;
    occurrences: SensitiveContentOccurrence[];
    findings: SensitiveContentFinding[];
    revision: string;
    redacted: boolean;
    edited: boolean;
    edited_by: string | null;
    edited_at: string | null;
    source_confidentiality_level_id?: string | null;
    source_personal_data_level_id?: string | null;
    source_confidentiality_usable?: boolean;
};

export type DocumentClassifications = {
    source_confidentiality_level_id?: string | null;
    source_personal_data_level_id?: string | null;
    confidentiality_level_id?: string | null;
    personal_data_level_id?: string | null;
};

export type DocumentReviewDecision = {
    occurrence_index: number;
    decision: "accept" | "redact";
};

export type ChatRequest = {
    history: ChatTurn[];
    creativity?: string;
    temperature?: number; // Deprecated: for backward compatibility
    language?: string;
    system_message?: string;
    shouldStream?: boolean;
    model?: string;
    enabled_tools?: string[];
    assistant_id?: string;
    conversation_id?: string;
    /** False runs a stateless chat that is not stored server-side (e.g. assistant previews). */
    persist?: boolean;
    data_sources?: DataSource[];
    canvas?: CanvasState | null;
    document_ids?: string[];
};

export type AssistantDraftRequest = {
    prompt_seed: string;
};

export type AssistantDraftResponse = {
    system_prompt: string;
    description: string;
    title: string;
};

export type ChatTitleResponse = {
    title: string;
};

export type ClassificationColor = "neutral" | "info" | "success" | "warning" | "danger" | "brand";

/** One configured classification level (confidentiality or personal data). */
export interface ClassificationLevel {
    /** Stable identifier referenced by stored classifications and configuration. */
    id: string;
    /** Comparable rank; higher means more sensitive. */
    value: number;
    /** Human-readable level name. Configured text is shown verbatim (not translated). */
    title: string;
    description?: string | null;
    /** Link to guidance about this level. */
    info_url?: string | null;
    /** Fluent icon slug; unknown slugs fall back to a default icon. */
    icon?: string | null;
    color?: ClassificationColor;
    /** False retires a level: existing classifications stay readable, new assignments are excluded. */
    supported: boolean;
}

export interface ClassificationScheme {
    /** Levels ordered by value; empty when the dimension is not configured. */
    levels: ClassificationLevel[];
}

export interface Classifications {
    confidentiality: ClassificationScheme;
    personal_data: ClassificationScheme;
}

export type ClassificationDimension = keyof Classifications;

export interface ApplicationConfig {
    models: Model[];
    alternative_logo: boolean;
    env_name: string;
    app_version: string;
    core_version: string;
    frontend_version: string;
    assistant_version: string;
    release_notes: ReleaseNote[];
    document_processing_enabled: boolean;
    transcription_enabled: boolean;
    /** The single transcription model used by every user; null (not configured) or unknown ids disable the feature. */
    transcription_model: string | null;
    ai_act_compliance_check_enabled: boolean;
    /** Deployment-defined classification catalogs; missing or empty when unconfigured. */
    classifications?: Classifications;
    /** Personal-data source levels explicitly approved for trusted remediation. */
    trusted_document_remediation_personal_data_levels?: string[];
    /** Maximum persisted canvas content length (characters). */
    canvas_content_max_chars: number;
    /** Maximum canvas editor input length (characters). */
    canvas_editor_max_chars: number;
    /** Maximum size in bytes of a single canvas image the export embeds; oversized images degrade to their description. */
    canvas_export_image_max_bytes: number;
    /** HTML tag names allowed inside canvas markdown (e.g. "u"); everything else is escaped to literal text by the canvas sanitizer. */
    canvas_allowed_html_tags: string[];
    /** Glob-style host patterns ('*' matches any character sequence, everything else is literal) whose links render clickable without URL sanitization (full match on the URL hostname). Other links lose query string, fragment and userinfo but stay clickable. */
    allowed_link_domains: string[];
    footer_link_url?: string;
    footer_label?: string;
    faq_url?: string;
    incident_report_url?: string;
    feature_request_url?: string;
    contact_mail_url?: string;
    admin_role?: string;
    ad2image_url?: string;
    owner_profile_url_template?: string;
}

export interface Announcement {
    id: string;
    message: string;
}

export interface WarningAnnouncement extends Announcement {
    closable: boolean;
}

export interface Announcements {
    info: Announcement | null;
    warning: WarningAnnouncement | null;
}

export interface ReleaseNote {
    version: string;
    content: string;
}

export interface Model {
    id: string;
    display_name?: string | null;
    max_input_tokens?: number | null;
    context_warning_threshold_percent?: number;
    context_critical_threshold_percent?: number;
    description?: string | null;
    short_description?: string | null;
    max_output_tokens?: number | null;
    knowledge_cut_off?: string | null;
    input_cost_per_token?: number | null;
    output_cost_per_token?: number | null;
    supports_reasoning?: boolean | null;
}

export interface Labels {
    env_name: string;
}

// OpenAI-compatible streaming chunk types
export interface ToolCall {
    name: string;
    state: string;
    content: string;
    metadata?: Record<string, unknown>;
}

export interface ChatCompletionDelta {
    role?: "system" | "user" | "assistant";
    content?: string;
    tool_calls?: ToolCall[];
}

/** Structured provider error (contract with mucgpt-core-service `ProviderErrorPayload`). */
export interface ProviderErrorPayload {
    code: string;
    detail: string;
    status_code?: number | null;
}

export interface ChatCompletionChunkChoice {
    delta: ChatCompletionDelta;
    index: number;
    finish_reason?: string;
}

export interface ChatCompletionChunk {
    id: string;
    object: "chat.completion.chunk";
    created: number;
    choices: ChatCompletionChunkChoice[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; cache_read_tokens?: number; context_tokens?: number | null } | null;
    error?: ProviderErrorPayload | null;
}

export type CountTokenRequest = {
    text: string;
    model: Model;
};

export type CountTokenResponse = {
    count: number;
};

export interface DirectoryNode {
    shortname?: string | null;
    name: string;
    children?: DirectoryNode[];
}

export type Assistant = {
    title: string;
    description: string;
    info_link?: string;
    system_message: string;
    publish: boolean;
    id?: string;
    creativity: string;
    default_model?: string;
    examples?: StarterPromptModel[];
    quick_prompts?: FollowUpActionModel[];
    version: string;
    owner_ids?: string[];
    tags?: string[];
    hierarchical_access?: string[];
    tools?: ToolBase[];
    is_visible: boolean;
    compliance_check_result?: ComplianceCheckResponse;
    compliance_confirmation?: boolean;
    state?: AssistantState;
    state_changed_by?: string | null;
    state_change_reason?: string | null;
};

export type AssistantState = "active" | "pending_legal_review" | "inactive";

export interface ToolBase {
    id: string;
    config?: Record<string, unknown>;
}

export interface OwnerDetailsResponse {
    user_id: string;
    username: string;
    givenName?: string | null;
    sn?: string | null;
    mail?: string | null;
    organizationalunit?: string | null;
}

export interface StarterPromptInput {
    text: string;
    value: string;
}

export interface AssistantCreateInput {
    name: string;
    description?: string;
    info_link?: string;
    system_prompt: string;
    hierarchical_access?: string[];
    creativity?: string;
    default_model?: string;
    tools?: ToolBase[];
    owner_ids?: string[];
    examples?: StarterPromptInput[];
    quick_prompts?: FollowUpActionModel[];
    tags?: string[];
    is_visible: boolean;
    compliance_check_result?: ComplianceCheckResponse;
    compliance_confirmation?: boolean;
}
export interface AssistantVersionResponse {
    id: string;
    version: number;
    created_at: string;
    name: string;
    description?: string;
    info_link?: string;
    system_prompt: string;
    hierarchical_access?: string[];
    creativity: string;
    temperature?: number; // Deprecated: legacy support
    default_model?: string;
    tools?: ToolBase[];
    owner_ids?: string[];
    owners_detailed?: OwnerDetailsResponse[];
    examples?: StarterPromptInput[];
    quick_prompts?: FollowUpActionModel[];
    tags?: string[];
    is_visible: boolean;
    compliance_check_result?: ComplianceCheckResponse;
    compliance_confirmation?: boolean;
    state?: AssistantState;
    state_changed_by?: string | null;
    state_change_reason?: string | null;
}

export interface AssistantCreateResponse {
    id: string;
    created_at: string;
    updated_at: string;
    hierarchical_access?: string[];
    owner_ids?: string[];
    owners_detailed?: OwnerDetailsResponse[];
    admin_tags?: AdminTag[];
    latest_version: AssistantVersionResponse;
}

export interface AssistantUpdateInput {
    name?: string;
    description?: string;
    info_link?: string;
    system_prompt?: string;
    hierarchical_access?: string[];
    creativity?: string;
    default_model?: string;
    tools?: ToolBase[];
    owner_ids?: string[];
    examples?: StarterPromptInput[];
    quick_prompts?: FollowUpActionModel[];
    tags?: string[];
    is_visible: boolean;
    version: number;
    compliance_check_result?: ComplianceCheckResponse;
    compliance_confirmation?: boolean;
}

export interface AssistantResponse {
    id: string;
    created_at: string;
    updated_at: string;
    subscriptions_count: number;
    hierarchical_access?: string[];
    owner_ids?: string[];
    owners_detailed?: OwnerDetailsResponse[];
    latest_version: AssistantVersionResponse;
    is_visible: boolean;
    admin_tags: AdminTag[];
}

export type AdminTag = "featured";

export interface AdminTagsUpdateInput {
    admin_tags: AdminTag[];
}

export interface AdminOwnersUpdateInput {
    owner_ids: string[];
}

export interface AssistantAuditEvent {
    id: number;
    assistant_id: string;
    occurred_at: string;
    actor_user_id: string;
    actor_name?: string | null;
    action: string;
    before?: Record<string, unknown> | null;
    after?: Record<string, unknown> | null;
    reason?: string | null;
    assistant_version?: number | null;
}

// Tool info and list response for /tools endpoint
export interface ToolInfo {
    id: string;
    name: string;
    description: string;
    mcp_source?: string | null;
    mcp_scope?: string | null;
    mcp_group?: string | null;
}

export interface ToolListResponse {
    tools: ToolInfo[];
    /** Ids of tools the agent uses internally (planning, scratch files); not shown as activity. */
    internal_tool_ids?: string[];
}

export interface AdminMCPToolInfo {
    name: string;
    /** Tool group as shown to users. */
    group: string;
    description: string;
    permitted: boolean;
    deployment_permitted: boolean;
    admin_permitted: boolean;
}

export interface AdminMCPSourceInfo {
    id: string;
    /** Default group of this source's tools; the source id if none is configured. */
    group: string;
    display_name: string | null;
    discovery_status: "available" | "unavailable";
    allowlist_configured: boolean;
    admin_policy_configured: boolean;
    admin_allowed_tools: string[] | null;
    policy_updated_at: string | null;
    policy_updated_by: string | null;
    tools: AdminMCPToolInfo[];
    missing_allowed_tools: string[] | null;
    missing_admin_allowed_tools: string[] | null;
}

export interface AdminMCPSourceListResponse {
    sources: AdminMCPSourceInfo[];
}

export interface AdminMCPToolPolicyRequest {
    allowed_tools: string[];
}

export interface User {
    sub?: string;
    name?: string;
    family_name?: string;
    given_name?: string;
    middle_name?: string;
    email?: string;
    preferred_username?: string;
    organization_unit?: string;
    user_id?: string;
    roles?: string[];
}

export interface AssistantStateUpdateInput {
    state: AssistantState;
    expected_state: AssistantState;
    version: number;
    /** Mandatory decision note; stored on the appended version and audit event. */
    reason: string;
}

export type CommunityAssistant = {
    title: string;
    description: string;
    info_link?: string | null;
    id: string;
    updated_at?: string;
    subscriptions_count?: number;
    tags?: string[];
    admin_tags?: AdminTag[];
    is_visible?: boolean;
    is_deleted?: boolean;
    owners_detailed?: OwnerDetailsResponse[];
};

// Compliance check (EU AI Act high-risk screening) -------------------------

// Stable category ids, mapped to Annex III of the EU AI Act.
export type ComplianceCategoryId =
    | "migration_asylum_border" // Annex III No. 7
    | "public_services_access" // Annex III No. 5
    | "hr_employment" // Annex III No. 4
    | "education"; // Annex III No. 3

export type ComplianceStatus = "passed" | "high_risk_detected" | "error";

export interface ComplianceCategoryResult {
    category: ComplianceCategoryId;
    status: ComplianceStatus;
    reasoning?: string; // Only present when status is "high_risk_detected".
}

export interface ComplianceCheckRequest {
    system_prompt: string;
}

export interface ComplianceCheckResponse {
    overall_status: ComplianceStatus;
    // One entry per checked category; may be empty when overall_status is "error".
    results: ComplianceCategoryResult[];
    // Hash of the checked system prompt. Sent back to the backend on create/update to link the confirmed
    // compliance result to the saved assistant (the backend assigns the assistant id itself).
    prompt_hash?: string;
}

export type CommunityAssistantSnapshot = {
    snapshot_version: number;
    id: string;
    title: string;
    description: string;
    info_link?: string;
    system_message: string;
    creativity: string;
    version: string;
    default_model?: string;
    examples?: StarterPromptInput[];
    quick_prompts?: FollowUpActionModel[];
    tags?: string[];
    admin_tags?: AdminTag[];
    hierarchical_access?: string[];
    tools?: ToolBase[];
    is_visible: boolean;
    compliance_check_result?: ComplianceCheckResponse;
    compliance_confirmation?: boolean;
    state?: AssistantState;
};
