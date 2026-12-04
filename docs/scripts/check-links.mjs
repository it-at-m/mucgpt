#!/usr/bin/env node
/**
 * Fails on internal links that do not resolve against the built site.
 *
 * The VitePress build already reports links to missing pages, but it does not
 * validate `#fragments` and it does not cover links inside code examples. This
 * check runs after `vitepress build` and uses the generated HTML ids as the
 * source of truth for anchors, so it cannot drift from the real slugifier.
 *
 * Usage: npm run build && npm run check:links
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import MarkdownIt from "markdown-it";
import path from "node:path";
import { fileURLToPath } from "node:url";

const docsRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const distRoot = path.join(docsRoot, ".vitepress", "dist");

const EXTERNAL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const markdownParser = new MarkdownIt();

function walk(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        if (entry.name === "node_modules" || entry.name === ".vitepress") return [];
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return walk(full);
        return entry.name.endsWith(".md") ? [full] : [];
    });
}

/** Removes fenced blocks and inline code so examples are not treated as links. */
function stripCode(markdown) {
    const lines = markdown.split(/(?<=\n)/);
    const visibleLines = [];
    let fence = null;

    for (const line of lines) {
        const content = line.replace(/\r?\n$/, "");
        if (fence) {
            const closingFence = content.match(/^ {0,3}(`+|~+)[ \t]*$/);
            if (closingFence && closingFence[1][0] === fence.marker && closingFence[1].length >= fence.length) {
                fence = null;
            }
            continue;
        }

        const openingFence = content.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
        if (openingFence && !(openingFence[1][0] === "`" && openingFence[2].includes("`"))) {
            fence = { marker: openingFence[1][0], length: openingFence[1].length };
            continue;
        }
        visibleLines.push(line);
    }

    return visibleLines.join("").replace(/`[^`\n]*`/g, "");
}

const HTML_ENTITIES = new Map([
    ["amp", "&"],
    ["lt", "<"],
    ["gt", ">"],
    ["quot", '"'],
    ["#39", "'"]
]);

/**
 * Decodes the HTML entities that can appear in link anchors.
 *
 * A single pass is required: chained `.replace()` calls would decode the output
 * of an earlier step again (`&amp;#39;` would become `'` instead of `&#39;`).
 */
function decodeEntities(value) {
    return value.replace(/&(amp|lt|gt|quot|#39);/g, (_, entity) => HTML_ENTITIES.get(entity));
}

/** Returns destinations from parsed Markdown links and images. */
export function linkDestinations(markdown) {
    return markdownParser
        .parse(stripCode(markdown), {})
        .flatMap(token => (token.type === "inline" ? (token.children ?? []) : []))
        .flatMap(token => {
            if (token.type === "link_open") return [token.attrGet("href")];
            if (token.type === "image") return [token.attrGet("src")];
            return [];
        })
        .filter(Boolean);
}

function builtHtmlPath(resolved, pathPart) {
    let relative = path.relative(docsRoot, resolved);
    if (relative.endsWith(".md")) {
        relative = `${relative.slice(0, -3)}.html`;
    } else if (relative.endsWith(".html")) {
        // Keep explicit HTML targets as-is.
    } else if (pathPart.endsWith("/") || relative === "") {
        relative = path.join(relative, "index.html");
    } else {
        relative = `${relative}.html`;
    }
    return path.join(distRoot, relative);
}

function main() {
    if (!existsSync(distRoot)) {
        console.error(`Built site not found at ${distRoot}. Run "npm run build" first.`);
        process.exit(1);
    }

    const errors = [];
    const files = walk(docsRoot);

    for (const file of files) {
        const relativeSource = path.relative(docsRoot, file);
        const markdown = readFileSync(file, "utf8");

        for (const target of linkDestinations(markdown)) {
            if (EXTERNAL_SCHEME.test(target) || target.startsWith("//")) continue;

            const hashIndex = target.indexOf("#");
            const pathPart = hashIndex >= 0 ? target.slice(0, hashIndex) : target;
            const anchor = hashIndex >= 0 ? target.slice(hashIndex + 1) : "";
            const extension = path.extname(pathPart).toLowerCase();
            if (extension && extension !== ".md" && extension !== ".html") continue;

            const resolved = pathPart === "" ? file : pathPart.startsWith("/") ? path.join(docsRoot, pathPart) : path.resolve(path.dirname(file), pathPart);
            if (!resolved.startsWith(docsRoot)) {
                errors.push(`${relativeSource}: ${target} (outside the docs tree)`);
                continue;
            }

            const built = builtHtmlPath(resolved, pathPart);
            if (!existsSync(built)) {
                errors.push(`${relativeSource}: ${target} (page not found: ${path.relative(docsRoot, built)})`);
                continue;
            }
            if (!anchor) continue;

            const html = readFileSync(built, "utf8");
            const decoded = decodeEntities(anchor);
            if (!html.includes(`id="${decoded}"`) && !html.includes(`id="${anchor}"`)) {
                errors.push(`${relativeSource}: ${target} (anchor not found)`);
            }
        }
    }

    if (errors.length > 0) {
        console.error(`Found ${errors.length} broken internal link(s):`);
        for (const error of errors) console.error(`  ${error}`);
        process.exit(1);
    }
    console.log(`Internal links and anchors OK (${files.length} markdown files).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
