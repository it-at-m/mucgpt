#!/usr/bin/env node
/**
 * Ensures every documentation page has a title and a description for search
 * and machine-readable output (llms.txt). Redirect stubs are exempt.
 *
 * Usage: npm run check:frontmatter
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const docsRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));

function walk(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        if (entry.name === "node_modules" || entry.name === ".vitepress") return [];
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return walk(full);
        return entry.name.endsWith(".md") ? [full] : [];
    });
}

const errors = [];
for (const file of walk(docsRoot)) {
    const relative = path.relative(docsRoot, file);
    const content = readFileSync(file, "utf8");
    if (!content.startsWith("---\n")) {
        errors.push(`${relative}: missing frontmatter`);
        continue;
    }
    const end = content.indexOf("\n---", 4);
    if (end === -1) {
        errors.push(`${relative}: unclosed frontmatter`);
        continue;
    }
    const frontmatter = content.slice(4, end);
    if (/^redirect:/m.test(frontmatter)) continue;
    if (!/^title:/m.test(frontmatter)) errors.push(`${relative}: missing frontmatter title`);
    if (!/^description:/m.test(frontmatter)) errors.push(`${relative}: missing frontmatter description`);
}

if (errors.length > 0) {
    console.error(`Found ${errors.length} frontmatter issue(s):`);
    for (const error of errors) console.error(`  ${error}`);
    process.exit(1);
}
console.log("Frontmatter OK (title and description present on all maintained pages).");
