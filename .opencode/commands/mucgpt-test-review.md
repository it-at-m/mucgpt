---
description: Review test coverage and quality and propose targeted test improvements
agent: plan
---

# Test Review

Review the test quality and coverage of the selected implementation and create a prioritized plan for meaningful test improvements.

Target: $ARGUMENTS

## 1. Determine the review scope

Accept:
- No argument: Review changes on the current branch.
- A file or directory path: Review the specified implementation.
- A GitHub PR URL or number: Review the specified pull request.

When reviewing a branch or PR:
- Identify the correct base branch.
- Inspect the diff against the common ancestor.
- Include relevant uncommitted changes when reviewing the local branch.
- Identify added, modified and removed functionality.
- Understand the intended behavioral changes.

When reviewing an explicit PR:
- Resolve its actual base and head commit SHAs, and review their common-ancestor diff.
- Read production code, tests, fixtures and other relevant context at the PR head commit, including files outside the diff. Read pre-change versions at the common ancestor when needed.
- Use commit-specific Git or GitHub reads rather than relying on the working tree, even when the current branch has the same name; local commits and uncommitted changes may differ from the PR.
- Do not include local uncommitted changes in the PR review. Do not switch branches or overwrite the working tree.
- If the necessary PR revisions or files cannot be accessed, report the limitation and do not claim their behavior or coverage was verified.

If the scope is ambiguous, ask the user.

## 2. Understand the implementation

Before reviewing tests:
- Inspect the relevant production code.
- Understand its intended behavior and responsibilities.
- Identify inputs, outputs, dependencies and side effects.
- Understand existing project conventions and testing infrastructure.
- Identify business-critical behavior and regression risks.

Read relevant repository instructions and documentation.

## 3. Investigate existing tests

Locate all relevant tests, including tests outside the modified files.

Determine:
- Which behaviors are already covered.
- Which behaviors are not sufficiently covered.
- Whether existing tests remain valid after the changes.
- Whether relevant fixtures, mocks and helpers already exist.
- Whether tests exercise actual behavior or merely implementation details.

Do not propose new tests for scenarios that are already adequately covered.

## 4. Identify missing test scenarios

Evaluate relevant scenarios, including:

- Expected behavior and happy paths
- Edge cases and boundary conditions
- Invalid, empty or missing inputs
- Error handling and failure recovery
- State transitions
- Asynchronous behavior and concurrency
- External service failures
- API contract compatibility
- Authorization and access control
- Data persistence and deletion
- Backwards compatibility
- Regression scenarios

Only propose scenarios relevant to the implementation.

For each missing scenario, explain what could break without the test.

## 5. Assess existing test quality

Identify tests that:
- Are brittle or unnecessarily coupled to implementation details.
- Contain insufficient or meaningless assertions.
- Mock so much behavior that they cannot detect meaningful regressions.
- Duplicate existing test coverage.
- Depend on execution order, timing or shared state.
- Hide failures through overly broad exception handling.
- Are unnecessarily complex or difficult to maintain.

Suggest improvements only when they provide demonstrable value.

Do not weaken meaningful assertions or remove tests merely to make the suite pass.

## 6. Consider MUCGPT-specific testing concerns

Where relevant, evaluate:

### Frontend
- React component behavior and user interactions
- Loading, empty and error states
- State management
- Streaming and interrupted responses
- API mocking consistency
- Translations and accessibility

### Backend
- FastAPI endpoint behavior
- Request and response validation
- Authentication and authorization
- Database transactions and persistence
- External service error handling
- Asynchronous execution

### Agent and MCP functionality
- Tool selection and execution
- Tool failures and malformed responses
- Streaming event contracts
- Cancellation and interruption
- Permission and data protection boundaries

### Cross-service behavior
- Frontend/backend contract compatibility
- End-to-end user workflows
- Configuration-dependent behavior

Prefer deterministic tests using mocked model responses over assertions about unpredictable LLM-generated text.

Only include concerns relevant to the reviewed changes.

## 7. Select the appropriate test level

For each proposed test, decide whether it should be a:

- Unit test
- Component test
- Integration test
- End-to-end test

Prefer the simplest test level that reliably verifies the behavior.

Do not introduce expensive end-to-end tests when a focused unit or integration test is sufficient.

Use integration tests when behavior depends on real service boundaries, database semantics or concurrency guarantees that mocks cannot reliably verify.

## 8. Prioritize findings

Classify findings as:

- P0: Missing coverage for critical security, data loss or correctness risks.
- P1: Missing coverage for important behavior or likely regressions.
- P2: Incomplete edge-case coverage or meaningful test quality improvements.
- P3: Optional improvements or minor test cleanup.

Estimate implementation effort as XS / S / M / L.

Prioritize based on actual risk and value, not the number of uncovered lines.

## 9. Present findings

Start with a concise overview containing:
- Reviewed scope
- Relevant existing tests
- Missing test scenarios
- Test quality concerns
- Overall assessment

For each actionable finding, provide:

### [Priority] Finding title

- Location: Relevant production code
- Test file: Existing or proposed test file
- Test type: Unit / Component / Integration / E2E
- Effort: XS / S / M / L

**Coverage gap:** Describe the currently unverified behavior.

**Risk:** Explain what regression could go unnoticed.

**Recommended test:** Describe the scenario to test, including setup, action and expected outcome.

**Existing patterns:** Reference reusable fixtures, helpers or similar tests where available.

Clearly distinguish verified coverage from assumptions.

## 10. Create a test implementation plan

Create a prioritized checklist of test improvements.

- Group related scenarios.
- Reuse existing test infrastructure.
- Address high-risk behavior first.
- Identify tests that should be added, updated or removed.
- Keep the proposed test suite maintainable.
- Avoid redundant scenarios.

Provide the exact commands to run the relevant tests using the repository's existing tooling.

Do not claim tests were executed or passed unless they were actually run.

## 11. Recommend a starting point

Recommend the single highest-value test improvement.

Explain:
- Why this test should be implemented first.
- Which behavior it protects.
- Which file it belongs in.
- How to verify it successfully.

## Rules

- Perform analysis and planning only.
- Do not modify production code or test files.
- Do not run tests against production services or data.
- Prefer meaningful behavioral coverage over coverage percentages.
- Do not invent coverage metrics or test results.
- Respect existing testing conventions.
- Reuse fixtures and helpers instead of introducing unnecessary infrastructure.
- Avoid speculative, redundant or excessively granular tests.
- Do not lower existing coverage thresholds.
- Communicate uncertainty explicitly.
- Wait for user approval before implementing changes.
