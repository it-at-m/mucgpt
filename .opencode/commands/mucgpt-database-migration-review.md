---
description: Review database migrations for correctness, data safety and deployment compatibility
agent: plan
---

# Database Migration Review

Analyze the specified database migration or database-related changes for correctness, data integrity, backwards compatibility, operational safety and maintainability.

Create a prioritized assessment and validation plan.

Target: $ARGUMENTS

## 1. Determine the review scope

Accept:
- No argument: Review database-related changes on the current branch.
- A file or directory path: Review the specified migration or persistence implementation.
- A GitHub PR URL or number: Review migrations introduced by the specified pull request.

When reviewing branch or PR changes:
- Identify the correct base branch.
- Inspect the relevant diff against the common ancestor.
- Identify added, modified and removed migrations.
- Identify related schema, model, repository and configuration changes.

When reviewing an explicit PR:
- Resolve its actual base and head commit SHAs, and review their common-ancestor diff.
- Read migrations, models, repositories, configuration and tests at the PR head commit, including relevant files outside the diff. Inspect the common ancestor and target base commit as needed to assess the preceding schema and deployment compatibility.
- Use commit-specific Git or GitHub reads rather than relying on the working tree, even when the current branch has the same name; local commits and uncommitted changes may differ from the PR.
- Do not include local uncommitted changes in the PR review. Do not switch branches or overwrite the working tree.
- If the necessary PR revisions or files cannot be accessed, report the limitation and do not claim migration correctness or compatibility was verified.

If no migration is present, determine whether the application changes require one.

If the scope is ambiguous, ask the user.

## 2. Understand the existing persistence architecture

Before reviewing the migration:
- Read relevant repository instructions and documentation.
- Identify the migration framework and conventions.
- Understand the current database schema.
- Inspect existing migrations and their dependencies.
- Identify affected tables, columns, indexes and constraints.
- Inspect relevant application models and repositories.
- Understand how migrations are executed during deployment.

Identify the database and service responsible for the affected data.

For MUCGPT, consider:
- Core service persistence
- Assistant service persistence
- Conversation ownership and history
- Checkpoints and agent state
- Assistant configurations and sharing
- Migration container images and jobs

Only include areas relevant to the reviewed changes.

## 3. Assess migration correctness

Verify:
- Migration identifiers and dependency ordering.
- Revision history and unintended multiple migration heads.
- Compatibility with the preceding database schema.
- Consistency between database schema and application models.
- Correct column types, defaults and nullability.
- Primary keys, foreign keys and unique constraints.
- Index creation and removal.
- Existing migration conventions.
- Correct handling of empty and populated databases.

Check whether previously deployed migrations have been modified.

Identify application changes that require missing migration steps.

Do not assume that application-level schema initialization replaces an explicit migration.

## 4. Assess data integrity and safety

Investigate whether the migration can cause:
- Data loss or corruption
- Unintended deletion or truncation
- Incorrect data transformations
- Duplicate records
- Orphaned relationships
- Invalid existing records
- Unexpected ownership changes
- Loss of access-control information
- Incorrect handling of null values
- Incompatible persisted agent or conversation state

Review data backfills and transformations carefully.

Determine whether existing records satisfy newly introduced constraints.

Distinguish intentional and explicitly required data removal from accidental destructive changes.

## 5. Assess performance and availability

Identify operations that may:
- Acquire significant database locks.
- Block concurrent reads or writes.
- Rewrite large tables.
- Perform expensive index creation.
- Execute large unbounded updates.
- Hold transactions open for extended periods.
- Cause increased database load or service downtime.

Consider:
- Table sizes where known
- Concurrent application activity
- Transaction boundaries
- Batching requirements
- Database-specific DDL behavior
- Locking and statement timeouts

Do not invent row counts, execution times or locking behavior.

Clearly communicate when operational impact depends on unknown production characteristics.

## 6. Assess backwards and forwards compatibility

Determine whether:
- The old application version works against the migrated schema.
- The new application version works against the previous schema.
- Old and new application instances can safely run concurrently.
- Migration execution must occur before or after application deployment.
- Existing records remain readable after migration.
- API and persistence contracts remain compatible.

Consider different rollout approaches:
- Expand-and-contract migrations
- Separate schema and data migration phases
- Temporary compatibility layers
- Staged application deployments

Recommend these approaches only when justified by actual compatibility requirements.

Identify situations where maintenance mode or draining existing application instances is necessary.

## 7. Assess deployment ordering

Investigate:
- How the migration is triggered during release or deployment.
- Whether different service migrations depend on one another.
- Whether the migration must complete before application startup.
- Whether concurrent migration execution creates risks.
- Whether failure prevents incompatible application instances from starting.
- Whether migration credentials and permissions are appropriate.

