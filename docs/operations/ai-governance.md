# AI Governance And Assistant Compliance Checks

MUCGPT includes an optional governance workflow for screening assistant system
prompts against selected EU AI Act high-risk use cases. The workflow supports
review and accountability when assistants are created or changed. It does not
make a legal determination, replace qualified legal review, or guarantee that
an assistant is compliant.

## What The Check Covers

The screening evaluates the assistant's **system prompt** independently against
four categories:

| Category ID               | Area                                  |
| ------------------------- | ------------------------------------- |
| `migration_asylum_border` | Migration, asylum, and border control |
| `public_services_access`  | Access to essential public services   |
| `hr_employment`           | Employment and workforce decisions    |
| `education`               | Education and vocational training     |

Each category returns `passed` or `high_risk_detected`. The overall result is
`high_risk_detected` if any category detects a high-risk use case. A failed model
call produces `error` and cannot be persisted as a verified assistant version.

The core-service includes a SHA-256 `prompt_hash` in its result. When
`compliance_require_verification` is enabled, the assistant-service verifies
that the hash matches the exact screened prompt; changing whitespace or wording
then requires a new check. When verification is disabled, the assistant-service
does not enforce the hash comparison or require a new result after prompt
changes.

## End-To-End Flow

The frontend starts the check while an assistant is being created or edited. The
core-service runs the four category checks in parallel using the configured
internal task model. A successful result is returned to the frontend and, when
enabled, cached in Redis for server-side verification. The core-service flag
controls whether the frontend check is available; `compliance_require_verification`
independently controls whether the assistant-service requires a verified result.
If the check is disabled while strict verification is enabled, creating an
assistant or changing its prompt is rejected rather than saved normally.

```mermaid
flowchart TD
    A[Create assistant or change system prompt] --> B{Core compliance check enabled?}
    B -- No --> C{Strict verification required?}
    C -- No --> D[Save without compliance result]
    C -- Yes --> E[Save rejected: verified result required]
    B -- Yes --> F[Frontend requests compliance check]
    F --> G[Core-service hashes prompt]
    G --> H[Run four category checks in parallel]
    H --> I{Any category high risk?}
    I -- No --> J[overall_status: passed]
    I -- Yes --> K[overall_status: high_risk_detected]
    H -. model or service failure .-> L[overall_status: error]
    J --> M[Return result with prompt_hash]
    K --> M
    L --> M
    M --> N[Cache result by prompt hash when enabled]
    N --> O[Frontend displays result and asks user to confirm review]
    O --> P[Frontend submits result with create/update request]
    P --> Q[Assistant-service verifies hash and authoritative cache entry]
```

The check is advisory until the assistant-service accepts the result as
authoritative for the submitted prompt. A frontend result alone is not trusted.

## Verification Flow

`COMPLIANCE_REQUIRE_VERIFICATION` is enabled by default in the assistant-service.
In strict mode, creating an assistant or updating its system prompt requires a
successful result that matches the current prompt and the authoritative cached
payload.

```mermaid
sequenceDiagram
    participant U as User
    participant FE as Frontend
    participant Core as Core-service
    participant Redis as Redis/Valkey
    participant Asst as Assistant-service
    participant DB as PostgreSQL

    U->>FE: Run check for system prompt
    FE->>Core: POST /api/backend/v1/compliance/check
    Core->>Core: SHA-256(system_prompt)
    Core->>Core: Evaluate four categories
    Core->>Redis: Cache result by prompt hash
    Core-->>FE: Result + prompt_hash
    U->>FE: Confirm review and save
    FE->>Asst: Create/update + compliance result
    Asst->>Redis: Read authoritative result
    Redis-->>Asst: Cached result
    Asst->>Asst: Compare hash and complete payload
    Asst->>DB: Persist immutable assistant version
    DB-->>Asst: Version state
    Asst-->>FE: Assistant response
```

The assistant-service rejects a result when its prompt hash is wrong, its cache
entry is missing or malformed, or its payload differs from the cached result.
Results with `overall_status: error` cannot be saved. When strict verification is
disabled, the supplied result is accepted without Redis verification; this is
intended only for controlled development or migration scenarios.

## Version Lifecycle

Assistant versions are immutable. The compliance result and lifecycle state are
stored on the version that was screened, not on a mutable assistant-level record.

| Compliance result                                                    | Initial version state  | Meaning                                                                                   |
| -------------------------------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------- |
| No high-risk category detected                                       | `active`               | The version can be used according to normal access rules.                                 |
| At least one high-risk category detected, with legal review enabled  | `pending_legal_review` | The version is held for an administrator/legal decision.                                  |
| At least one high-risk category detected, with legal review disabled | `active`               | The result is persisted, but the version remains usable according to normal access rules. |
| Check failed                                                         | Not persisted          | The version cannot be saved as verified.                                                  |

```mermaid
stateDiagram-v2
    [*] --> active: verified result passed
    [*] --> pending_legal_review: high risk + legal review enabled
    [*] --> active: high risk + legal review disabled
    active --> active: metadata update / same prompt
    active --> pending_legal_review: changed prompt + high risk + legal review enabled
    active --> active: changed prompt + high risk + legal review disabled
    active --> active: changed prompt + passed result
    pending_legal_review --> active: administrator approves
    pending_legal_review --> inactive: administrator deactivates
    active --> inactive: administrator deactivates
    inactive --> active: administrator reactivates
```

An administrator decision appends another immutable version rather than
mutating the reviewed version. The review queue is available through the admin
API at `GET /api/admin/assistant/review`, and decisions are recorded with
`PATCH /api/admin/assistant/{assistant_id}/state`. The Compose gateway routes
`/api/admin/**` to the assistant service without rewriting the path.

