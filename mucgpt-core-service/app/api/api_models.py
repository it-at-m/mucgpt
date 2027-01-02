from datetime import datetime
from decimal import Decimal
from typing import Any, Final, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    PositiveInt,
    PrivateAttr,
    field_validator,
)

from api.exception import ProviderErrorPayload
from config.settings import ClassificationColor, ReasoningEffort, get_settings
from guardrails.sensitive_content.models import (
    SensitiveContentFinding,
    SensitiveContentOccurrence,
)


class SensitiveContentGuardrailInfo(BaseModel):
    """Personal-data/secret scan result; never includes matched values."""

    findings: list[SensitiveContentFinding] | None = Field(
        description="Detected categories; null when the text was not scanned."
    )
    occurrences: list[SensitiveContentOccurrence] | None = Field(
        description=(
            "Individual value-free matches; null when the text was not scanned or "
            "historic offsets are unavailable. Start and end are end-exclusive Unicode "
            "code-point offsets into the exact extracted text stored by the service."
        )
    )
    confirmed_at: datetime | None = None
    redacted: bool = False
    edited: bool = False
    edited_by: str | None = None
    edited_at: datetime | None = None
    model_config = ConfigDict(from_attributes=True)


class DocumentGuardrailsInfo(BaseModel):
    """Results for guardrails applied to a document."""

    sensitive_content: SensitiveContentGuardrailInfo
    model_config = ConfigDict(from_attributes=True)


class DocumentMetadata(BaseModel):
    """Ready document metadata; excludes extracted bodies and storage ownership."""

    id: str = Field(description="Server-generated document UUID.")
    filename: str = Field(description="Original filename, for display only.")
    mime_type: str = Field(description="Upload MIME type; not verified format support.")
    original_size: int = Field(ge=0, description="Original upload size in bytes.")
    text_length: int = Field(
        ge=0, description="Extracted text length in Unicode characters."
    )
    preview: str = Field(description="Bounded initial excerpt, not the complete text.")
    preview_kind: Literal["initial_excerpt"]
    path: str = Field(description="Stable model-visible document path.")
    created_at: datetime
    guardrails: DocumentGuardrailsInfo
    source_confidentiality_level_id: str | None = Field(
        None, description="Stable ID of the original confidentiality level."
    )
    source_personal_data_level_id: str | None = Field(
        None, description="Stable ID of the original personal-data level."
    )
    source_policy_version_id: int | None = Field(
        None,
        description=(
            "Immutable policy version used for source classification; null when "
            "the dimensions were recorded under different versions."
        ),
    )
    confidentiality_level_id: str | None = Field(
        None, description="Stable ID of the confirmed final confidentiality level."
    )
    personal_data_level_id: str | None = Field(
        None, description="Stable ID of the confirmed final personal-data level."
    )
    final_policy_version_id: int | None = Field(
        None, description="Immutable policy version used for final classification."
    )
    model_config = ConfigDict(from_attributes=True)


class DocumentLibraryEntry(BaseModel):
    """Library metadata, including entries that still occupy a quota slot."""

    id: str
    filename: str
    mime_type: str
    original_size: int = Field(ge=0)
    status: Literal["processing", "pending_review", "ready", "deleting"]
    text_length: int | None = Field(default=None, ge=0)
    preview: str | None = None
    preview_kind: Literal["initial_excerpt"] | None = None
    path: str
    created_at: datetime
    guardrails: DocumentGuardrailsInfo
    source_confidentiality_level_id: str | None = Field(
        None, description="Stable ID of the original confidentiality level."
    )
    source_personal_data_level_id: str | None = Field(
        None, description="Stable ID of the original personal-data level."
    )
    source_policy_version_id: int | None = Field(
        None,
        description=(
            "Immutable policy version used for source classification; null when "
            "the dimensions were recorded under different versions."
        ),
    )
    confidentiality_level_id: str | None = Field(
        None, description="Stable ID of the confirmed final confidentiality level."
    )
    personal_data_level_id: str | None = Field(
        None, description="Stable ID of the confirmed final personal-data level."
    )
    final_policy_version_id: int | None = Field(
        None, description="Immutable policy version used for final classification."
    )
    attachable: bool | None = Field(
        None,
        description=(
            "Whether the document may be attached now; null until the document is ready."
        ),
    )
    classification_issue: (
        Literal["unclassified", "removed", "retired", "reranked"] | None
    ) = Field(
        None,
        description=(
            "Why a ready document cannot be attached: no classification, a level "
            "removed from or retired in the active catalog, a source/final rank "
            "mismatch for confidentiality, or a final personal-data rank that "
            "changed since it was recorded."
        ),
    )


