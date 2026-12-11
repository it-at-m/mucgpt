#!/usr/bin/env node
/**
 * Checks that every mirrored page keeps the same heading structure as its
 * English original, and that no page is missing its German twin.
 *
 * This catches structural drift only (a section added on one side), not wording
 * drift inside a section.
 *
 * Usage: npm run check:i18n
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const docsRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const germanRoot = path.join(docsRoot, "de");
const ENGLISH_ONLY_DIRECTORIES = new Set(["development"]);

function walk(dir, { skipGerman = false } = {}) {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        if (entry.name === "node_modules" || entry.name === ".vitepress") return [];
        if (skipGerman && entry.name === "de") return [];
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return walk(full, { skipGerman });
        return entry.name.endsWith(".md") ? [full] : [];
    });
}

/** Ignores fenced code blocks, then returns [{ level, text, line }] for each heading. */
export function headings(markdown) {
    let fence = null;
    const withoutCode = (markdown.match(/[^\n]*\n|[^\n]+$/g) ?? [])
        .map(line => {
            const content = line.replace(/\r?\n$/, "");
            if (fence) {
                const closing = content.match(/^ {0,3}(`+|~+)[ \t]*$/);
                if (closing && closing[1][0] === fence[0] && closing[1].length >= fence.length) fence = null;
                return line.replace(/[^\r\n]/g, " ");
            }

            const opening = content.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
            if (opening && !(opening[1][0] === "`" && opening[2].includes("`"))) {
                fence = opening[1];
                return line.replace(/[^\r\n]/g, " ");
            }
            return line;
        })
        .join("");

    return withoutCode
        .split("\n")
        .map((text, index) => {
            const match = text.match(/^(#{1,6})\s+(.+?)\s*$/);
            return match ? { level: match[1].length, text: match[2], line: index + 1 } : null;
        })
        .filter(Boolean);
}

function compareStructure(englishFile, germanFile, errors) {
    const english = headings(readFileSync(englishFile, "utf8"));
    const german = headings(readFileSync(germanFile, "utf8"));
    const relative = path.relative(docsRoot, englishFile);
    const length = Math.max(english.length, german.length);

    for (let index = 0; index < length; index += 1) {
        const en = english[index];
        const de = german[index];
        if (!en || !de) {
            errors.push(`${relative}: heading ${index + 1} missing (${en ? `EN "${en.text}" line ${en.line}` : `DE "${de.text}" line ${de.line}`})`);
            return;
        }
        if (en.level !== de.level) {
            errors.push(
                `${relative}: heading ${index + 1} level differs (EN ${"#".repeat(en.level)} "${en.text}" line ${en.line}, ` +
                    `DE ${"#".repeat(de.level)} "${de.text}" line ${de.line})`
            );
            return;
        }
    }
}

function main() {
    const errors = [];
    const germanFiles = walk(germanRoot);

    for (const germanFile of germanFiles) {
        const relative = path.relative(germanRoot, germanFile);
        const englishFile = path.join(docsRoot, relative);
        if (!existsSync(englishFile)) {
            errors.push(`${path.relative(docsRoot, germanFile)}: no English counterpart at ${relative}`);
            continue;
        }
        compareStructure(englishFile, germanFile, errors);
    }

    const englishFiles = walk(docsRoot, { skipGerman: true });
    for (const englishFile of englishFiles) {
        const relative = path.relative(docsRoot, englishFile);
        const [topLevel] = relative.split(path.sep);
        if (ENGLISH_ONLY_DIRECTORIES.has(topLevel)) continue;
        const germanFile = path.join(germanRoot, relative);
        if (!existsSync(germanFile)) {
            errors.push(`${relative}: no German counterpart at de/${relative}`);
        }
    }

    if (errors.length > 0) {
        console.error(`Found ${errors.length} locale parity issue(s):`);
        for (const error of errors) console.error(`  ${error}`);
        process.exit(1);
    }
    console.log(`Locale parity OK (${germanFiles.length} German pages checked).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
