---
description: Generate a pull request title and description using the MUCGPT PR template
agent: plan
---

# Pull Request Description Generator

Analyze the current changes and generate an accurate, concise, reviewer-friendly pull request title and description.

Additional context: $ARGUMENTS

## 1. Determine the scope

By default, analyze the current Git branch.

If a PR URL or number is provided, analyze that pull request instead.

Determine:
- Current branch and target base branch
- Existing pull request, if available
- Associated GitHub issues
- Relevant commits
- Complete diff against the common ancestor

If analyzing an existing PR, use its actual base and head commits.

Identify relevant uncommitted changes separately. Do not silently include them in the committed PR scope.

If the base branch cannot be reliably determined, ask the user.

## 2. Gather context

Inspect:
- Actual code changes
- Commit messages
- Associated GitHub issues and discussions
- Existing PR description
- Repository contribution guidelines
- Repository PR template

Locate the current PR template in the repository and use it as the authoritative output format.

If no repository template can be found, use the MUCGPT template provided below.

Use issues and commit messages to understand the motivation, but use the actual diff to determine what has been implemented.

Preserve relevant existing context when updating an existing PR description.

## 3. Understand the changes

Identify:
- The underlying problem and motivation.
- The implemented solution.
- Important behavioral changes.
- Relevant architectural or technical decisions.
- Affected services and components.
- Known limitations or remaining work.

Group related changes logically.

Focus on meaningful changes rather than listing every modified file.

Distinguish intentional behavioral changes from internal refactoring.

## 4. Determine validation status

Inspect:
- Added and modified tests
- Relevant existing tests
- Available CI results
- Test execution results available in the current context

For the validation checklist:
- Mark "Automated tests" as completed only when relevant automated tests have actually been successfully executed.
- Mark "Manual verification" as completed only when manual verification has actually occurred.
- Mark "Not applicable" only when validation is genuinely unnecessary.

Do not mark checkboxes based solely on the existence of tests.

Briefly describe verification results and any relevant checks still pending.

Do not invent test results.

## 5. Identify UI changes

Determine whether the changes affect the user interface or visual behavior.

If applicable:
- Briefly describe the visible changes.
- Include existing screenshots or screencasts if available.
- Otherwise, clearly indicate that screenshots or screencasts still need to be added.

If not applicable, state "Not applicable".

Do not invent screenshots or claim visual verification that has not occurred.

## 6. Determine affected change areas

Select the applicable areas based on the actual diff:

- Frontend
- Core service
- Assistant service
- Migrations / DB
- Infrastructure / Docker / Compose / Keycloak
- CI / CD
- Docs

Mark all applicable checkboxes and leave unrelated checkboxes unchecked.

Consider both direct changes and demonstrable cross-service implications.

## 7. Assess risks and rollout requirements

Identify reviewer- or operator-relevant concerns:

- Breaking changes
- API contract changes
- Database migrations and migration order
- Configuration changes
- Dependency changes
- Deployment requirements
- Rollback limitations
- Authentication and authorization changes
- Data protection implications
- Performance implications
- Potential regressions

Only include relevant concerns.

When no specific concerns are identified, state that explicitly without claiming that the implementation is risk-free.

## 8. Identify related issues

Reference associated GitHub issues where the relationship is established.

Use "Related: #123" for related issues.

Use "Closes: #123" only when the PR fully addresses the corresponding issue.

Support multiple issue references when applicable.

Do not invent issue numbers or infer issue completion solely from a branch name.

If no applicable issue can be identified, use "None" instead of an empty issue reference.

## 9. Generate the PR title

Generate a concise, descriptive title that:
- Reflects the main purpose of the changes.
- Follows existing repository naming conventions.
- Focuses on the outcome rather than implementation details.

Avoid vague titles such as "Fix issues" or "Update code".

## 10. Generate the PR description

Use the repository's current PR template.

If it cannot be located, use the following MUCGPT template:

--- Template start ---
## Summary
What changed?

## Why
Why is this change needed?

## Validation
How was this verified?
- [ ] Automated tests
- [ ] Manual verification
- [ ] Not applicable

## UI Changes (If applicable)
*Please add screenshots or screencasts of any visual changes.*

## Change Areas
- [ ] Frontend
- [ ] Core service
- [ ] Assistant service
- [ ] Migrations / DB
- [ ] Infrastructure / Docker / Compose / Keycloak
- [ ] CI / CD
- [ ] Docs

## Risks / Rollout Notes
Is there anything reviewers or operators should pay attention to?
*Examples: breaking changes, config changes, migration order, deployment considerations, rollback concerns.*

## References
Related: #
Closes: #
--- Template end ---

Replace instructional placeholders with actual information.

Preserve all section headings, their order, and all checkboxes.

Do not omit sections. Use "Not applicable" where appropriate.

Keep each section concise and avoid repeating information across sections.

## 11. Validate the generated description

Before presenting the result:
- Compare every claim against the actual changes.
- Ensure all significant changes are represented.
- Verify that selected change areas are accurate.
- Verify that completed validation checkboxes are supported by evidence.
- Ensure issue references are correct.
- Remove redundant information.
- Communicate known limitations and incomplete work.

## Output

Return:
1. Suggested PR title.
2. Complete PR description in a Markdown code block, ready to copy into GitHub.

Keep additional commentary outside the generated description to a minimum.

## Rules

- Always prefer the repository's current PR template.
- Preserve the template structure and checkboxes.
- Ground all statements in the actual changes.
- Keep descriptions concise, factual and reviewer-oriented.
- Explain why the change is necessary, not just what changed.
- Do not invent requirements, changes, test results or issue references.
- Do not include sensitive information or credentials.
- Do not create, update or publish a pull request.
- Do not modify files, create commits or push changes.
- Generate the description only.
