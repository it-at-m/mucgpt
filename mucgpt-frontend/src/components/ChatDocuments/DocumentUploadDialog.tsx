import {
    Caption1,
    Caption1Strong,
    Dialog,
    DialogActions,
    DialogBody,
    DialogContent,
    DialogSurface,
    DialogTitle,
    Label,
    Link,
    MessageBar,
    MessageBarBody,
    Radio,
    RadioGroup,
    Text,
    makeStyles,
    mergeClasses,
    shorthands,
    tokens,
    useId
} from "@fluentui/react-components";
import { LockClosed12Regular, Open12Regular, Warning16Filled } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";

import type { ApplicationConfig, ClassificationDimension, ClassificationLevel, DocumentClassifications } from "../../api/models";
import { useConfigContext } from "../../context/ConfigContext";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { classificationLevels, findClassificationLevel } from "../../utils/classification";
import { EdelweissSpinner } from "../EdelweissSpinner";
import { isBlockedSourceLevel } from "./DocumentClassificationFields";
import { DocumentTypeIcon } from "./DocumentTypeIcon";
import styles from "./DocumentUploadDialog.module.css";

export type UploadDialogPhase = "classify" | "uploading" | "error";

type Props = {
    filename: string;
    step: number;
    total: number;
    phase: UploadDialogPhase;
    selection: DocumentClassifications;
    errorMessage?: string;
    onSelectionChange: (selection: DocumentClassifications) => void;
    onUpload: () => void;
    onRetry: () => void;
    onChangeClassification?: () => void;
    onSkip: () => void;
    onCancel: () => void;
    /** Restrict which classification dimensions are shown (defaults to all configured dimensions). */
    dimensions?: ClassificationDimension[];
    /** Optional per-dimension filter (e.g. supported replacements >= recorded level when reclassifying). */
    levelFilter?: (dimension: ClassificationDimension, level: ClassificationLevel) => boolean;
    /** Optional title override during the classify phase. */
    classifyTitle?: string;
    /** Optional explanatory hint shown above the options during the classify phase. */
    classifyHint?: string;
    /** Optional label override for the primary confirm button (defaults to upload). */
    primaryActionLabel?: string;
    /** Optional label override for the cancel button during the classify phase. */
    cancelActionLabel?: string;
    /** Optional label override for the retry button in the error phase. */
    retryActionLabel?: string;
    /** Blocks cancelling and dismissing while the dialog must wait for a pending result. */
    cancelDisabled?: boolean;
    /** Treat any unsupported level as blocked (used when confirming final classification after upload). */
    disallowUnsupported?: boolean;
};

type SourceKey = "source_confidentiality_level_id" | "source_personal_data_level_id";

const DIMENSIONS: ClassificationDimension[] = ["confidentiality", "personal_data"];

const sourceKey = (dimension: ClassificationDimension): SourceKey =>
    dimension === "confidentiality" ? "source_confidentiality_level_id" : "source_personal_data_level_id";