class PendingDocumentReviewReference(BaseModel):
    """Upload accepted for review but not yet available to chat."""

    id: str
    filename: str
    status: Literal["pending_review"] = "pending_review"
    model_config = ConfigDict(from_attributes=True)


class DocumentReviewSnapshot(BaseModel):
    """Owner-only extracted text and value-free current scan locations."""

    id: str
    filename: str
    original_text: str
    text: str
    occurrences: list[SensitiveContentOccurrence]
    findings: list[SensitiveContentFinding]
    revision: str
    redacted: bool
    edited: bool
    edited_by: str | None = None
    edited_at: datetime | None = None
    source_confidentiality_level_id: str | None = Field(
        None,
        description="Original confidentiality level; null when not yet classified.",
    )
    source_personal_data_level_id: str | None = Field(
        None, description="Original personal-data level; null when not yet classified."
    )
    source_policy_version_id: int | None = Field(
        None, description="Historical policy version for the original classification."
    )
    source_confidentiality_usable: bool = Field(
        True,
        description=(
            "False when the recorded source confidentiality level was removed, "
            "retired or re-ranked; the owner must select a supported replacement "
            "when confirming."
        ),
    )
    model_config = ConfigDict(from_attributes=True)


class DocumentReviewDecision(BaseModel):
    occurrence_index: int = Field(ge=0)
    decision: Literal["accept", "redact"]


class DocumentReviewDecisions(BaseModel):
    revision: str = Field(min_length=1, max_length=100)
    decisions: list[DocumentReviewDecision]


class DocumentReviewRevision(BaseModel):
    revision: str = Field(min_length=1, max_length=100)
    source_confidentiality_level_id: str | None = Field(
        None,
        description=(
            "Original confidentiality level. Required when confidentiality is "
            "configured and the document has no recorded source level, or its "
            "recorded level is no longer usable."
        ),
    )
    source_personal_data_level_id: str | None = Field(
        None,
        description=(
            "Original personal-data level. Required when the personal-data "
            "dimension is configured and the document has no recorded source "
            "level; a recorded level cannot be changed."
        ),
    )
    confidentiality_level_id: str | None = Field(
        None, description="Owner-confirmed final confidentiality level."
    )
    personal_data_level_id: str | None = Field(
        None, description="Owner-confirmed final personal-data level."
    )


class DocumentReviewTextUpdate(BaseModel):
    revision: str = Field(min_length=1, max_length=100)
    text: str


class SummarizeResult(BaseModel):
    """Result model for the summarize endpoint."""

    answer: list[str] = Field(
        ..., description="The summarized text as a list of strings."
    )
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "answer": [
                    "Project status: On track.",
                    "Pending tasks: finalize API docs, complete load tests.",
                ]
            }
        }
    )


class SumRequest(BaseModel):
    """Request model for the summarize endpoint."""

    text: str = Field("", description="The text to summarize.")
    detaillevel: str | None = Field(
        "short",
        description="The desired level of detail for the summary (e.g., 'short', 'medium', 'long').",
    )
    language: str | None = Field("Deutsch", description="The language of the summary.")
    model: str = Field("gpt-4o-mini", description="The model to use for summarization.")
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "text": "Das Projekt Meeting behandelte den aktuellen Fortschritt und die nächsten Schritte.",
                "detaillevel": "short",
                "language": "Deutsch",
                "model": "gpt-4o-mini",
            }
        }
    )


class ChatCompletionMessage(BaseModel):
    # follow openai chat completion API model structure

    role: Literal["system", "user", "assistant"] = Field(
        ..., description="Message role: system, user, or assistant"
    )
    content: str = Field(..., description="The message content")
    # Internal only: AG-UI image parts resolved by the mapper after the vision
    # gate. A private attribute prevents client request bodies from supplying it.
    _media_blocks: list[dict[str, Any]] | None = PrivateAttr(default=None)
    model_config = ConfigDict(
        json_schema_extra={
            "example": {"role": "user", "content": "List three benefits of unit tests."}
        }
    )


class ConversationActivityStep(BaseModel):
    """Display metadata reconstructed from a checkpoint, without raw tool results."""

    tool_call_id: str
    tool_name: str
    status: Literal["done", "error"]
    description: str | None = None
    detail: str | None = None


class ConversationUsage(BaseModel):
    """Usage of a turn, using the same fields as the live frontend response."""

    context_tokens: int | None = Field(default=None, ge=0)
    user_tokens: int | None = Field(default=None, ge=0)
    tokens: int | None = Field(default=None, ge=0)
    usage_cost: float | None = Field(default=None, ge=0)
    usage_model: str | None = None
    usage_max_input_tokens: int | None = Field(default=None, gt=0)
    usage_context_warning_threshold_percent: int | None = Field(
        default=None, ge=1, le=100
    )
    usage_context_critical_threshold_percent: int | None = Field(
        default=None, ge=1, le=100
    )


