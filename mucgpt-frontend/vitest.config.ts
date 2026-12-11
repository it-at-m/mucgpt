import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        environment: "node",
        include: ["src/**/*.test.{ts,tsx}"],
        setupFiles: ["./src/test/setup.ts"],
        // UI interactions can exceed five seconds when coverage runs in parallel.
        testTimeout: 10000,
        coverage: {
            provider: "v8",
            enabled: true,
            reporter: ["text", "html"],
            include: ["src/**/*.{ts,tsx}"],
            exclude: ["src/test/**", "src/**/*.test.{ts,tsx}", "src/workers/nemo/spike/**"],
            // Floor to prevent regression; ratchet upwards as coverage grows.
            thresholds: {
                statements: 26,
                branches: 21,
                functions: 22,
                lines: 26
            }
        }
    }
});