// Griffel styles win cleanly over Fluent Radio / DialogActions defaults without !important or .fui-* hacks.
const useFluentStyles = makeStyles({
    surface: {
        boxSizing: "border-box",
        width: "min(36rem, calc(100vw - 2rem))",
        maxWidth: "calc(100vw - 2rem)",
        maxHeight: "calc(100dvh - 2rem)",
        display: "flex",
        flexDirection: "column",
        "@media (max-width: 480px)": {
            width: "calc(100vw - 1.5rem)",
            maxWidth: "calc(100vw - 1.5rem)",
            maxHeight: "calc(100dvh - 1.5rem)",
            paddingTop: tokens.spacingVerticalL,
            paddingBottom: tokens.spacingVerticalL,
            paddingLeft: tokens.spacingHorizontalL,
            paddingRight: tokens.spacingHorizontalL
        }
    },
    body: {
        minHeight: 0,
        maxHeight: "100%"
    },
    actions: {
        boxSizing: "border-box",
        width: "100%",
        minWidth: 0,
        justifySelf: "stretch",
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        minHeight: "36px",
        paddingTop: tokens.spacingVerticalM
    },
    group: {
        display: "flex",
        flexDirection: "column",
        gap: tokens.spacingVerticalS
    },
    groupRow: {
        display: "grid",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        gap: tokens.spacingHorizontalS,
        "@media (max-width: 560px)": {
            gridTemplateColumns: "minmax(0, 1fr)"
        }
    },
    option: {
        boxSizing: "border-box",
        width: "100%",
        height: "100%",
        alignItems: "flex-start",
        paddingTop: tokens.spacingVerticalM,
        paddingBottom: tokens.spacingVerticalM,
        paddingLeft: tokens.spacingHorizontalL,
        paddingRight: tokens.spacingHorizontalL,
        borderRadius: tokens.borderRadiusLarge,
        backgroundColor: tokens.colorNeutralBackground2,
        ...shorthands.border(tokens.strokeWidthThin, "solid", tokens.colorNeutralStroke2),
        transitionProperty: "border-color, background-color",
        transitionDuration: tokens.durationFaster,
        transitionTimingFunction: tokens.curveEasyEase,
        ":hover": {
            backgroundColor: tokens.colorNeutralBackground2Hover,
            ...shorthands.borderColor(tokens.colorNeutralStroke1)
        },
        "@media (prefers-reduced-motion: reduce)": {
            transitionDuration: "0ms"
        }
    },
    optionCompact: {
        paddingTop: tokens.spacingVerticalMNudge,
        paddingBottom: tokens.spacingVerticalMNudge,
        paddingLeft: tokens.spacingHorizontalM,
        paddingRight: tokens.spacingHorizontalM
    },
    optionSelected: {
        backgroundColor: tokens.colorBrandBackground2,
        ...shorthands.borderColor(tokens.colorBrandStroke1),
        ":hover": {
            backgroundColor: tokens.colorBrandBackground2Hover,
            ...shorthands.borderColor(tokens.colorBrandStroke1)
        }
    },
    optionBlockedSelected: {
        backgroundColor: tokens.colorStatusWarningBackground1,
        ...shorthands.borderColor(tokens.colorStatusWarningBorder1),
        ":hover": {
            backgroundColor: tokens.colorStatusWarningBackground1,
            ...shorthands.borderColor(tokens.colorStatusWarningBorder2)
        }
    },
    indicator: {
        marginTop: "2px",
        marginBottom: 0,
        marginLeft: 0,
        marginRight: tokens.spacingHorizontalM
    },
    indicatorCompact: {
        marginRight: tokens.spacingHorizontalSNudge
    },
    label: {
        alignSelf: "flex-start",
        flexGrow: 1,
        minWidth: 0,
        paddingTop: 0,
        paddingBottom: 0,
        paddingLeft: 0,
        paddingRight: 0,
        color: tokens.colorNeutralForeground1
    }
});