class ConversationMessage(ChatCompletionMessage):
    activity_steps: list[ConversationActivityStep] = Field(default_factory=list)
    usage: ConversationUsage | None = None


class ChatDataSource(BaseModel):
    title: str = Field(..., description="Document title")
    content: str = Field(..., description="Document content to inject")
    metadata: dict[str, Any] | None = Field(
        None, description="Additional metadata for this document"
    )


_canvas_settings = get_settings()

# Maximum persisted canvas content length (mirrored by the editor input limit
# CANVAS_EDITOR_MAX_CHARS, which the export endpoint grows by 4× headroom).
CANVAS_CONTENT_MAX_CHARS = _canvas_settings.canvas_content_max_chars
CANVAS_EDITOR_MAX_CHARS = _canvas_settings.canvas_editor_max_chars
# Maximum size (bytes) of a single image the export converters accept.
CANVAS_EXPORT_IMAGE_MAX_BYTES = _canvas_settings.canvas_export_image_max_bytes
# HTML tag names allowed inside canvas markdown (e.g. <u> for underline).
CANVAS_ALLOWED_HTML_TAGS: frozenset[str] = frozenset(
    _canvas_settings.canvas_allowed_html_tags
)
# Host patterns whose links render clickable without URL sanitization.
ALLOWED_LINK_DOMAINS: frozenset[str] = frozenset(_canvas_settings.allowed_link_domains)
# Full canvas reads stop here so the tool result stays inside the model context;
# the remaining document is reached via canvas_read(around_cursor).
CANVAS_READ_LIMIT_CHARS = (CANVAS_CONTENT_MAX_CHARS * 95) // 100


class CanvasState(BaseModel):
    """Client-side canvas document state."""

    content: str = Field(
        ...,
        max_length=CANVAS_CONTENT_MAX_CHARS,
        description="Full GFM markdown document",
    )
    selection: str | None = Field(
        None,
        max_length=CANVAS_CONTENT_MAX_CHARS,
        description=(
            "Exact markdown substring covering the selection, if any; table "
            "selections use a coordinate annotation instead."
        ),
    )
    cursor: int | None = Field(
        None,
        description=(
            "Offset of the user's focus in the markdown: caret, or selection "
            "start while a passage is selected. Sent whenever one exists."
        ),
    )
    truncated: bool = Field(
        False,
        description=(
            "True when the client's editor document exceeds the persistence "
            "limit and `content` is only its beginning. The stored canvas is "
            "then not overwritten, and the canvas tools refuse to operate on "
            "the partial document."
        ),
    )


class CanvasResponse(BaseModel):
    """Canvas document retrieval."""

    content: str = Field(..., description="Full GFM markdown document")
    updated_at: datetime = Field(..., description="Last modification timestamp")


class CanvasContentUpsertRequest(BaseModel):
    """Canvas content autosave payload."""

    content: str = Field(
        ...,
        max_length=CANVAS_CONTENT_MAX_CHARS,
        description="Full GFM markdown document",
    )
    truncated: bool = Field(
        False,
        description=(
            "True when the client's editor document exceeds the persistence "
            "limit and `content` is only its beginning. The stored canvas is "
            "then left untouched to avoid silently destroying the tail. "
            "Current clients skip over-limit documents locally and never send "
            "this; it is a fail-safe for partial-document clients, mirroring "
            "the per-turn CanvasState semantics."
        ),
    )