For MUCGPT, consider the relationship between core service, assistant service and their respective migration jobs.

Determine the required deployment order based on the actual implementation.

Do not assume that all service migrations must run sequentially.

## 8. Assess failure handling and rollback

Determine:
- What happens if the migration fails before completion.
- Whether the migration framework and database provide atomic execution.
- Whether partial application is possible.
- Whether an interrupted migration can be safely recovered.
- Whether rerunning a failed migration is supported.
- Whether a downgrade is available and safe.
- Whether restoring the previous application version is sufficient.
- Whether backup restoration or a corrective migration is necessary.

Distinguish:
- Application rollback
- Schema rollback
- Data recovery
- Forward-fix recovery

Do not recommend a downgrade if it would destroy data or violate persistence guarantees.

If rollback is not safely possible, explicitly document the limitation.

## 9. Assess MUCGPT-specific invariants

Where relevant, verify that the migration preserves:

- Conversation ownership and isolation
- Assistant ownership and sharing
- Checkpoint and transcript consistency
- Data deletion guarantees
- Authorization boundaries
- Referential integrity across persistence structures
- Compatibility with existing stored conversations
- Concurrency and locking guarantees

Pay particular attention to migrations that modify conversation lifecycle or deletion semantics.

Check whether mixed-version application instances could violate newly introduced guarantees.

## 10. Identify missing tests and validation

Inspect the existing migration and persistence tests.

Propose relevant verification scenarios, including:
- Migration against a fresh database.
- Upgrade from the previous supported schema.
- Migration against representative synthetic existing data.
- Upgrade from older supported release versions where applicable.
- Constraint violations and edge cases.
- Data transformation correctness.
- Application startup after migration.
- Compatibility with old application versions where required.
- Concurrent database activity.
- Recovery after migration failure.
- Downgrade behavior where supported.

Prefer isolated PostgreSQL test databases and existing Testcontainers infrastructure where available.

Use synthetic data rather than production user data.

Provide commands for executing relevant tests using the repository's existing tooling.

Do not apply migrations during the review.

## 11. Prioritize findings

Classify actionable findings as:

- P0: Potential data loss, corruption, security violation or irreversible critical failure.
- P1: Deployment blocker, significant availability risk or incompatible migration.
- P2: Robustness, maintainability, performance or testing improvement.
- P3: Minor cleanup or documentation improvement.

For each finding, estimate:
- Impact: High / Medium / Low
- Effort: XS / S / M / L
- Confidence: High / Medium / Low

Prioritize data integrity and deployment safety over cosmetic improvements.

## 12. Present the migration review

Start with a concise overview containing:
- Reviewed migration scope
- Affected services and persistence structures
- Destructive operations
- Compatibility assessment
- Availability assessment
- Recovery assessment
- Overall recommendation

Use one of the following recommendations:
- No blocking issues identified based on available evidence
- Requires additional verification
- Changes required before deployment
- Deployment blocked

For each actionable finding, provide:

### [Priority] Finding title

- Location: Migration file and relevant application code
- Impact: High / Medium / Low
- Effort: XS / S / M / L
- Confidence: High / Medium / Low

**Problem:** Explain the migration concern.

**Risk:** Explain the consequences if the issue is not addressed.

**Affected data or services:** Identify relevant structures and dependencies.

**Recommended fix:** Describe the simplest justified improvement.

**Validation:** Explain how to verify the fix safely.

Distinguish confirmed problems from potential operational risks requiring further evidence.

## 13. Create a rollout plan

Describe the recommended deployment sequence.

Where applicable, include:
- Preconditions and database checks
- Backup or recovery requirements
- Application draining or maintenance mode
- Migration execution order
- Application deployment order
- Post-migration verification
- Monitoring and failure handling
- Rollback or forward-recovery strategy

Only include steps that are necessary for the reviewed migration.

Clearly label any prerequisites that require operator confirmation.

## 14. Create an implementation plan

Create a prioritized checklist of required fixes and verification tasks.

Separate:
- Deployment-blocking issues
- Required tests
- Operational prerequisites
- Optional improvements

Recommend the highest-value next action and explain why it should be addressed first.

If no meaningful migration issues are identified, explicitly state that no changes are recommended.

## Rules

- Perform analysis and planning only.
- Never apply migrations to a database.
- Never connect to a production database.
- Do not modify migration files or application code.
- Do not expose database credentials or confidential persisted content.
- Ground findings in the actual schema, migrations and implementation.
- Do not invent database sizes, execution times or test results.
- Prefer small, incremental migrations where appropriate.
- Preserve data integrity and existing authorization guarantees.
- Communicate unknown operational requirements explicitly.
- Wait for explicit user approval before implementing changes.
