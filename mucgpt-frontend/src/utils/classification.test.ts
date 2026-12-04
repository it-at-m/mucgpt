import { expect, it } from "vitest";
import {
    classificationLevels,
    classificationScheme,
    findClassificationLevel,
    findClassificationLevelByValue,
    isClassificationConfigured,
    supportedClassificationLevels
} from "./classification";
import type { ApplicationConfig, ClassificationLevel } from "../api/models";

const publicLevel: ClassificationLevel = {
    id: "public",
    value: 0,
    title: "Öffentlich",
    supported: true
};

const internalLevel: ClassificationLevel = {
    id: "internal",
    value: 1,
    title: "Intern",
    supported: true
};

const retiredLevel: ClassificationLevel = {
    id: "confidential",
    value: 2,
    title: "Vertraulich",
    supported: false
};

const config = (levels: ClassificationLevel[]): ApplicationConfig =>
    ({
        classifications: { confidentiality: { levels }, personal_data: { levels: [] } }
    }) as unknown as ApplicationConfig;

it("returns an empty scheme when classifications are missing", () => {
    const unconfigured = {} as unknown as ApplicationConfig;

    expect(classificationScheme(unconfigured, "confidentiality")).toEqual({ levels: [] });
    expect(classificationLevels(unconfigured, "personal_data")).toEqual([]);
    expect(isClassificationConfigured(unconfigured, "confidentiality")).toBe(false);
});

it("returns the configured levels in rank order", () => {
    expect(classificationLevels(config([publicLevel, internalLevel]), "confidentiality")).toEqual([publicLevel, internalLevel]);
});

it("reports a dimension with levels as configured", () => {
    expect(isClassificationConfigured(config([publicLevel]), "confidentiality")).toBe(true);
    expect(isClassificationConfigured(config([publicLevel]), "personal_data")).toBe(false);
});

it("excludes retired levels from supported levels", () => {
    expect(supportedClassificationLevels(config([publicLevel, retiredLevel]), "confidentiality")).toEqual([publicLevel]);
});

it("finds a level by its stable id", () => {
    expect(findClassificationLevel(config([publicLevel, internalLevel]), "confidentiality", "internal")).toBe(internalLevel);
    expect(findClassificationLevel(config([publicLevel]), "confidentiality", "removed")).toBeUndefined();
});

it("finds a level by its numeric value", () => {
    expect(findClassificationLevelByValue(config([publicLevel, internalLevel]), "confidentiality", 1)).toBe(internalLevel);
    expect(findClassificationLevelByValue(config([publicLevel]), "confidentiality", 9)).toBeUndefined();
});
