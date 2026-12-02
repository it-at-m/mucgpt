import DOMPurify from "dompurify";
import { generateHTML } from "@tiptap/html";
import { Button, DrawerBody, DrawerHeader, DrawerHeaderTitle, OverlayDrawer } from "@fluentui/react-components";
import { ArrowUndo24Regular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";

import { useConfigContext } from "../../context/ConfigContext";
import type { CanvasRevision } from "../../service/canvasStorage";
import type { CanvasControllerInstance } from "../../hooks/useCanvasController";
import { canvasExtensions } from "./canvasExtensions";
import { withPolicyLinkMarks } from "./canvasLinkPolicy";
import { flattenImagesToText } from "./canvasLinkNeutralization";
import styles from "./CanvasVersionsDrawer.module.css";

// Revision previews are rendered via dangerouslySetInnerHTML, so links must
// not navigate anywhere (issue #228: markdown injection): their href is
// stripped, the link text stays visible. The hook must live on an isolated
// DOMPurify instance: hooks persist across every sanitize call of the shared
// instance and would strip the hrefs from all canvas export links.
const revisionPreviewPurify = DOMPurify(window);
revisionPreviewPurify.addHook("afterSanitizeAttributes", node => {
    const element = node as Element;
    if (element.namespaceURI === "http://www.w3.org/1999/xhtml" && element.tagName === "A") {
        element.removeAttribute("href");
        element.removeAttribute("xlink:href");
    }
});
export { revisionPreviewPurify };

interface Props {
    open: boolean;
    onClose: () => void;
    controller: CanvasControllerInstance;
    disabled?: boolean;
}

interface RevisionGroup {
    key: string;
    title: string;
    revisions: CanvasRevision[];
}

const buildGroups = (revisions: { auto: CanvasRevision[]; manual: CanvasRevision[] }, t: (key: string) => string): RevisionGroup[] => [
    { key: "manual", title: t("canvas.versions.manual_group"), revisions: [...revisions.manual].reverse() },
    { key: "auto", title: t("canvas.versions.auto_group"), revisions: [...revisions.auto].reverse() }
];

export const CanvasVersionsDrawer = ({ open, onClose, controller, disabled = false }: Props) => {
    const { t, i18n } = useTranslation();
    const { allowed_link_domains: allowedDomains } = useConfigContext();
    const groups = buildGroups(controller.revisions, t);

    const formatTimestamp = (timestamp: number) =>
        new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(timestamp));

    const formatSource = (source: CanvasRevision["source"]) => t(`canvas.versions.source_${source}`);

    const previewHtml = (docJson: unknown) => {
        try {
            // The preview must fetch nothing: images render as their
            // "alt (url)" text, links keep their text without a href.
            const rawHtml = flattenImagesToText(
                generateHTML(withPolicyLinkMarks(docJson, allowedDomains) as Parameters<typeof generateHTML>[0], canvasExtensions()),
                allowedDomains
            );
            return revisionPreviewPurify.sanitize(rawHtml, { USE_PROFILES: { html: true } });
        } catch (error) {
            console.error("Canvas revision preview failed:", error);
            return "";
        }
    };

    return (
        <OverlayDrawer open={open} position="end" size="medium" onOpenChange={(_, data) => !data.open && onClose()}>
            <DrawerHeader>
                <DrawerHeaderTitle>{t("canvas.versions.title")}</DrawerHeaderTitle>
            </DrawerHeader>
            <DrawerBody>
                {groups.every(group => group.revisions.length === 0) && <p className={styles.empty}>{t("canvas.versions.empty")}</p>}
                {groups.map(
                    group =>
                        group.revisions.length > 0 && (
                            <section key={group.key} className={styles.group} aria-label={group.title}>
                                <h3 className={styles.groupTitle}>{group.title}</h3>
                                {group.revisions.map((revision, index) => (
                                    <article key={`${revision.source}-${revision.revision}-${index}`} className={styles.revision}>
                                        <div className={styles.revisionHeader}>
                                            <span className={styles.timestamp}>{formatTimestamp(revision.timestamp)}</span>
                                            <span className={styles.source}>{formatSource(revision.source)}</span>
                                        </div>
                                        <div
                                            className={styles.preview}
                                            // Preview of our own editor output, sanitized as defense in depth.
                                            dangerouslySetInnerHTML={{ __html: previewHtml(revision.doc_json) }}
                                        />
                                        <div className={styles.revisionActions}>
                                            <Button
                                                appearance="secondary"
                                                size="small"
                                                icon={<ArrowUndo24Regular />}
                                                disabled={disabled}
                                                onClick={() => controller.restore(revision.revision)}
                                            >
                                                {t("canvas.versions.restore")}
                                            </Button>
                                        </div>
                                    </article>
                                ))}
                            </section>
                        )
                )}
            </DrawerBody>
        </OverlayDrawer>
    );
};
