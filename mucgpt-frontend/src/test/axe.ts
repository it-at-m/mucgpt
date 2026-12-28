import axe, { type AxeResults, type Result } from "axe-core";
import { expect } from "vitest";

// BITV 2.0 tests against EN 301 549, which takes over the WCAG 2.1 success criteria of levels A and AA.
const WCAG_21_AA_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

// jsdom has no layout and no computed colours, so contrast cannot be judged here.
const RULES_NEEDING_A_BROWSER = { "color-contrast": { enabled: false } };

// Pass Testing Library's baseElement, not container: Fluent renders popovers, tooltips and dialogs in a portal outside container.
export async function runAxe(root: Element): Promise<AxeResults> {
    return axe.run(root, {
        runOnly: { type: "tag", values: WCAG_21_AA_TAGS },
        rules: RULES_NEEDING_A_BROWSER,
        resultTypes: ["violations"]
    });
}

export function formatViolations(violations: Result[]): string {
    return violations
        .map(violation => {
            const targets = violation.nodes.map(node => `  ${node.target.join(" ")}`).join("\n");
            return `${violation.id} (${violation.impact ?? "unknown impact"}): ${violation.help}\n${targets}`;
        })
        .join("\n");
}

export async function expectNoAxeViolations(root: Element): Promise<void> {
    const { violations } = await runAxe(root);
    expect(formatViolations(violations)).toBe("");
}
