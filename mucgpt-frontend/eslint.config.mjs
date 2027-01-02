// @ts-check

import eslint from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
    globalIgnores(["dist/**", "build/**", "node_modules/**", "public/vendor/**"]),
    eslint.configs.recommended,
    tseslint.configs.recommended,
    {
        // Override specific rules here
        rules: {
            "@typescript-eslint/no-explicit-any": "warn"
        }
    }
);
