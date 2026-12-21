---
description: Safely resolve Git merge conflicts while preserving the intentions of both branches
agent: build
---

# Merge Conflict Resolution

Analyze and resolve conflicts in the current Git working tree while preserving intended functionality, existing user changes, and project conventions.

Additional instructions: $ARGUMENTS

## 1. Determine the Git state

Inspect:
- Git status
- Current branch or detached HEAD
- Conflicted files
- Existing staged and unstaged changes
- The Git operation currently in progress

Determine whether the conflicts originate from:
- A merge
- A rebase
- A cherry-pick
- A revert
- Another operation, such as applying a stash

If no conflicts exist, inform the user and stop.

Do not start a new merge or rebase.

Preserve unrelated changes and any conflict resolutions already performed by the user.

## 2. Understand the conflicting changes

For each conflicted file:

- Inspect the working-tree version.
- Inspect the common ancestor and both conflicting versions where available.
- Read relevant commit messages and surrounding implementation.
- Identify related changes in other files.
- Understand the purpose and motivation of each side.

Use Git commands such as:

- git status
- git ls-files -u
- git diff
- git show :1:<path>
- git show :2:<path>
- git show :3:<path>

Handle missing index stages appropriately.

Do not assume what "ours" and "theirs" represent. Verify their meaning for the current Git operation, particularly during rebases.

## 3. Identify the correct resolution

Determine whether the conflicting changes:
- Implement independent functionality.
- Modify the same behavior for different reasons.
- Introduce overlapping or duplicate functionality.
- Rename, move or remove existing functionality.
- Reflect incompatible architectural decisions.

Prefer a semantic resolution that preserves the intended behavior of both sides where possible.

Adapt changes to the resulting implementation rather than mechanically combining conflicting lines.

If one change supersedes another, verify this using the surrounding code, commit history and requirements.

Do not preserve obsolete or incompatible code merely to retain both versions.

## 4. Assess resolution confidence

Classify conflicts internally as:

- High confidence: The intended combined behavior is clear.
- Medium confidence: Further codebase investigation is necessary.
- Low confidence: Multiple incompatible resolutions are plausible.

Resolve high-confidence conflicts directly.

Investigate medium-confidence conflicts until their intended resolution becomes clear.

For low-confidence or materially ambiguous conflicts:
- Explain the competing intentions.
- Describe the available resolution options.
- Recommend an approach where possible.
- Ask the user before resolving the affected conflict.

Continue resolving independent, unambiguous conflicts where safe.

Do not guess when a resolution could discard functionality, data, or important architectural decisions.

## 5. Handle special conflict types

Pay particular attention to:

- Modify/delete conflicts
- Rename conflicts
- Binary files and assets
- File permissions and symlinks
- Dependency manifests
- Dependency lockfiles
- Generated files
- Database migrations
- API contracts
- Configuration files
- Translation files
- Tests

For generated files and lockfiles, prefer regenerating them using the appropriate project tooling when necessary and authorized.

Do not introduce unrelated dependency updates.

Do not silently delete files, choose incompatible migration histories, or arbitrarily select one side of binary conflicts.

Ask the user when intent cannot be established reliably.

## 6. Resolve conflicts

Apply targeted changes to conflicted files.

For each resolution:
- Preserve the intended functionality of both sides where appropriate.
- Follow existing project conventions.
- Reconcile renamed functions, types, imports and dependencies.
- Maintain consistency with changes in related files.
- Preserve relevant tests and assertions.
- Avoid introducing unrelated refactoring.

Remove conflict markers only after resolving the underlying conflict.

If additional changes outside conflicted files are necessary, explain why and obtain approval before modifying them.

Do not overwrite existing user resolutions.

If the user requests analysis only or provides --plan, present a resolution plan without modifying or staging files.

## 7. Validate the combined implementation

Inspect the resulting changes for:
- Remaining conflict markers
- Duplicate imports or declarations
- Missing references
- Incompatible types
- Broken API contracts
- Incorrect control flow
- Missing functionality
- Duplicate or obsolete logic
- Regression risks
- Inconsistent configuration or migrations

When the user requests analysis only or provides --plan, do not run builds or
other checks that write files. Perform only relevant non-writing validation,
and report any write-producing checks that should be run after implementation.

When actually resolving conflicts, run relevant tests, linting, type checks and
builds in proportion to the affected scope.

Verify behavior introduced by both sides of the conflict where possible.

Do not weaken tests or suppress errors to make the merged implementation pass.

Report any verification blockers or failures.

## 8. Stage resolved conflicts

After resolving and reviewing the affected files, stage only the successfully resolved paths using explicit file paths.

Do not use git add . or git add -A without a specific path.

Do not stage unrelated changes.

If a conflicted file also contains unrelated user modifications or its resolution remains uncertain, ask before staging it.

Do not stage failed or incomplete resolutions as if they were complete.

Verify the resulting state using:

- git status
- git ls-files -u
- git diff --check
- git diff --cached --check

Confirm whether any unmerged entries remain.

If the user requests --no-stage, leave the resolved files unstaged and report their status accurately.

## 9. Present a resolution summary

Provide a concise overview containing:
- Git operation currently in progress
- Total conflicted files
- Successfully resolved files
- Remaining unresolved conflicts
- Validation results

For each resolved file, briefly explain:
- What caused the conflict.
- How it was resolved.
- Which important changes from each side were preserved.
- Any relevant assumptions or risks.

List unresolved conflicts separately with the decisions required from the user.

## 10. Recommend the next Git action

When all conflicts are resolved and staged, identify the appropriate next command based on the actual Git operation.

Examples may include:
- git merge --continue
- git rebase --continue
- git cherry-pick --continue
- git revert --continue

Do not execute the continuation command automatically.

A rebase or cherry-pick may encounter further conflicts after continuing. Do not claim that the entire operation is complete when only the current conflict set has been resolved.

Wait for the user to review the resolutions and continue the operation.

## Rules

- Resolve existing conflicts only.
- Never blindly accept all changes from one side.
- Never discard existing user changes.
- Preserve intended behavior rather than merely removing conflict markers.
- Ask when conflicting requirements or implementation decisions are ambiguous.
- Avoid unrelated changes and refactoring.
- Never execute git reset --hard, git clean, or broad checkout or restore commands.
- Never abort, skip, restart, or continue an existing Git operation without explicit authorization.
- Never create commits, rewrite history, or push changes without explicit authorization.
- Report verification results honestly.