class ToolApprovalResumeEntry(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    interrupt_id: str = Field(..., alias="interruptId")
    status: Literal["resolved", "cancelled"]
    payload: dict[str, Any] | None = None

    @property
    def is_approved(self) -> bool:
        return (
            self.status == "resolved"
            and (self.payload or {}).get("decision") == "approve"
        )


class ChatCompletionRequest(BaseModel):
    model: str | None = Field(None, description="The model to use")
    messages: list[ChatCompletionMessage] = Field(
        ..., description="Sequence of messages in the conversation"
    )
    temperature: float | None = Field(
        None, description="[DEPRECATED] Sampling temperature - use creativity instead"
    )
    creativity: str | None = Field(
        None,
        description="Creativity level: 'low' (conservative), 'medium' (balanced), 'high' (creative)",
    )
    reasoning_effort: ReasoningEffort | None = Field(
        None,
        description=(
            "Reasoning effort; only applied to models that support reasoning. "
            "Defaults to the model's configured effort and is adjusted to the "
            "nearest effort the model supports"
        ),
    )
    max_tokens: int | None = Field(4096, description="Maximum tokens to generate")
    stream: bool | None = Field(
        False, description="Whether to stream partial responses back"
    )
    enabled_tools: list[str] | None = Field(
        None, description="List of enabled tool IDs for this completion request"
    )
    assistant_id: str | None = Field(
        None, description="ID of the assistant to use for this completion request"
    )
    conversation_id: str | None = Field(
        None,
        description="Stable client-generated id used as the LangGraph checkpoint thread id.",
    )
    persist: bool = Field(
        True,
        description=(
            "Store the conversation server-side. If false, the chat runs statelessly "
            "on the full client history and nothing is persisted (e.g. assistant previews)."
        ),
    )
    data_sources: list[ChatDataSource] | None = Field(
        None,
        description="Structured document payload with title, content and metadata",
    )
    resume: list[ToolApprovalResumeEntry] | None = Field(
        None,
        description="Answers to the tool calls a paused run waits on; continues that run instead of starting a new turn.",
    )
    canvas: CanvasState | None = Field(
        None,
        description="Canvas document state for the canvas feature",
    )
    document_ids: list[str] = Field(
        default_factory=list,
        description=(
            "IDs of library documents to attach for this turn, authorized server-side. "
            "Omitted or empty IDs mean no attachments."
        ),
    )
    language: str | None = Field(
        None,
        description=(
            "The user's interface language (e.g. 'German'). The agent defaults to "
            "responding in this language unless the user writes in another language."
        ),
    )
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "model": "gpt-4o-mini",
                "messages": [
                    {"role": "system", "content": "You are concise."},
                    {"role": "user", "content": "Explain test driven development."},
                ],
                "creativity": "medium",
                "max_tokens": 300,
                "stream": False,
                "enabled_tools": ["Vereinfachen"],
                "assistant_id": "assistant-123",
                "data_sources": [
                    {
                        "title": "Policy-Handbook.pdf",
                        "content": "Document content...",
                        "metadata": {
                            "mime_type": "application/pdf",
                            "size": 123456,
                            "source": "upload",
                        },
                    }
                ],
            }
        }
    )


class ChatCompletionChoice(BaseModel):
    index: int
    message: ChatCompletionMessage
    finish_reason: str | None = Field(
        None, description="Why the model stopped generating"
    )
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "index": 0,
                "message": {
                    "role": "assistant",
                    "content": "TDD ensures code correctness, guides design, and enables refactoring.",
                },
                "finish_reason": "stop",
            }
        }
    )


class Usage(BaseModel):
    prompt_tokens: int = Field(
        ..., description="Number of tokens in the prompt/messages"
    )
    completion_tokens: int = Field(
        ..., description="Number of tokens generated by the model"
    )
    total_tokens: int = Field(..., description="Total tokens consumed")
    cache_read_tokens: int = Field(
        default=0, ge=0, description="Cached input tokens, included in prompt_tokens"
    )
    context_tokens: int | None = Field(
        None,
        description="Tokens in the context after the final model invocation",
    )
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "prompt_tokens": 120,
                "completion_tokens": 85,
                "total_tokens": 205,
                "context_tokens": 205,
            }
        }
    )


class ChatCompletionResponse(BaseModel):
    id: str = Field(..., description="Unique ID for this completion")
    object: str = Field("chat.completion", description="Type of object returned")
    created: int = Field(..., description="Unix timestamp for creation")
    choices: list[ChatCompletionChoice] = Field(
        ..., description="List of completion choices"
    )
    usage: Usage = Field(..., description="Token usage information")
    error: ProviderErrorPayload | None = Field(
        None,
        description=(
            "Structured provider error; present when finish_reason is 'error'"
        ),
    )
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "id": "chatcmpl-xyz",
                "object": "chat.completion",
                "created": 1710000000,
                "choices": [
                    {
                        "index": 0,
                        "message": {
                            "role": "assistant",
                            "content": "TDD improves reliability, supports refactoring, and documents behavior.",
                        },
                        "finish_reason": "stop",
                    }
                ],
                "usage": {
                    "prompt_tokens": 50,
                    "completion_tokens": 25,
                    "total_tokens": 75,
                },
            }
        }
    )


class ChatCompletionDelta(BaseModel):
    """Incremental content update for streaming responses"""

    role: Literal["system", "user", "assistant"] | None = Field(
        None,
        description="Role indicated when provided (assistant only after initial chunk)",
    )
    content: str | None = Field(None, description="New content for this chunk")
    tool_calls: list[dict] | None = Field(None, description="Tool call information")
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "role": "assistant",
                "content": "TDD ensures code quality",
                "tool_calls": [],
            }
        }
    )


