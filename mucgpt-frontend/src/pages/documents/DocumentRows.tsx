import { Caption1, Tooltip } from "@fluentui/react-components";
import {
    ArrowClockwise16Regular,
    ArrowImport16Regular,
    ChatAdd16Regular,
    Delete16Regular,
    Dismiss16Regular,
    ErrorCircle20Regular
} from "@fluentui/react-icons";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { DocumentLibraryEntry } from "../../api/models";
import { DocumentTypeIcon } from "../../components/ChatDocuments/DocumentTypeIcon";
import { SensitiveContentBadge } from "../../components/ChatDocuments/SensitiveContentBadge";
import { getSensitiveFindings } from "../../components/ChatDocuments/sensitiveContent";
import { documentIsAttachable, getDocumentClassificationSummary } from "../../components/ChatDocuments/DocumentClassificationFields";
import { getClassificationIssueKey } from "../../components/ChatDocuments/uploadErrors";
import { formatFileSize, getLibraryStatusKey } from "../../components/ChatDocuments/documentSelection";
import { EdelweissSpinner } from "../../components/EdelweissSpinner";
import type { StoredParsedDocument } from "../../service/parsedDocumentStorage";
import { Button } from "../../ui/Button";
import { useConfigContext } from "../../context/ConfigContext";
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
    /** Compact status shown next to the name, e.g. a content guardrail badge. */
    badge?: ReactNode;
    meta: ReactNode;
    /** Announces changing meta text, e.g. upload progress or errors. */
    metaRole?: "status" | "alert";
    status?: "uploading" | "error";
    actions?: ReactNode;
    uploadId?: string;
}

const DocumentRow = ({ icon, name, badge, meta, metaRole, status, actions, uploadId }: DocumentRowProps) => (
    <li className={styles.row} data-status={status} data-upload-id={uploadId}>
        <span className={styles.rowIcon} aria-hidden="true">
            {icon}
        </span>
        <div className={styles.rowCopy}>
            <span className={styles.rowTitle}>
                <span className={styles.rowName}>{name}</span>
                {badge}
            </span>
            <Caption1 className={styles.rowMeta} role={metaRole}>
                {meta}
            </Caption1>
        </div>
        {actions && <div className={styles.rowActions}>{actions}</div>}
    </li>
);

const joinMeta = (parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ");

interface UploadRowProps {
    upload: PendingUpload;
    onRetry: () => void;
    onRemove: () => void;
}

export const UploadRow = ({ upload, onRetry, onRemove }: UploadRowProps) => {
    const { t } = useTranslation();
    const name = upload.file.name;
    const hasFailed = upload.errorMessage !== undefined;

    return (
        <DocumentRow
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
    formatDate: (value: string) => string;
    onStartChat: () => void;
    onReview: () => void;
    onDelete: () => void;
}

export const LibraryDocumentRow = ({ document, isBusy, formatDate, onStartChat, onReview, onDelete }: LibraryDocumentRowProps) => {
    const { t } = useTranslation();
    const config = useConfigContext();
    const statusKey = getLibraryStatusKey(document.status);
    const classifications = getDocumentClassificationSummary(document, config);
    const attachable = documentIsAttachable(document, config);
    const classificationIssueText = document.status === "ready" && !attachable ? t(getClassificationIssueKey(document.classification_issue)) : undefined;

    return (
        <DocumentRow
            icon={<DocumentTypeIcon filename={document.filename} size={20} />}
            name={document.filename}
            badge={
                document.status === "ready" && (
                    <SensitiveContentBadge
                        findings={getSensitiveFindings(document.guardrails.sensitive_content)}
                        confirmed={Boolean(document.guardrails.sensitive_content.confirmed_at)}
                    />
                )
            }
            meta={joinMeta([
                formatDate(document.created_at),
                formatFileSize(document.original_size),
                statusKey && t(statusKey),
                classificationIssueText,
                classifications
            ])}
            actions={
                <>
                    {(document.status === "ready" || document.status === "pending_review") && (
                        <Button appearance="subtle" disabled={isBusy} onClick={onReview}>
                            {document.status === "pending_review" ? t("document_library.resume_review") : t("document_library.review_action")}
                        </Button>
                    )}
                    {document.status === "ready" && (
                        <Button
                            appearance="subtle"
                            icon={<ChatAdd16Regular />}
                            aria-label={t("document_library.new_chat_aria", { name: document.filename })}
                            disabled={!attachable}
                            title={classificationIssueText}
                            onClick={onStartChat}
                        >
                            {t("document_library.new_chat")}
                        </Button>
                    )}
                    <Tooltip content={t("document_library.delete", { name: document.filename })} relationship="label">
                        <Button appearance="subtle" icon={<Delete16Regular />} disabled={isBusy} onClick={onDelete} />
                    </Tooltip>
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
