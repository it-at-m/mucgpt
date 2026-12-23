import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { checkManifest, createManifest, parseArguments, validateScene } from "./export-diagrams.mjs";

test("validates CLI arguments and Excalidraw scenes", () => {
    assert.equal(parseArguments(["--all"]).length, 6);
    assert.equal(parseArguments(["source.excalidraw", "result.png", "--dark"])[0][2], true);
    assert.throws(() => parseArguments(["bad", "result.png"]), /Usage/);
    assert.throws(() => validateScene({ type: "excalidraw", elements: [] }, "source"), /non-empty/);
    assert.throws(() => validateScene({ type: "excalidraw", elements: [{ type: "image", fileId: "x" }] }, "source"), /Missing embedded image/);
    assert.doesNotThrow(() => validateScene({ type: "excalidraw", elements: [{ type: "image", fileId: "x" }], files: { x: {} } }, "source"));
});

test("renders an embedded image without network access", { skip: !existsSync(chromium.executablePath()), timeout: 60000 }, async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "mucgpt-diagram-render-"));
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage();
        const image = await page.evaluate(() => {
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 10;
            const context = canvas.getContext("2d");
            context.fillStyle = "#ff0000";
            context.fillRect(0, 0, 10, 10);
            return canvas.toDataURL("image/png");
        });
        const input = path.join(dir, "image.excalidraw");
        const output = path.join(dir, "image.png");
        await writeFile(
            input,
            JSON.stringify({
                type: "excalidraw",
                version: 2,
                elements: [
                    {
                        id: "image",
                        type: "image",
                        x: 0,
                        y: 0,
                        width: 100,
                        height: 100,
                        angle: 0,
                        strokeColor: "transparent",
                        backgroundColor: "transparent",
                        fillStyle: "solid",
                        strokeWidth: 1,
                        strokeStyle: "solid",
                        roughness: 0,
                        opacity: 100,
                        groupIds: [],
                        frameId: null,
                        roundness: null,
                        seed: 1,
                        version: 1,
                        versionNonce: 1,
                        isDeleted: false,
                        boundElements: [],
                        updated: 1,
                        link: null,
                        locked: false,
                        fileId: "red",
                        status: "saved",
                        scale: [1, 1],
                        crop: null
                    }
                ],
                appState: { viewBackgroundColor: "#ffffff" },
                files: { red: { id: "red", mimeType: "image/png", dataURL: image, created: 1 } }
            })
        );
        await promisify(execFile)(process.execPath, [fileURLToPath(new URL("./export-diagrams.mjs", import.meta.url)), input, output], { timeout: 45000 });
        const data = (await readFile(output)).toString("base64");
        const pixel = await page.evaluate(async base64 => {
            const rendered = new Image();
            rendered.src = `data:image/png;base64,${base64}`;
            await rendered.decode();
            const canvas = document.createElement("canvas");
            canvas.width = rendered.width;
            canvas.height = rendered.height;
            const context = canvas.getContext("2d");
            context.drawImage(rendered, 0, 0);
            return [...context.getImageData(Math.floor(rendered.width / 2), Math.floor(rendered.height / 2), 1, 1).data];
        }, data);
        assert.deepEqual(pixel, [255, 0, 0, 255]);
    } finally {
        await browser.close();
        await rm(dir, { recursive: true });
    }
});

test("manifest detects changed sources and outputs without rendering", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "mucgpt-diagram-test-"));
    try {
        const input = path.join(dir, "diagram.excalidraw");
        const output = path.join(dir, "diagram.png");
        const manifest = path.join(dir, "manifest.json");
        const jobs = [[input, output, false]];
        await writeFile(input, "scene\nnext line\n");
        await writeFile(output, "image");
        await writeFile(manifest, JSON.stringify(await createManifest(jobs, dir)));
        await checkManifest(jobs, dir, manifest);
        await writeFile(input, "scene\r\nnext line\r\n");
        await checkManifest(jobs, dir, manifest);
        await writeFile(input, "changed scene");
        await assert.rejects(checkManifest(jobs, dir, manifest), /changed/);
        const sourceSnapshot = (await createManifest(jobs, dir))[0].sourceSha256;
        await writeFile(input, "changed during rendering");
        await writeFile(manifest, JSON.stringify(await createManifest(jobs, dir, [sourceSnapshot])));
        await assert.rejects(checkManifest(jobs, dir, manifest), /changed/);
        await writeFile(input, "scene\nnext line\n");
        await writeFile(output, "changed image");
        await assert.rejects(checkManifest(jobs, dir, manifest), /changed/);
    } finally {
        await rm(dir, { recursive: true });
    }
});