class ChatCompletionChunkChoice(BaseModel):
    """A single choice in a streaming chunk"""

    delta: ChatCompletionDelta = Field(..., description="Partial message update")
    index: int = Field(..., description="Choice index, always 0 for single-stream")
    finish_reason: str | None = Field(
        None, description="Why the stream stopped for this choice"
    )
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "delta": {"role": "assistant", "content": "TDD", "tool_calls": []},
                "index": 0,
                "finish_reason": None,
            }
        }
    )


class ChatCompletionChunk(BaseModel):
    """Streaming chunk of chat completion, in ndjson format"""

    id: str = Field(..., description="Same ID as the full completion request")
    object: Literal["chat.completion.chunk"] = Field(
        "chat.completion.chunk", description="Type of object returned"
    )
    created: int = Field(..., description="Unix timestamp for chunk creation")
    choices: list[ChatCompletionChunkChoice] = Field(
        ..., description="List of partial choices for this chunk"
    )
    usage: Usage | None = Field(
        None, description="Token usage information; present on the final chunk"
    )
    error: ProviderErrorPayload | None = Field(
        None,
        description=(
            "Structured provider error; present on the final chunk when "
            "finish_reason is 'error'"
        ),
    )
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "id": "chatcmpl-xyz",
                "object": "chat.completion.chunk",
                "created": 1710000001,
                "choices": [
                    {
                        "delta": {
                            "role": "assistant",
                            "content": "TDD",
                            "tool_calls": [],
                        },
                        "index": 0,
                        "finish_reason": None,
                    }
                ],
            }
        }
    )


class ToolInfo(BaseModel):
    """Detailed information about a tool."""

    id: str = Field(..., description="Tool ID.")
    name: str = Field(..., description="Tool name.")
    description: str = Field(..., description="Description of the tool.")
    mcp_source: str | None = Field(
        default=None,
        description="MCP source/server identifier if the tool comes from MCP.",
    )
    mcp_scope: str | None = Field(
        default=None,
        description="Optional MCP scope/group (e.g. jira, confluence).",
    )
    mcp_group: str | None = Field(
        default=None,
        description="Optional group for grouping tools from this MCP source in the frontend (e.g. jira, confluence).",
    )
    # Optionally, add more fields like parameters if needed
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "id": "WEB_SEARCH",
                "name": "Web Search",
                "description": "Search the municipal website for information.",
                "mcp_source": None,
                "mcp_scope": None,
                "mcp_group": None,
            }
        }
    )


class ToolListResponse(BaseModel):
    """Response model for listing available tools with details."""

    tools: list[ToolInfo] = Field(
        ..., description="List of available tools with details."
    )
    internal_tool_ids: list[str] = Field(
        default_factory=list,
        description="Ids of tools the agent uses internally (e.g. planning, scratch files); not shown to users as activity.",
    )
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "tools": [
                    {
                        "id": "WEB_SEARCH",
                        "name": "Web Search",
                        "description": "Search the municipal website for information.",
                        "mcp_group": None,
                    }
                ]
            }
        }
    )


class AdminMCPToolInfo(BaseModel):
    """Discovered tool metadata and its effective policy state."""

    name: str
    group: str = Field(..., description="Tool group as shown to users.")
    description: str
    permitted: bool
    deployment_permitted: bool
    admin_permitted: bool


class AdminMCPToolPolicyRequest(BaseModel):
    """Complete administrative selection for one configured MCP source."""

    allowed_tools: list[str]

    @field_validator("allowed_tools")
    @staticmethod
    def validate_allowed_tools(value: list[str]) -> list[str]:
        """Canonicalize exact MCP names while rejecting malformed strings."""
        if any(
            not name or name != name.strip() or not name.isprintable() for name in value
        ):
            raise ValueError(
                "Tool names must be non-empty and contain no surrounding or control whitespace"
            )
        return sorted(set(value))


class AdminMCPSourceInfo(BaseModel):
    """Inventory and policy state for one configured MCP source."""

    id: str
    group: str = Field(
        ..., description="Default group of this source's tools; the id if unset."
    )
    display_name: str | None
    discovery_status: Literal["available", "unavailable"]
    allowlist_configured: bool
    admin_policy_configured: bool
    admin_allowed_tools: list[str] | None
    policy_updated_at: datetime | None
    policy_updated_by: str | None
    tools: list[AdminMCPToolInfo]
    missing_allowed_tools: list[str] | None
    missing_admin_allowed_tools: list[str] | None


class AdminMCPSourceListResponse(BaseModel):
    """MCP inventory response returned to administrators."""

    sources: list[AdminMCPSourceInfo]


