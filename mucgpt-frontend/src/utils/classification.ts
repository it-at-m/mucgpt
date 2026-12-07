import type { ApplicationConfig, ClassificationDimension, ClassificationLevel, ClassificationScheme } from "../api/models";

const EMPTY_SCHEME: ClassificationScheme = { levels: [] };

/** Returns the configured scheme of a dimension, or an empty one when unconfigured. */
export function classificationScheme(config: ApplicationConfig, dimension: ClassificationDimension): ClassificationScheme {
    return config.classifications?.[dimension] ?? EMPTY_SCHEME;
}

/** Returns the levels of a dimension in configured (rank-ascending) order. */
export function classificationLevels(config: ApplicationConfig, dimension: ClassificationDimension): ClassificationLevel[] {
    return classificationScheme(config, dimension).levels;
}

/** Returns only levels that may be assigned to new content. */
export function supportedClassificationLevels(config: ApplicationConfig, dimension: ClassificationDimension): ClassificationLevel[] {
    return classificationLevels(config, dimension).filter(level => level.supported);
}

/** Tells whether a dimension has levels configured for this deployment. */
export function isClassificationConfigured(config: ApplicationConfig, dimension: ClassificationDimension): boolean {
    return classificationLevels(config, dimension).length > 0;
}

/** Finds a level by its stable id; undefined when it was removed from the catalog. */
export function findClassificationLevel(config: ApplicationConfig, dimension: ClassificationDimension, levelId: string): ClassificationLevel | undefined {
    return classificationLevels(config, dimension).find(level => level.id === levelId);
}

/** Finds a level by its numeric rank; undefined for unknown values. */
export function findClassificationLevelByValue(config: ApplicationConfig, dimension: ClassificationDimension, value: number): ClassificationLevel | undefined {
    return classificationLevels(config, dimension).find(level => level.value === value);
}
