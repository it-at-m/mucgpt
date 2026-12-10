import { Field, Radio, RadioGroup, Text } from "@fluentui/react-components";
import i18next from "i18next";
import { useTranslation } from "react-i18next";

import type { ApplicationConfig, ClassificationDimension, ClassificationLevel, DocumentClassifications, DocumentLibraryEntry } from "../../api/models";
import { useConfigContext } from "../../context/ConfigContext";
import { classificationLevels, supportedClassificationLevels } from "../../utils/classification";

type Props = {
    values: DocumentClassifications;
    onChange: (values: DocumentClassifications) => void;
    includeSource: boolean;
    includeFinal: boolean;
    /** Recorded source dimensions that are still usable and stay read-only during review. */
    lockedSource?: Partial<Record<ClassificationDimension, boolean>>;
    /** True when the recorded source confidentiality level can no longer be used and must be replaced. */
    replaceSourceConfidentiality?: boolean;
    /** Previously recorded source confidentiality ID; prevents lowering the rank if the level still exists in the catalog. */
    recordedSourceConfidentialityId?: string | null;
};

type ValidationOptions = {
    replaceSourceConfidentiality?: boolean;
    recordedSourceConfidentialityId?: string | null;
    /** True when the personal-data source was recorded by the server and must remain valid even if removed/retired from the active catalog. */
    recordedSourcePersonalData?: boolean;
};

const valueKey = (dimension: ClassificationDimension, source: boolean) =>
    `${source ? "source_" : ""}${dimension === "confidentiality" ? "confidentiality" : "personal_data"}_level_id` as keyof DocumentClassifications;

const labels: Record<ClassificationDimension, { source: string; final: string }> = {
    confidentiality: { source: "document_library.source_confidentiality", final: "document_library.final_confidentiality" },
    personal_data: { source: "document_library.source_personal_data", final: "document_library.final_personal_data" }
};

const ClassificationChoice = ({
    config,
    dimension,
    source,
    locked,
    replaceSourceConfidentiality,
    recordedSourceConfidentialityId,
    sourceLevelId,
    value,
    onChange
}: {
    config: ApplicationConfig;
    dimension: ClassificationDimension;
    source: boolean;
    locked?: boolean;
    replaceSourceConfidentiality?: boolean;
    recordedSourceConfidentialityId?: string | null;
    sourceLevelId?: string | null;
    value: string | null | undefined;
    onChange: (levelId: string) => void;
}) => {
    const { t } = useTranslation();
    const trusted = new Set(config.trusted_document_remediation_personal_data_levels ?? []);
    const configuredLevels = classificationLevels(config, dimension);
    const isReplacement = source && dimension === "confidentiality" && Boolean(replaceSourceConfidentiality);
    const recordedLevel = isReplacement ? configuredLevels.find(level => level.id === recordedSourceConfidentialityId) : undefined;
    const sourceLevel = configuredLevels.find(level => level.id === sourceLevelId);
    const levels = isReplacement
        ? supportedClassificationLevels(config, dimension).filter(level => !recordedLevel || level.value >= recordedLevel.value)
        : source
          ? configuredLevels
          : supportedClassificationLevels(config, dimension).filter(level => dimension !== "confidentiality" || !sourceLevel || level.id === sourceLevel.id);

    if (source && locked && value && configuredLevels.length > 0) {
        const selected = configuredLevels.find(level => level.id === value);
        return (
            <Field label={t(labels[dimension].source)}>
                <Text>{selected?.title ?? t("document_library.classification_unknown", { id: value })}</Text>
            </Field>
        );
    }
    if (isReplacement && levels.length === 0) {
        return (
            <Field label={t("document_library.source_confidentiality_replace")}>
                <Text>{t("document_library.source_confidentiality_no_replacement")}</Text>
            </Field>
        );
    }
    if (levels.length === 0) return null;
    const label = isReplacement ? t("document_library.source_confidentiality_replace") : t(labels[dimension][source ? "source" : "final"]);
    return (
        <Field label={label} hint={isReplacement ? t("document_library.source_confidentiality_replace_hint") : undefined} required>
            <RadioGroup layout="vertical" value={value ?? ""} onChange={(_, data) => onChange(data.value)}>
                {levels.map(level => (
                    <Radio
                        key={level.id}
                        value={level.id}
                        disabled={source && !level.supported && !(dimension === "personal_data" && trusted.has(level.id))}
                        label={
                            <span>
                                {level.title}
                                {level.description && (
                                    <Text as="span" size={200}>
                                        {" "}
                                        — {level.description}
                                    </Text>
                                )}
                            </span>
                        }
                    />
                ))}
            </RadioGroup>
        </Field>
    );
};