class AssistantDraftRequest(BaseModel):
    """Request model for generating an assistant draft from a prompt seed.

    The input is a short description or rough system prompt that is expanded
    into a full assistant system prompt before title and description are generated.
    """

    prompt_seed: str = Field(
        ...,
        description="Short description or rough system prompt to expand into a complete assistant draft.",
    )


class AssistantDraftResult(BaseModel):
    """Result model for assistant draft generation."""

    system_prompt: str = Field(
        ..., description="The original system prompt for the assistant."
    )
    description: str = Field(
        ..., description="Generated description for the assistant."
    )
    title: str = Field(..., description="Generated title for the assistant.")


ComplianceCategoryId = Literal[
    "migration_asylum_border",
    "public_services_access",
    "hr_employment",
    "education",
]
ComplianceStatus = Literal["passed", "high_risk_detected", "error"]
COMPLIANCE_STATUS_PASSED: Final[ComplianceStatus] = "passed"
COMPLIANCE_STATUS_HIGH_RISK_DETECTED: Final[ComplianceStatus] = "high_risk_detected"
COMPLIANCE_STATUS_ERROR: Final[ComplianceStatus] = "error"


class ComplianceCheckRequest(BaseModel):
    """System prompt to screen for EU AI Act high-risk use cases."""

    system_prompt: str = Field(
        ..., min_length=1, description="Assistant system prompt to evaluate."
    )


class ComplianceCategoryResult(BaseModel):
    """Result of one EU AI Act high-risk category evaluation."""

    category: ComplianceCategoryId
    status: ComplianceStatus
    reasoning: str | None = Field(
        None,
        description="Concise explanation when the category was identified as high risk.",
    )


class ComplianceCheckResponse(BaseModel):
    """Aggregated EU AI Act high-risk screening result."""

    overall_status: ComplianceStatus
    results: list[ComplianceCategoryResult]
    prompt_hash: str | None = Field(
        None,
        description="SHA-256 hash of the screened system prompt.",
    )


class ChatTitleTurn(BaseModel):
    """A completed user/assistant turn used as context for title generation."""

    query: str = Field(..., description="The user's message in this turn.")
    answer: str = Field(..., description="The assistant's answer in this turn.")


class ChatTitleRequest(BaseModel):
    """Request model for generating a chat title based on the last turn."""

    conversation_id: str = Field(
        ...,
        description="Stable client-generated id used as the LangGraph checkpoint thread id.",
    )
    query: str = Field(
        ..., description="The user's last question or message in the chat."
    )
    answer: str = Field(..., description="The assistant's last answer in the chat.")
    system_message: str | None = Field(
        None,
        description="Optional system message that was used for the chat.",
    )
    current_title: str | None = Field(
        None,
        description=(
            "The chat's current title, if any. When present, the model decides "
            "whether to keep it or propose a new one."
        ),
    )
    previous_turns: list[ChatTitleTurn] | None = Field(
        None,
        description=(
            "Prior completed turns (oldest first), excluding the current query/answer. "
            "Only the most recent turns are considered."
        ),
    )
    language: str | None = Field(
        None,
        description=(
            "ISO 639 language code of the user's interface language. "
            "The generated title must be written in this language."
        ),
    )


class ChatTitleResult(BaseModel):
    """Result model for chat title generation."""

    title: str = Field(..., description="Normalized, human-readable chat title.")


class ConversationRenameRequest(BaseModel):
    """A manually supplied conversation title."""

    title: str = Field(min_length=1, description="New human-readable chat title.")

    @field_validator("title", mode="before")
    @staticmethod
    def normalize_title(value: object) -> object:
        if isinstance(value, str):
            return value.strip().replace("\r", " ").replace("\n", " ")
        return value


class ConversationAssistantRebindRequest(BaseModel):
    """Target assistant for re-binding an existing conversation."""

    assistant_id: str = Field(
        ...,
        min_length=1,
        description="ID of the assistant the conversation should be associated with.",
    )


class ConversationFavoriteRequest(BaseModel):
    """Whether the conversation should be protected as a user favorite."""

    favorite: bool