const resolveHelpLink = (config: ApplicationConfig, dimensions: ClassificationDimension[]): { dimension: ClassificationDimension; url: string } | undefined => {
    for (const dimension of dimensions) {
        const urls = classificationLevels(config, dimension)
            .map(level => level.info_url?.trim())
            .filter((url): url is string => Boolean(url && /^https?:\/\//i.test(url)));
        if (urls.length === 0) continue;

        try {
            const parsed = urls.map(url => new URL(url));
            const baseUrls = new Set(parsed.map(url => `${url.origin}${url.pathname}${url.search}`));
            // When levels point to anchors on the same guidance page, link to the overview page rather than the first level.
            if (baseUrls.size === 1 && parsed.some(url => url.hash)) {
                return { dimension, url: [...baseUrls][0] };
            }
            return { dimension, url: parsed[0].toString() };
        } catch {
            return { dimension, url: urls[0] };
        }
    }
    return undefined;
};

/**
 * Compact dialog that guides each document from classification through upload and checking
 * before seamlessly handing off to the document review editor.
 */
export const DocumentUploadDialog = ({
    filename,
    step,
    total,
    phase,
    selection,
    errorMessage,
    onSelectionChange,
    onUpload,
    onRetry,
    onChangeClassification,
    onSkip,
    onCancel,
    dimensions: requestedDimensions,
    levelFilter,
    classifyTitle,
    classifyHint,
    primaryActionLabel,
    cancelActionLabel,
    retryActionLabel,
    cancelDisabled = false,
    disallowUnsupported = false
}: Props) => {
    const { t } = useTranslation();
    const config = useConfigContext();
    const idPrefix = useId("document-upload");
    const titleId = `${idPrefix}-title`;
    const fluentStyles = useFluentStyles();

    const dimensions = (requestedDimensions ?? DIMENSIONS).filter(dimension => classificationLevels(config, dimension).length > 0);
    const levelsFor = (dimension: ClassificationDimension) => {
        const configured = classificationLevels(config, dimension);
        return levelFilter ? configured.filter(level => levelFilter(dimension, level)) : configured;
    };
    const isLevelBlocked = (dimension: ClassificationDimension, level: ClassificationLevel) =>
        disallowUnsupported ? !level.supported : isBlockedSourceLevel(config, dimension, level);

    const personalDataOptions = levelsFor("personal_data");
    const isCompactPersonalData = dimensions.length === 2 && personalDataOptions.length === 2 && personalDataOptions.every(level => level.title.length <= 28);
    const helpLink = resolveHelpLink(config, dimensions);
    const isMulti = total > 1;
    const hasMore = step < total;
    const isComplete = dimensions.every(dimension => {
        const selectedId = selection[sourceKey(dimension)];
        return Boolean(selectedId && levelsFor(dimension).some(level => level.id === selectedId));
    });

    const selectedLevel = (dimension: ClassificationDimension): ClassificationLevel | undefined => {
        const levelId = selection[sourceKey(dimension)];
        return levelId ? findClassificationLevel(config, dimension, levelId) : undefined;
    };

    const blockedSelection = dimensions
        .map(dimension => ({ dimension, level: selectedLevel(dimension) }))
        .find((entry): entry is { dimension: ClassificationDimension; level: ClassificationLevel } =>
            Boolean(entry.level && isLevelBlocked(entry.dimension, entry.level))
        );

    const chosenSummary = dimensions
        .map(dimension => selectedLevel(dimension)?.title)
        .filter(Boolean)
        .join(" · ");

    const titleText =
        phase === "uploading"
            ? t("document_library.upload_checking_title")
            : phase === "error"
              ? t("document_library.upload_failed_title")
              : (classifyTitle ?? t("document_library.classification_title"));

    const selectLevel = (dimension: ClassificationDimension, levelId: string) => {
        onSelectionChange({ ...selection, [sourceKey(dimension)]: levelId });
    };

    const renderLevelLabel = (dimension: ClassificationDimension, level: ClassificationLevel) => (
        <span className={styles.optionContent}>
            <span className={styles.levelTitleRow}>
                <Text weight="semibold">{level.title}</Text>
                {isLevelBlocked(dimension, level) && (
                    <span className={styles.notAllowed}>
                        <LockClosed12Regular aria-hidden />
                        <Caption1>{t("document_library.classification_not_allowed")}</Caption1>
                    </span>
                )}
            </span>
            {level.description && <Caption1 className={styles.muted}>{level.description}</Caption1>}
        </span>
    );

    const fieldLabel = (dimension: ClassificationDimension) =>
        dimension === "personal_data" && isCompactPersonalData
            ? t("document_library.classification_personal_data_question")
            : t(`document_library.classification_dimension_${dimension}`);

    const renderHelpLink = (url: string) => (
        <Link href={url} target="_blank" rel="noopener noreferrer" className={styles.helpLink}>
            <Caption1>
                {t("document_library.classification_help")}
                <Open12Regular aria-hidden className={styles.helpIcon} />
            </Caption1>
        </Link>
    );

    const blockedMessage =
        blockedSelection &&
        (blockedSelection.dimension === "personal_data"
            ? t("document_library.classification_blocked_personal_data", { level: blockedSelection.level.title })
            : t("document_library.classification_blocked", { level: blockedSelection.level.title }));

    return (
        <Dialog
            open
            modalType="modal"
            onOpenChange={(_, data) => {
                if (!data.open && !cancelDisabled) onCancel();
            }}
        >
            <DialogSurface aria-labelledby={titleId} className={fluentStyles.surface}>
                <DialogBody className={fluentStyles.body}>
                    <DialogTitle id={titleId}>{titleText}</DialogTitle>

                    <DialogContent className={styles.content}>
                        <div className={styles.metaRow}>
                            <span className={styles.metaMain}>
                                <span className={styles.file}>
                                    <DocumentTypeIcon filename={filename} />
                                    <Caption1 truncate wrap={false} title={filename}>
                                        {filename}
                                    </Caption1>
                                </span>
                                {isMulti && (
                                    <Badge tone="neutral" size="small">
                                        {t("document_library.classification_step", { current: step, total })}
                                    </Badge>
                                )}
                            </span>
                            {phase === "classify" && dimensions.length === 1 && helpLink && renderHelpLink(helpLink.url)}
                        </div>

                        {phase === "classify" && (
                            <div className={styles.dimensions}>
                                {classifyHint && <Caption1 className={styles.muted}>{classifyHint}</Caption1>}
                                {dimensions.map(dimension => {
                                    const value = selection[sourceKey(dimension)] ?? "";
                                    const options = levelsFor(dimension);
                                    const isRowGroup = isCompactPersonalData && dimension === "personal_data";
                                    const labelId = `${idPrefix}-${dimension}`;
                                    const group =
                                        options.length === 0 ? (
                                            <Caption1 key={dimension} className={styles.muted}>
                                                {t("document_library.source_confidentiality_no_replacement")}
                                            </Caption1>
                                        ) : (
                                            <RadioGroup
                                                key={dimension}
                                                className={isRowGroup ? fluentStyles.groupRow : fluentStyles.group}
                                                aria-labelledby={dimensions.length === 1 ? titleId : labelId}
                                                value={value}
                                                onChange={(_, data) => selectLevel(dimension, data.value)}
                                            >
                                                {options.map(level => {
                                                    const isSelected = value === level.id;
                                                    const isBlocked = isLevelBlocked(dimension, level);
                                                    return (
                                                        <Radio
                                                            key={level.id}
                                                            value={level.id}
                                                            className={mergeClasses(
                                                                fluentStyles.option,
                                                                dimensions.length > 1 && fluentStyles.optionCompact,
                                                                isSelected && (isBlocked ? fluentStyles.optionBlockedSelected : fluentStyles.optionSelected)
                                                            )}
                                                            indicator={{
                                                                className: mergeClasses(fluentStyles.indicator, isRowGroup && fluentStyles.indicatorCompact)
                                                            }}
                                                            label={{ className: fluentStyles.label, children: renderLevelLabel(dimension, level) }}
                                                        />
                                                    );
                                                })}
                                            </RadioGroup>
                                        );
                                    return dimensions.length === 1 ? (
                                        group
                                    ) : (
                                        <div key={dimension} className={styles.dimensionBlock}>
                                            <div className={styles.dimensionHeader}>
                                                <Label id={labelId}>{fieldLabel(dimension)}</Label>
                                                {helpLink?.dimension === dimension && renderHelpLink(helpLink.url)}
                                            </div>
                                            {group}
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {phase === "uploading" && (
                            <div className={styles.uploadingState} role="status" aria-live="polite">
                                <EdelweissSpinner size="medium" label={t("document_library.upload_checking")} />
                                {chosenSummary && <Caption1 className={styles.muted}>{chosenSummary}</Caption1>}
                            </div>
                        )}

                        {phase === "error" && (
                            <MessageBar intent="error" layout="multiline" role="alert">
                                <MessageBarBody>{errorMessage ?? t("document_library.upload_error_generic")}</MessageBarBody>
                            </MessageBar>
                        )}
                    </DialogContent>

                    <DialogActions fluid className={fluentStyles.actions}>
                        {phase === "classify" && blockedMessage ? (
                            <div className={styles.blockedFooter}>
                                <span className={styles.blockedNotice} role="status">
                                    <Warning16Filled aria-hidden className={styles.blockedIcon} />
                                    <Caption1Strong>{blockedMessage}</Caption1Strong>
                                </span>
                                <div className={styles.actionButtons}>
                                    <Button appearance="secondary" onClick={hasMore ? onSkip : onCancel}>
                                        {hasMore
                                            ? t("document_library.classification_skip")
                                            : (cancelActionLabel ?? t("document_library.classification_cancel"))}
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <div className={styles.actionButtons}>
                                {phase === "classify" && (
                                    <>
                                        <Button appearance="secondary" onClick={onCancel}>
                                            {cancelActionLabel ??
                                                t(isMulti ? "document_library.classification_cancel_all" : "document_library.classification_cancel")}
                                        </Button>
                                        <Button appearance="primary" disabled={!isComplete} onClick={onUpload}>
                                            {primaryActionLabel ?? t("document_library.classification_upload")}
                                        </Button>
                                    </>
                                )}

                                {phase === "uploading" && (
                                    <Button appearance="secondary" disabled={cancelDisabled} onClick={hasMore ? onSkip : onCancel}>
                                        {t(hasMore ? "document_library.classification_skip" : "common.cancel")}
                                    </Button>
                                )}

                                {phase === "error" && (
                                    <>
                                        <Button appearance="secondary" onClick={hasMore ? onSkip : onCancel}>
                                            {t(hasMore ? "document_library.classification_skip" : "common.close")}
                                        </Button>
                                        {onChangeClassification ? (
                                            <Button appearance="primary" onClick={onChangeClassification}>
                                                {t("document_library.classification_change")}
                                            </Button>
                                        ) : (
                                            <Button appearance="primary" onClick={onRetry}>
                                                {retryActionLabel ?? t("document_library.upload_retry")}
                                            </Button>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                    </DialogActions>
                </DialogBody>
            </DialogSurface>
        </Dialog>
    );
};
