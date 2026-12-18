import { Caption1, Menu, MenuDivider, MenuList, MenuPopover, MenuTrigger, Tooltip, makeStyles, mergeClasses } from "@fluentui/react-components";
import {
    ArrowClockwise16Regular,
    ArrowImport16Regular,
    ChatAdd16Regular,
    CheckmarkCircle12Regular,
    Clock12Regular,
    Delete16Regular,
    Dismiss16Regular,
    Edit16Regular,
    ErrorCircle20Regular,
    Globe12Regular,
    LockClosed12Regular,
    MoreHorizontal20Regular,
    Person12Regular,
    Play16Regular,
    Shield12Regular,
    Warning12Regular
} from "@fluentui/react-icons";
import type { ReactElement, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { ApplicationConfig, ClassificationColor, ClassificationDimension, ClassificationLevel, DocumentLibraryEntry } from "../../api/models";
import { DocumentTypeIcon } from "../../components/ChatDocuments/DocumentTypeIcon";
import { documentIsAttachable } from "../../components/ChatDocuments/DocumentClassificationFields";
import { getClassificationIssueKey } from "../../components/ChatDocuments/uploadErrors";
import { formatFileSize } from "../../components/ChatDocuments/documentSelection";
import { EdelweissSpinner } from "../../components/EdelweissSpinner";
import { useConfigContext } from "../../context/ConfigContext";
import type { StoredParsedDocument } from "../../service/parsedDocumentStorage";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { MenuItem } from "../../ui/MenuItem";
import { classificationLevels, findClassificationLevel } from "../../utils/classification";
import styles from "./Documents.module.css";

export interface PendingUpload {
    id: string;
    file: File;
    errorMessage?: string;
    /** Set once the upload succeeded; the row is removed when the reloaded list contains this document. */
    documentId?: string;
    /** Server-side staged upload to resume if review initialization previously failed. */
    pendingReviewDocumentId?: string;
}

interface DocumentRowProps {
    icon: ReactNode;
    name: string;
    meta: ReactNode;
    /** Announces changing meta text, e.g. upload progress or errors. */
    metaRole?: "status" | "alert";
    /** Middle slot: valid classification tags for ready documents, or the single attention notice when review/reclassification is needed. */
    middleContent?: ReactNode;
    /** Uses the 3-column desktop grid when the middle slot is active. */
    showMiddleColumn?: boolean;
    /** Visual semantic tone for rows requiring user attention. */
    tone?: "warning";
    status?: "uploading" | "error";
    actions?: ReactNode;
    uploadId?: string;
}

const DocumentRow = ({ icon, name, meta, metaRole, middleContent, showMiddleColumn = false, tone, status, actions, uploadId }: DocumentRowProps) => {
    const hasMiddleColumn = showMiddleColumn || Boolean(middleContent);

    return (
        <li
            className={mergeClasses(styles.row, hasMiddleColumn ? styles.rowWithTags : styles.rowCompact)}
            data-status={status}
            data-tone={tone}
            data-upload-id={uploadId}
        >
            <div className={styles.rowMain}>
                <span className={styles.rowIcon} aria-hidden="true">
                    {icon}
                </span>
                <div className={styles.rowCopy}>
                    <span className={styles.rowName} title={name}>
                        {name}
                    </span>
                    <Caption1 className={styles.rowMeta} role={metaRole}>
                        {meta}
                    </Caption1>
                </div>
            </div>
            {hasMiddleColumn && <div className={styles.rowTags}>{middleContent}</div>}
            {actions && <div className={styles.rowActions}>{actions}</div>}
        </li>
    );
};

const joinMeta = (parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ");

const renderLevelIcon = (slug?: string | null): ReactElement | undefined => {
    switch (slug) {
        case "globe":
            return <Globe12Regular />;
        case "shield":
            return <Shield12Regular />;
        case "lock-closed":
        case "person-lock":
            return <LockClosed12Regular />;
        case "person":
            return <Person12Regular />;
        case "checkmark-circle":
            return <CheckmarkCircle12Regular />;
        default:
            return undefined;
    }
};

const useBadgeStyles = makeStyles({
    // Override Fluent Badge's centered inline-flex alignment so long labels truncate cleanly at the right edge instead of wrapping/clipping.
    tag: {
        justifyContent: "flex-start",
        maxWidth: "100%",
        overflow: "hidden"
    }
});

const renderLevelBadge = (level: ClassificationLevel, key: string, tooltip: string, badgeClassName: string) => {
    const colorMap: Record<ClassificationColor, "informative" | "success" | "warning" | "danger" | "brand" | undefined> = {
        neutral: undefined,
        info: "informative",
        success: "success",
        warning: "warning",
        danger: "danger",
        brand: "brand"
    };
    const isNeutral = !level.color || level.color === "neutral";
    const fluentColor = colorMap[level.color ?? "neutral"];

    return (
        <Tooltip key={key} content={tooltip} relationship="description">
            <Badge
                // The dimension, level and source-to-final change live only in the tooltip; make it reachable for keyboard users.
                tabIndex={0}
                size="medium"
                shape="rounded"
                tone={isNeutral ? "neutral" : undefined}
                appearance={isNeutral ? undefined : "tint"}
                color={fluentColor}
                icon={renderLevelIcon(level.icon)}
                className={mergeClasses(styles.tagBadge, badgeClassName)}
            >
                <span className={styles.tagBadgeLabel}>{level.title}</span>
            </Badge>
        </Tooltip>
    );
};

/**
 * Renders the middle column content:
 * - For documents requiring attention (`pending_review`, `deleting`, or needing reclassification),
 *   shows only the single warning/status message and omits provisional or partial classification badges.
 * - For ready, attachable documents, shows valid classification badges (and an unconfirmed sensitive-content warning if present).
 */
const renderMiddleContent = (
    document: DocumentLibraryEntry,
    attachable: boolean,
    config: ApplicationConfig,
    t: ReturnType<typeof useTranslation>["t"],
    badgeClassName: string
): ReactNode => {
    if (document.status === "processing") {
        return null;
    }

    if (document.status === "pending_review") {
        return (
            <span className={styles.noticeLine} role="status">
                <Clock12Regular aria-hidden="true" className={styles.noticeIcon} />
                <Caption1 className={styles.noticeText}>{t("document_library.pending_review_badge")}</Caption1>
            </span>
        );
    }

    if (document.status === "deleting") {
        return (
            <span className={styles.noticeLine} role="status">
                <Warning12Regular aria-hidden="true" className={styles.noticeIcon} />
                <Caption1 className={styles.noticeText}>{t("document_library.deleting")}</Caption1>
            </span>
        );
    }

    if (document.status === "ready" && !attachable) {
        return (
            <span className={styles.noticeLine} role="status">
                <Warning12Regular aria-hidden="true" className={styles.noticeIcon} />
                <Caption1 className={styles.noticeText}>{t(getClassificationIssueKey(document.classification_issue))}</Caption1>
            </span>
        );
    }

    const items: ReactNode[] = [];
    const configuredDimensions = (["confidentiality", "personal_data"] as ClassificationDimension[]).filter(
        dimension => classificationLevels(config, dimension).length > 0
    );

    for (const dimension of configuredDimensions) {
        const finalId = dimension === "confidentiality" ? document.confidentiality_level_id : document.personal_data_level_id;
        const sourceId = dimension === "confidentiality" ? document.source_confidentiality_level_id : document.source_personal_data_level_id;
        if (!finalId) continue;

        const level = findClassificationLevel(config, dimension, finalId);
        if (!level || !level.supported) continue;

        const dimensionLabel = t(`document_library.classification_dimension_${dimension}`);
        const sourceLevel = sourceId ? findClassificationLevel(config, dimension, sourceId) : undefined;
        const sourceTitle = sourceLevel?.title ?? sourceId;
        const labelWithChange =
            sourceId && sourceId !== finalId && sourceTitle
                ? t("document_library.classification_tooltip_changed", { dimension: dimensionLabel, final: level.title, source: sourceTitle })
                : `${dimensionLabel}: ${level.title}`;
        const tooltip = level.description ? `${labelWithChange} (${level.description})` : labelWithChange;

        items.push(renderLevelBadge(level, dimension, tooltip, badgeClassName));
    }

    return items.length > 0 ? items : null;
};

interface UploadRowProps {
    upload: PendingUpload;
    showClassificationColumn: boolean;
    onRetry: () => void;
    onRemove: () => void;
}

export const UploadRow = ({ upload, showClassificationColumn, onRetry, onRemove }: UploadRowProps) => {
    const { t } = useTranslation();
    const name = upload.file.name;
    const hasFailed = upload.errorMessage !== undefined;

    return (
        <DocumentRow
            showMiddleColumn={showClassificationColumn}
            uploadId={upload.id}
            icon={hasFailed ? <ErrorCircle20Regular /> : <EdelweissSpinner size="tiny" labelPosition="after" />}
            name={name}
            meta={upload.errorMessage ?? t("document_library.loading")}
            metaRole={hasFailed ? "alert" : "status"}
            status={hasFailed ? "error" : "uploading"}
            actions={
                !upload.documentId && (
                    <>
                        {hasFailed && (
                            <Tooltip content={t("document_library.retry_upload", { name })} relationship="label">
                                <Button appearance="subtle" icon={<ArrowClockwise16Regular />} onClick={onRetry} />
                            </Tooltip>
                        )}
                        <Tooltip content={t(hasFailed ? "document_library.remove" : "document_library.cancel_upload", { name })} relationship="label">
                            <Button appearance="subtle" icon={<Dismiss16Regular />} onClick={onRemove} />
                        </Tooltip>
                    </>
                )
            }
        />
    );
};

interface LibraryDocumentRowProps {
    document: DocumentLibraryEntry;
    isBusy: boolean;
    showClassificationColumn: boolean;
    formatDate: (value: string) => string;
    onStartChat: () => void;
    onReview: () => void;
    onDelete: () => void;
}

export const LibraryDocumentRow = ({ document, isBusy, showClassificationColumn, formatDate, onStartChat, onReview, onDelete }: LibraryDocumentRowProps) => {
    const { t } = useTranslation();
    const config = useConfigContext();
    const badgeStyles = useBadgeStyles();
    const attachable = documentIsAttachable(document, config);
    const hasOverflowMenu = document.status === "ready" || document.status === "pending_review";
    const needsAttention = document.status === "pending_review" || document.status === "deleting" || (document.status === "ready" && !attachable);
    const processingHint = document.status === "processing" ? t("document_library.processing") : undefined;

    return (
        <DocumentRow
            showMiddleColumn={showClassificationColumn}
            tone={needsAttention ? "warning" : undefined}
            icon={
                document.status === "processing" ? (
                    <EdelweissSpinner size="tiny" labelPosition="after" />
                ) : (
                    <DocumentTypeIcon filename={document.filename} size={20} />
                )
            }
            name={document.filename}
            meta={joinMeta([formatDate(document.created_at), formatFileSize(document.original_size), processingHint])}
            middleContent={renderMiddleContent(document, attachable, config, t, badgeStyles.tag)}
            actions={
                <>
                    {document.status === "ready" && attachable && (
                        <Button
                            appearance="subtle"
                            icon={<ChatAdd16Regular />}
                            aria-label={t("document_library.new_chat_aria", { name: document.filename })}
                            disabled={isBusy}
                            onClick={onStartChat}
                        >
                            {t("document_library.new_chat")}
                        </Button>
                    )}
                    {document.status === "ready" && !attachable && (
                        <Button appearance="secondary" icon={<Edit16Regular />} disabled={isBusy} onClick={onReview}>
                            {t("document_library.reclassify_action")}
                        </Button>
                    )}
                    {document.status === "pending_review" && (
                        <Button appearance="secondary" icon={<Play16Regular />} disabled={isBusy} onClick={onReview}>
                            {t("document_library.resume_review")}
                        </Button>
                    )}
                    {hasOverflowMenu ? (
                        <Menu positioning="below-end">
                            <MenuTrigger disableButtonEnhancement>
                                <Button
                                    appearance="subtle"
                                    icon={<MoreHorizontal20Regular />}
                                    aria-label={t("document_library.more_actions", { name: document.filename })}
                                    disabled={isBusy}
                                />
                            </MenuTrigger>
                            <MenuPopover>
                                <MenuList>
                                    {document.status === "ready" && (
                                        <MenuItem icon={<Edit16Regular />} onClick={onReview}>
                                            {t("document_library.review_and_edit")}
                                        </MenuItem>
                                    )}
                                    {document.status === "pending_review" && (
                                        <MenuItem icon={<Play16Regular />} onClick={onReview}>
                                            {t("document_library.resume_review")}
                                        </MenuItem>
                                    )}
                                    <MenuDivider />
                                    <MenuItem icon={<Delete16Regular />} tone="danger" onClick={onDelete}>
                                        {t("common.delete")}
                                    </MenuItem>
                                </MenuList>
                            </MenuPopover>
                        </Menu>
                    ) : (
                        <Tooltip content={t("document_library.delete", { name: document.filename })} relationship="label">
                            <Button appearance="subtle" icon={<Delete16Regular />} disabled={isBusy} onClick={onDelete} />
                        </Tooltip>
                    )}
                </>
            }
        />
    );
};

interface LegacyDocumentRowProps {
    document: StoredParsedDocument;
    isBusy: boolean;
    canMigrate: boolean;
    formatDate: (value: string) => string;
    onMigrate: () => void;
    onDelete: () => void;
}

export const LegacyDocumentRow = ({ document, isBusy, canMigrate, formatDate, onMigrate, onDelete }: LegacyDocumentRowProps) => {
    const { t } = useTranslation();

    return (
        <DocumentRow
            icon={isBusy ? <EdelweissSpinner size="tiny" labelPosition="after" /> : <DocumentTypeIcon filename={document.name} size={20} />}
            name={document.name}
            meta={joinMeta([formatDate(document.parsedAt), formatFileSize(document.size)])}
            actions={
                <>
                    <Button
                        icon={<ArrowImport16Regular />}
                        aria-label={t("document_library.legacy_migrate_aria", { name: document.name })}
                        disabled={isBusy || !canMigrate}
                        onClick={onMigrate}
                    >
                        {t("document_library.legacy_migrate")}
                    </Button>
                    <Tooltip content={t("document_library.legacy_delete", { name: document.name })} relationship="label">
                        <Button appearance="subtle" icon={<Delete16Regular />} disabled={isBusy} onClick={onDelete} />
                    </Tooltip>
                </>
            }
        />
    );
};