class ConversationMetadata(BaseModel):
    """One row of the caller's conversation list (metadata only, no messages)."""

    assistant_id: str | None = Field(
        default=None,
        description="Assistant associated with this conversation, or null for ordinary chats.",
    )
    conversation_id: str = Field(
        ..., description="LangGraph checkpoint thread id for the conversation."
    )
    title: str = Field(..., description="Human-readable chat title.")
    created_at: datetime = Field(
        ..., description="When the conversation row was first created."
    )
    updated_at: datetime = Field(
        ...,
        description="Last activity timestamp used to order the conversation history.",
    )
    document_ids: list[str] = Field(
        default_factory=list,
        description="Saved document selection, including IDs that may no longer be available.",
    )
    document_names: dict[str, str] = Field(
        default_factory=dict,
        description="Original filenames of selected documents, retained after deletion.",
    )
    approved_images: list[str] = Field(
        default_factory=list,
        description="Image URLs the user approved for rendering in this conversation.",
    )
    rejected_images: list[str] = Field(
        default_factory=list,
        description="Image URLs the user declined; they render as plain text in this conversation.",
    )
    favorite: bool = Field(
        default=False,
        description="Whether the user has favorited this conversation.",
    )

    @field_validator("title", mode="before")
    @staticmethod
    def parse_title(value: str | None) -> str:
        """Normalize title to a single line with no leading/trailing whitespace and convert None to default title"""
        if not value:
            return "Neuer Chat"
        return value.strip().replace("\n", " ")


class ApprovedImagesUpsertRequest(BaseModel):
    """Wholesale replacement of a conversation's image decision lists."""

    approved_images: list[str] = Field(
        default_factory=list,
        max_length=100,
        description="Full list of approved image URLs.",
    )
    rejected_images: list[str] = Field(
        default_factory=list,
        max_length=100,
        description="Full list of rejected image URLs.",
    )

    @field_validator("approved_images", "rejected_images")
    @classmethod
    def validate_urls(cls, value: list[str]) -> list[str]:
        for url in value:
            if len(url) > 2048:
                raise ValueError("Image URL exceeds 2048 characters")
        return value


class ModelsDTO(BaseModel):
    id: str = Field(..., description="Identifier of the model/deployment")
    # Deprecated transition alias of `id`, kept so frontends cached by the
    # service worker keep working against a updated core. Remove once old
    # frontends are no longer in circulation.
    llm_name: str | None = Field(
        None, description="Deprecated alias of `id`", deprecated=True
    )
    display_name: str | None = Field(
        None, description="Human-readable model name; clients fall back to id"
    )
    max_output_tokens: PositiveInt | None = Field(
        None, description="Maximum tokens the model can generate"
    )
    max_input_tokens: PositiveInt | None = Field(
        None, description="Maximum tokens the model can receive as input"
    )
    context_warning_threshold_percent: int = Field(
        75,
        description="Context usage percent at which the frontend shows a soft warning",
    )
    context_critical_threshold_percent: int = Field(
        90,
        description="Context usage percent at which the frontend shows an explicit nudge",
    )
    description: str | None = Field(None, description="Human-readable summary")
    short_description: str | None = Field(
        None, description="One-line summary of what the model is best suited for"
    )
    input_cost_per_token: Decimal | None = Field(
        None, description="Input pricing information per token"
    )
    output_cost_per_token: Decimal | None = Field(
        None, description="Output pricing information per token"
    )
    supports_reasoning: bool | None = Field(
        None, description="Whether enhanced reasoning is available"
    )
    supported_reasoning_efforts: list[ReasoningEffort] | None = Field(
        None, description="Reasoning efforts the model accepts, if known"
    )
    default_reasoning_effort: ReasoningEffort | None = Field(
        None, description="Reasoning effort used when a request sets none"
    )
    knowledge_cut_off: str | None = Field(
        None, description="Last known training data cutoff for the model"
    )


class ReleaseNoteDTO(BaseModel):
    """A release note exposed to the frontend."""

    version: str
    content: str


class ClassificationLevelDTO(BaseModel):
    """One configurable classification level exposed to clients."""

    id: str = Field(
        description="Stable identifier referenced by stored classifications and configuration."
    )
    value: int = Field(
        description="Comparable rank of the level; higher means more sensitive."
    )
    title: str = Field(description="Human-readable level name.")
    description: str | None = Field(
        None, description="Longer explanation of what belongs in this level."
    )
    info_url: str | None = Field(None, description="Link to guidance about this level.")
    icon: str | None = Field(
        None,
        description="Fluent icon slug. Unknown slugs fall back to a default icon in the frontend.",
    )
    color: ClassificationColor = Field(
        "neutral", description="Semantic color role used by the frontend."
    )
    supported: bool = Field(
        True,
        description="False keeps existing classifications readable but disallows new final assignments. Document review may accept unsupported personal-data source levels.",
    )


class ClassificationSchemeDTO(BaseModel):
    """Levels of one classification dimension, ordered by value."""

    levels: list[ClassificationLevelDTO] = Field(default_factory=list)