The same endpoint lets administrators change the status at any time: an active
version can be deactivated and an inactive version can be reactivated without
going through the review queue. `pending_legal_review` is assigned only by the
compliance screening and cannot be set manually, and an unchanged state is
rejected. Every change requires a reason that is stored on the new version and
in the audit trail together with the acting account. That note is administrative
data and is not returned to non-administrators. Deactivation blocks use but
deletes neither chats nor subscriptions nor the configuration.

### Unchanged Prompts

An active version with the same exact prompt hash represents a verified decision
only if it was saved while `compliance_require_verification` was enabled.
Versions saved while verification was disabled are not retroactively verified
when the setting is enabled later. **Migration caveat:** such a version may still
contain a persisted result with a prompt hash. A metadata-only update can inherit
that result without verifying it again. Review existing versions with hash-bearing
results before relying on strict verification. Metadata-only updates to an
active, verified version inherit its persisted compliance result and do not
depend on the short-lived Redis cache. This avoids invalidating an approved
version merely because its name, description, tools, or sharing metadata changed.

If the system prompt changes, the previous result is not reused. A new check is
required in strict mode, even when the new prompt looks similar to the old one.

## Configuration

### Core-Service

The core-service controls whether the frontend workflow is exposed:

```yaml
ai_act_compliance_check_enabled: true
```

The corresponding environment variable is
`MUCGPT_CORE_AI_ACT_COMPLIANCE_CHECK_ENABLED=true`.

The core-service also controls result caching. The cache is keyed by prompt hash
and is a verification aid, not the system of record:

```yaml
compliance_cache_enabled: true
compliance_cache_ttl_seconds: 1800
```

### Assistant-Service

The assistant-service controls whether submitted results must be verified:

```yaml
compliance_require_verification: true
```

The corresponding environment variable is
`MUCGPT_ASSISTANT_COMPLIANCE_REQUIRE_VERIFICATION=true`.

Strict verification depends on the authoritative Redis entry written by the
core-service after a check. Keep `compliance_cache_enabled` enabled and Redis
reachable. If caching is disabled, no entry is written; if a result's entry has
expired after `compliance_cache_ttl_seconds`, or Redis is unavailable, creating
a new assistant or submitting a result for a changed prompt fails with HTTP 422. Metadata-only updates to an unchanged prompt with an active approval skip
the cache lookup and can still be saved.

It separately controls whether a persisted high-risk result requires an
administrator/legal decision before the version can be used:

```yaml
compliance_require_legal_review: true
```

The corresponding environment variable is
`MUCGPT_ASSISTANT_COMPLIANCE_REQUIRE_LEGAL_REVIEW=true`. This setting defaults
to `true`. When set to `false`, high-risk results are still persisted, but the
version remains `active`. It does not disable strict verification or permit
results with `overall_status: error` to be saved.

The persisted version in PostgreSQL is the source of truth for the compliance
result and lifecycle state. Redis entries may expire; unchanged active prompts
remain usable because their persisted result is inherited during metadata-only
updates.

## Operational Responsibilities

- **Assistant authors**: describe the intended use accurately, run the check for
  the current prompt, read the findings, and confirm that the result was reviewed
  before saving.
- **Administrators/legal reviewers**: when legal review is enabled, inspect every
  version in `pending_legal_review`, record a reason, and explicitly approve or
  deactivate it. Approval is a governance decision, not an automatic model
  conclusion. Outside the queue, administrators may also deactivate an active
  assistant when misuse or a withdrawn approval becomes known, and reactivate it
  once the concern is resolved — always with a recorded reason.
- **Service operators**: keep the internal task model, Langfuse prompts, cache,
  and [observability configuration](./observability.md) available and
  monitored.
- **Prompt maintainers**: evaluate category-prompt changes against the compliance
  dataset before deploying them.

The category prompts are maintained in the core-service prompt pool and can be
evaluated with the compliance experiment documented in
[`mucgpt-core-service/docs/compliance-experiments.md`](https://github.com/it-at-m/mucgpt/blob/main/mucgpt-core-service/docs/compliance-experiments.md).

The committed category prompts are a general example implementation of this
screening. They are not legal advice and not a guarantee of compliance;
deployments can tune or replace them per use case through the Langfuse prompt
configuration. The screening itself stays advisory regardless of the prompts
in use.

## Limitations And Failure Handling

- The check evaluates the system prompt, not future inputs, outputs, tools,
  organizational context, or actual use.
- A `passed` result means no configured category was detected by this screening
  workflow. It does not mean that the assistant is legally cleared.
- With legal review enabled, a `high_risk_detected` result routes the version to
  review; it does not itself prohibit an administrator from approving the version.
- With legal review disabled, a `high_risk_detected` result is persisted on an
  active version and does not create a review-queue entry.
- If the model or compliance service fails, the result is `error` and strict mode
  blocks persistence.
- If Redis is unavailable while verifying a newly checked prompt, strict mode
  blocks persistence. This prevents unverified client-provided results from being
  stored.
- The workflow should be supplemented with organizational policy, risk
  assessment, data protection review, human oversight, and any required legal
  controls.

## Related Documentation

- [Getting Started: configuration setup](./configuration.md)
- [Compliance experiment and evaluation workflow](https://github.com/it-at-m/mucgpt/blob/main/mucgpt-core-service/docs/compliance-experiments.md)
- [User-facing feature overview](../product/features.md)
- [Settings overview: every operator setting](./feature-overview.md)
