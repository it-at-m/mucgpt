#!/usr/bin/env node
/** Render Excalidraw scenes locally. Run with --all or <input> <output> [--dark]. */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const manifestPath = path.join(root, "diagram-exports.json");
const diagrams = [
    ["architecture.excalidraw", "architecture.png", false],
    ["architecture.excalidraw", "architecture-dark.png", true],
    ["roadmap.en.excalidraw", "roadmap.en.png", false],
    ["roadmap.en.excalidraw", "roadmap.en-dark.png", true],
    ["roadmap.de.excalidraw", "roadmap.de.png", false],
    ["roadmap.de.excalidraw", "roadmap.de-dark.png", true]
];

export function parseArguments(args) {
    if (args.length === 1 && args[0] === "--all") return diagrams.map(([input, output, dark]) => [path.join(root, input), path.join(root, output), dark]);
    if ((args.length === 2 || (args.length === 3 && args[2] === "--dark")) && args[0].endsWith(".excalidraw") && args[1].endsWith(".png")) {
        return [[path.resolve(args[0]), path.resolve(args[1]), args[2] === "--dark"]];
    }
    throw new Error("Usage: node scripts/export-diagrams.mjs --all | <input.excalidraw> <output.png> [--dark]");
}

export function validateScene(scene, input) {
    if (scene?.type !== "excalidraw" || !Array.isArray(scene.elements) || !scene.elements.some(element => !element.isDeleted)) {
        throw new Error(`Not a non-empty Excalidraw scene: ${input}`);
    }
    for (const element of scene.elements) {
        if (!element.isDeleted && element.type === "image" && (!element.fileId || !scene.files?.[element.fileId])) {
            throw new Error(`Missing embedded image ${element.fileId} in ${input}`);
        }
    }
}

const hash = data => createHash("sha256").update(data).digest("hex");

export async function createManifest(jobs, base, sourceHashes = []) {
    return Promise.all(
        jobs.map(async ([input, output, dark], index) => ({
            input: path.relative(base, input).replaceAll("\\", "/"),
            output: path.relative(base, output).replaceAll("\\", "/"),
            dark,
            // Git may check text out with CRLF on Windows and LF in CI.
            sourceSha256: sourceHashes[index] ?? hash((await readFile(input, "utf8")).replaceAll("\r\n", "\n")),
            imageSha256: hash(await readFile(output))
        }))
    );
}

export async function checkManifest(jobs, base, manifestFile) {
    const expected = JSON.parse(await readFile(manifestFile, "utf8"));
    const actual = await createManifest(jobs, base);
    if (JSON.stringify(expected) !== JSON.stringify(actual))
        throw new Error("Diagram sources or images changed; run npm run export:diagrams and commit the outputs.");
}

async function main() {
    const args = process.argv.slice(2);
    const jobs = parseArguments(args[0] === "--check" && args.length === 1 ? ["--all"] : args);
    if (args[0] === "--check") {
        await checkManifest(jobs, root, manifestPath);
        console.log("Diagram exports are up to date.");
        return;
    }
    // Validate every input before writing any images.
    const scenes = await Promise.all(
        jobs.map(async ([input]) => {
            const source = await readFile(input, "utf8");
            const scene = JSON.parse(source);
            validateScene(scene, input);
            return {
                scene,
                sourceSha256: hash(source.replaceAll("\r\n", "\n"))
            };
        })
    );
    const server = await createServer({ root, configFile: false, logLevel: "error", server: { host: "127.0.0.1", port: 0, strictPort: false } });
    let browser;
    try {
        await server.listen();
        const address = server.httpServer.address();
        const origin = `http://127.0.0.1:${address.port}`;
        browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
        const page = await browser.newPage();
        // Disallow remote fonts, images, or telemetry; input diagrams stay local.
        await page.route("**/*", route => (route.request().url().startsWith(`${origin}/`) ? route.continue() : route.abort()));
        await page.goto(`${origin}/scripts/excalidraw-renderer.html`);
        await page.waitForFunction(() => typeof window.renderExcalidraw === "function");
        for (const [index, [, output, dark]] of jobs.entries()) {
            const base64 = await page.evaluate(([scene, isDark]) => window.renderExcalidraw(scene, isDark), [scenes[index].scene, dark]);
            await writeFile(output, Buffer.from(base64, "base64"));
            console.log(`Rendered ${output}`);
        }
        if (args[0] === "--all") {
            const sourceHashes = scenes.map(({ sourceSha256 }) => sourceSha256);
            await writeFile(manifestPath, `${JSON.stringify(await createManifest(jobs, root, sourceHashes), null, 4)}\n`);
        }
    } finally {
        await browser?.close();
        await server.close();
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