class ClassificationsDTO(BaseModel):
    """Deployment-defined confidentiality and personal-data catalogs."""

    confidentiality: ClassificationSchemeDTO = Field(
        default_factory=ClassificationSchemeDTO
    )
    personal_data: ClassificationSchemeDTO = Field(
        default_factory=ClassificationSchemeDTO
    )


class AnnouncementDTO(BaseModel):
    id: str = Field(
        ...,
        description="Stable identifier of this announcement. Changes with the message or its start, so clients can remember dismissals per announcement.",
    )
    message: str = Field(
        ...,
        description="Announcement text. Supports Markdown bold, italic and links.",
    )


class WarningAnnouncementDTO(AnnouncementDTO):
    closable: bool = Field(
        ...,
        description="Whether users can close the warning; otherwise it stays visible.",
    )


class AnnouncementsResponse(BaseModel):
    info: AnnouncementDTO | None = Field(
        None, description="Active info, for example about a new model."
    )
    warning: WarningAnnouncementDTO | None = Field(
        None, description="Active warning, for example about maintenance or an outage."
    )


class ConfigResponse(BaseModel):
    env_name: str = "MUCGPT"
    alternative_logo: bool = False
    models: list[ModelsDTO] = Field(
        default_factory=list,
        description="List of configured language models",
    )
    app_version: str
    core_version: str
    frontend_version: str
    assistant_version: str
    release_notes: list[ReleaseNoteDTO] = Field(
        default_factory=list,
        description="Configured release notes, ordered from newest to oldest.",
    )
    document_processing_enabled: bool = Field(
        False,
        description="Whether document upload and parsing is enabled. True when a parser backend (e.g. Xberg) is configured.",
    )
    transcription_enabled: bool = Field(
        False,
        description="Whether browser-based audio transcription is available in the frontend. Only true when TRANSCRIPTION_ENABLED is set and a TRANSCRIPTION_MODEL is configured. Transcription itself runs fully client-side; no audio is sent to the backend.",
    )
    transcription_model: str | None = Field(
        None,
        description="The single browser-based transcription model used by all users. The id must match an entry of the frontend's transcription model list; unset or unknown ids disable transcription in the frontend. There is no default — core and frontend are updated in sync.",
    )
    ai_act_compliance_check_enabled: bool = Field(
        True,
        description="Whether the AI Act compliance check workflow is enabled in the frontend assistant editor and discovery UI.",
    )
    classifications: ClassificationsDTO = Field(
        default_factory=ClassificationsDTO,
        description="Deployment-defined confidentiality and personal-data levels, ordered by value. Empty when a dimension is not configured.",
    )
    footer_link_url: str | None = Field(
        None,
        description="URL for the footer link.",
    )
    footer_label: str | None = Field(
        None,
        description="Label for the footer link.",
    )
    faq_url: str | None = Field(
        None,
        description="URL for the FAQ link.",
    )
    incident_report_url: str | None = Field(
        None,
        description="URL for the incident report link.",
    )
    feature_request_url: str | None = Field(
        None,
        description="URL for the feature request link.",
    )
    contact_mail_url: str | None = Field(
        None,
        description="URL for the contact mail link.",
    )
    admin_role: str | None = Field(
        None,
        description="SSO role that grants administrator access in the frontend.",
    )
    ad2image_url: str | None = Field(
        None,
        description="Base URL of the ad2image service for Gravatar-compatible avatar images.",
    )
    owner_profile_url_template: str | None = Field(
        None,
        description="Template for assistant owner profile links. The '{uid}' placeholder is replaced with the owner user ID.",
    )
    canvas_content_max_chars: int = Field(
        default=CANVAS_CONTENT_MAX_CHARS,
        description="Maximum persisted canvas content length in characters.",
    )
    canvas_editor_max_chars: int = Field(
        default=CANVAS_EDITOR_MAX_CHARS,
        description="Maximum canvas editor input length in characters.",
    )
    canvas_export_image_max_bytes: int = Field(
        default=CANVAS_EXPORT_IMAGE_MAX_BYTES,
        description="Maximum size in bytes of a single canvas image the export embeds; oversized images degrade to their description.",
    )
    canvas_allowed_html_tags: list[str] = Field(
        default_factory=lambda: sorted(CANVAS_ALLOWED_HTML_TAGS),
        description="HTML tag names allowed inside canvas markdown (e.g. <u> for underline). The frontend sanitizer escapes every other raw HTML tag to literal text.",
    )
    allowed_link_domains: list[str] = Field(
        default_factory=lambda: sorted(ALLOWED_LINK_DOMAINS),
        description="Glob-style host patterns whose links are rendered clickable without URL sanitization ('*' matches any sequence of characters, everything else is literal, matched in full against the URL hostname). All other links lose query string, fragment and userinfo but stay clickable.",
    )
