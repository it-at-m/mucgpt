// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { DEFAULT_APP_CONFIG } from "../../constants";
import type { ApplicationConfig, DocumentClassifications, DocumentLibraryEntry } from "../../api/models";
import { documentIsAttachable, documentIsClassified, hasRequiredClassifications, isBlockedSourceLevel } from "./DocumentClassificationFields";

const config: ApplicationConfig = {
    ...DEFAULT_APP_CONFIG,
    classifications: {
        confidentiality: {
            levels: [
                { id: "internal", value: 1, title: "Internal", supported: true },
                { id: "confidential", value: 2, title: "Confidential", supported: true },
                { id: "retired-secret", value: 3, title: "Retired secret", supported: false }
            ]
        },
        personal_data: {
            levels: [
                { id: "none", value: 0, title: "None", supported: true },
                { id: "personal", value: 1, title: "Personal", supported: true },
                { id: "special", value: 2, title: "Special", supported: false }
            ]
        }
    },
    trusted_document_remediation_personal_data_levels: ["special"]
};

describe("document classification gates", () => {
    it("requires source and final levels in every configured dimension", () => {
        const missing: DocumentClassifications = {};
        expect(hasRequiredClassifications(config, missing, true)).toBe(false);
        expect(documentIsClassified(missing, config)).toBe(false);
    });

    it("accepts a supported final classification and approved remediation source", () => {
        const document: DocumentClassifications = {
            source_confidentiality_level_id: "confidential",
            source_personal_data_level_id: "special",
            confidentiality_level_id: "confidential",
            personal_data_level_id: "none"
        };
        expect(hasRequiredClassifications(config, document, true)).toBe(true);
        expect(hasRequiredClassifications(config, document, false)).toBe(true);
        expect(documentIsClassified(document, config)).toBe(true);
    });

    it("does not allow changing confidentiality or using an unsupported final level", () => {
        const document: DocumentClassifications = {
            source_confidentiality_level_id: "confidential",
            source_personal_data_level_id: "personal",
            confidentiality_level_id: "internal",
            personal_data_level_id: "none"
        };
        expect(hasRequiredClassifications(config, document, false)).toBe(false);
        expect(documentIsClassified(document, config)).toBe(false);

        // Changing confidentiality upwards during normal review is also rejected by the backend.
        const upgraded: DocumentClassifications = {
            source_confidentiality_level_id: "internal",
            source_personal_data_level_id: "personal",
            confidentiality_level_id: "confidential",
            personal_data_level_id: "none"
        };
        expect(hasRequiredClassifications(config, upgraded, false)).toBe(false);
        expect(documentIsClassified(upgraded, config)).toBe(false);

        document.confidentiality_level_id = "retired-secret";
        expect(hasRequiredClassifications(config, document, false)).toBe(false);
    });

    it("preserves a recorded personal-data source absent from the active catalog while still validating the final level", () => {
        const removedPersonalData: DocumentClassifications = {
            source_confidentiality_level_id: "internal",
            source_personal_data_level_id: "removed-pd-level",
            confidentiality_level_id: "internal",
            personal_data_level_id: "none"
        };
        expect(hasRequiredClassifications(config, removedPersonalData, true, { recordedSourcePersonalData: true })).toBe(true);
        expect(hasRequiredClassifications(config, removedPersonalData, false, { recordedSourcePersonalData: true })).toBe(true);
        expect(
            hasRequiredClassifications(config, { ...removedPersonalData, personal_data_level_id: "special" }, false, { recordedSourcePersonalData: true })
        ).toBe(false);
    });

    it("blocks unsupported source levels unless they are approved for remediation", () => {
        const [, , retired] = config.classifications!.confidentiality.levels;
        const [, , special] = config.classifications!.personal_data.levels;
        expect(isBlockedSourceLevel(config, "confidentiality", retired)).toBe(true);
        expect(isBlockedSourceLevel(config, "personal_data", special)).toBe(false);
        expect(isBlockedSourceLevel({ ...config, trusted_document_remediation_personal_data_levels: [] }, "personal_data", special)).toBe(true);
    });

    it("does not require levels for unconfigured dimensions", () => {
        const unconfigured = {
            ...config,
            classifications: { confidentiality: { levels: [] }, personal_data: { levels: [] } }
        };
        expect(hasRequiredClassifications(unconfigured, {}, true)).toBe(true);
        expect(documentIsClassified({}, unconfigured)).toBe(true);
    });

    it("requires a supported non-downgraded replacement when source confidentiality is unusable", () => {
        const options = { replaceSourceConfidentiality: true, recordedSourceConfidentialityId: "confidential" };
        // Lower rank than recorded "confidential" is rejected.
        expect(hasRequiredClassifications(config, { source_confidentiality_level_id: "internal", source_personal_data_level_id: "none" }, true, options)).toBe(
            false
        );
        // Unsupported level is rejected.
        expect(
            hasRequiredClassifications(config, { source_confidentiality_level_id: "retired-secret", source_personal_data_level_id: "none" }, true, options)
        ).toBe(false);
        // Supported replacement at or above recorded rank is accepted and lets final confidentiality be omitted.
        const replacement: DocumentClassifications = {
            source_confidentiality_level_id: "confidential",
            source_personal_data_level_id: "none",
            personal_data_level_id: "none"
        };
        expect(hasRequiredClassifications(config, replacement, true, options)).toBe(true);
        expect(hasRequiredClassifications(config, replacement, false, options)).toBe(true);

        // When the recorded ID was removed from the active catalog, any supported level is allowed.
        const removedOptions = { replaceSourceConfidentiality: true, recordedSourceConfidentialityId: "deleted-level" };
        expect(
            hasRequiredClassifications(config, { source_confidentiality_level_id: "internal", source_personal_data_level_id: "none" }, true, removedOptions)
        ).toBe(true);
    });

    it("prefers backend attachable flag over local catalog inference", () => {
        const baseEntry: DocumentLibraryEntry = {
            id: "doc-1",
            filename: "report.pdf",
            mime_type: "application/pdf",
            original_size: 100,
            status: "ready",
            text_length: 42,
            preview: "text",
            preview_kind: "initial_excerpt",
            path: "/documents/doc-1.txt",
            created_at: "2026-01-01T00:00:00Z",
            guardrails: { sensitive_content: { findings: [], occurrences: [], confirmed_at: "2026-01-01T00:00:00Z", redacted: false } },
            source_confidentiality_level_id: "internal",
            source_personal_data_level_id: "none",
            confidentiality_level_id: "internal",
            personal_data_level_id: "none"
        };
        expect(documentIsAttachable({ ...baseEntry, attachable: false, classification_issue: "reranked" }, config)).toBe(false);
        expect(documentIsAttachable({ ...baseEntry, attachable: true, classification_issue: null }, config)).toBe(true);
        expect(documentIsAttachable({ ...baseEntry, attachable: null, status: "pending_review" }, config)).toBe(false);
        expect(documentIsAttachable(baseEntry, config)).toBe(true);
    });
});