export const DocumentClassificationFields = ({
    values,
    onChange,
    includeSource,
    includeFinal,
    lockedSource,
    replaceSourceConfidentiality = false,
    recordedSourceConfidentialityId
}: Props) => {
    const config = useConfigContext();
    const update = (dimension: ClassificationDimension, source: boolean, levelId: string) => {
        onChange({ ...values, [valueKey(dimension, source)]: levelId });
    };
    const dimensions: ClassificationDimension[] = ["confidentiality", "personal_data"];
    return (
        <>
            {dimensions.map(dimension => {
                const isReplacingConfidentiality = replaceSourceConfidentiality && dimension === "confidentiality";
                const isSourceLocked = lockedSource ? Boolean(lockedSource[dimension]) : Boolean(values[valueKey(dimension, true)]);
                return (
                    <div key={dimension}>
                        {includeSource && (
                            <ClassificationChoice
                                config={config}
                                dimension={dimension}
                                source
                                locked={isSourceLocked && !isReplacingConfidentiality}
                                replaceSourceConfidentiality={isReplacingConfidentiality}
                                recordedSourceConfidentialityId={recordedSourceConfidentialityId}
                                sourceLevelId={values[valueKey(dimension, true)]}
                                value={values[valueKey(dimension, true)]}
                                onChange={levelId => update(dimension, true, levelId)}
                            />
                        )}
                        {includeFinal && !isReplacingConfidentiality && (
                            <ClassificationChoice
                                config={config}
                                dimension={dimension}
                                source={false}
                                sourceLevelId={values[valueKey(dimension, true)]}
                                value={values[valueKey(dimension, false)]}
                                onChange={levelId => update(dimension, false, levelId)}
                            />
                        )}
                    </div>
                );
            })}
        </>
    );
};

/** Tells whether an original document with this level must not be uploaded at all. */
export const isBlockedSourceLevel = (config: ApplicationConfig, dimension: ClassificationDimension, level: ClassificationLevel) =>
    !level.supported && !(dimension === "personal_data" && (config.trusted_document_remediation_personal_data_levels ?? []).includes(level.id));

export const hasRequiredClassifications = (config: ApplicationConfig, values: DocumentClassifications, source: boolean, options?: ValidationOptions) =>
    (["confidentiality", "personal_data"] as ClassificationDimension[]).every(dimension => {
        const levels = classificationLevels(config, dimension);
        if (levels.length === 0) return true;
        if (!source && dimension === "confidentiality" && options?.replaceSourceConfidentiality) {
            // When replacing an unusable source level, the backend adopts the replacement automatically if final confidentiality is omitted.
            return true;
        }
        if (source && dimension === "personal_data" && options?.recordedSourcePersonalData && values.source_personal_data_level_id) {
            // A recorded personal-data source remains valid under its historical snapshot even if absent or retired from the active catalog.
            return true;
        }
        const selected = levels.find(level => level.id === values[valueKey(dimension, source)]);
        if (!selected) return false;
        if (source) {
            if (dimension === "confidentiality" && options?.replaceSourceConfidentiality) {
                if (!selected.supported) return false;
                const recorded = levels.find(level => level.id === options.recordedSourceConfidentialityId);
                return !recorded || selected.value >= recorded.value;
            }
            return dimension === "confidentiality" || !isBlockedSourceLevel(config, dimension, selected);
        }
        if (!selected.supported) return false;
        if (dimension === "confidentiality") {
            const sourceLevel = levels.find(level => level.id === values.source_confidentiality_level_id);
            return !sourceLevel || selected.id === sourceLevel.id;
        }
        return true;
    });

export const documentIsClassified = (document: DocumentClassifications, config: ApplicationConfig) => {
    const trusted = new Set(config.trusted_document_remediation_personal_data_levels ?? []);
    return (["confidentiality", "personal_data"] as ClassificationDimension[]).every(dimension => {
        const levels = classificationLevels(config, dimension);
        if (levels.length === 0) return true;
        const sourceId = document[valueKey(dimension, true)];
        const finalId = document[valueKey(dimension, false)];
        const source = levels.find(level => level.id === sourceId);
        const final = levels.find(level => level.id === finalId);
        if (!source || !final || !final.supported) return false;
        if (dimension === "confidentiality") return final.id === source.id;
        return source.supported || trusted.has(source.id);
    });
};

/** Uses the backend's authoritative attachability when provided, falling back to local catalog checks for legacy fixtures. */
export const documentIsAttachable = (document: DocumentLibraryEntry, config: ApplicationConfig) => {
    if (typeof document.attachable === "boolean") return document.attachable;
    return document.status === "ready" && documentIsClassified(document, config);
};

export const getDocumentClassificationSummary = (document: DocumentClassifications, config: ApplicationConfig) => {
    const dimensions: ClassificationDimension[] = ["confidentiality", "personal_data"];
    const lines = dimensions.flatMap(dimension => {
        const levels = classificationLevels(config, dimension);
        if (levels.length === 0) return [];
        const label = i18next.t(`document_library.classification_dimension_${dimension}`);
        const valueLabel = (id: string | null | undefined) => {
            if (!id) return i18next.t("document_library.classification_missing");
            const level = levels.find(item => item.id === id);
            if (!level) return i18next.t("document_library.classification_unknown", { id });
            return level.supported ? level.title : i18next.t("document_library.classification_retired", { title: level.title });
        };
        const source = valueLabel(document[valueKey(dimension, true)]);
        const final = valueLabel(document[valueKey(dimension, false)]);
        return [`${label}: ${source} → ${final}`];
    });
    return lines.join(" · ");
};
