import { Caption1, DialogContent, MessageBar, MessageBarBody, Subtitle2, Tooltip, makeStyles, tokens } from "@fluentui/react-components";
import { ArrowRedo20Regular, ArrowUndo20Regular } from "@fluentui/react-icons";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../../ui/Button";
import { canSerializeReviewEditor, equivalentReviewMarkdown, markdownSemantics, reviewMarkdownExtensions, serializeReviewMarkdown } from "./reviewMarkdown";
import styles from "./ReviewRichMarkdownDialog.module.css";

type Props = {
    text: string;
    busy: boolean;
    error?: string;
    onDirtyChange: (dirty: boolean) => void;
    onSave: (markdown: string) => void;
    onSource: (markdown?: string) => void;
};

// Parsing and comparing a whole document runs on the UI thread. Large
// documents remain fully editable in source mode without this extra work.
const MAX_RICH_SOURCE_LENGTH = 250_000;

const useContentStyles = makeStyles({
    content: {
        display: "flex",
        flexDirection: "column",
        flexGrow: 1,
        minHeight: 0,
        maxHeight: "none",
        paddingTop: tokens.spacingVerticalL,
        paddingBottom: tokens.spacingVerticalL,
        paddingLeft: tokens.spacingHorizontalXL,
        paddingRight: tokens.spacingHorizontalXL
    }
});

/** The preflight runs before TipTap sees input, so unsupported images never load. */
export function ReviewRichMarkdownDialog(props: Props) {
    const { t } = useTranslation();
    const supported = useMemo(() => props.text.length <= MAX_RICH_SOURCE_LENGTH && markdownSemantics(props.text) !== null, [props.text]);
    const contentStyles = useContentStyles();
    if (!supported) {
        return (
            <>
                <DialogContent className={contentStyles.content}>
                    <Subtitle2 as="h3">{t("document_library.review_rich_title")}</Subtitle2>
                    <p>{t("document_library.review_rich_unsupported")}</p>
                </DialogContent>
                <footer className={styles.actions}>
                    <Button autoFocus appearance="primary" onClick={() => props.onSource()}>
                        {t("document_library.review_rich_source")}
                    </Button>
                </footer>
            </>
        );
    }
    return <RichEditorDialog {...props} />;
}

function RichEditorDialog({ text, busy, error, onDirtyChange, onSave, onSource }: Props) {
    const { t } = useTranslation();
    const contentStyles = useContentStyles();
    const initialDoc = useRef<ProseMirrorNode | null>(null);
    const sourceButton = useRef<HTMLButtonElement>(null);
    const focused = useRef(false);
    const [compatible, setCompatible] = useState<boolean | null>(null);
    const [dirty, setDirty] = useState(false);
    const [serializationError, setSerializationError] = useState(false);
    const editor = useEditor({
        extensions: reviewMarkdownExtensions(),
        content: text,
        editable: false,
        editorProps: {
            attributes: { role: "textbox", "aria-multiline": "true", "aria-label": t("document_library.review_rich_editor"), class: styles.editor },
            handlePaste(view, event) {
                const plain = event.clipboardData?.getData("text/plain");
                if (plain) view.dispatch(view.state.tr.insertText(plain.replace(/\r\n?/g, "\n")));
                return true;
            },
            // Browser HTML drops can introduce links, images or unsupported nodes.
            handleDrop: () => true
        },
        onUpdate: ({ editor: current }) => {
            const changed = !initialDoc.current?.eq(current.state.doc);
            setDirty(changed);
            onDirtyChange(changed);
            setSerializationError(false);
        }
    });
    const history = useEditorState({
        editor,
        selector: ({ editor: current }) => ({ undo: current?.can().undo() ?? false, redo: current?.can().redo() ?? false })
    });

    useEffect(() => {
        if (!editor) return;
        initialDoc.current = editor.state.doc;
        let safe = false;
        try {
            safe = equivalentReviewMarkdown(text, serializeReviewMarkdown(editor));
        } catch {
            safe = false;
        }
        setCompatible(safe);
    }, [editor, text]);

    useEffect(() => {
        editor?.setEditable(Boolean(compatible) && !busy, false);
    }, [editor, compatible, busy]);

    useEffect(() => {
        if (editor && compatible && !focused.current) {
            focused.current = true;
            editor.commands.focus("start");
        } else if (compatible === false && !focused.current) {
            focused.current = true;
            sourceButton.current?.focus();
        }
    }, [editor, compatible]);

    const getDraft = () => {
        if (!editor || !dirty) return undefined;
        try {
            const markdown = serializeReviewMarkdown(editor);
            if (canSerializeReviewEditor(editor, markdown)) return markdown;
        } catch {
            // Keep the live editor and its undo history when serialization fails.
        }
        setSerializationError(true);
        return null;
    };

    const returnToSource = () => {
        if (busy) return;
        const draft = getDraft();
        if (draft !== null) onSource(draft);
    };

    return (
        <>
            <DialogContent className={contentStyles.content}>
                <Subtitle2 as="h3">{t("document_library.review_rich_title")}</Subtitle2>
                {compatible === null ? null : !compatible ? (
                    <MessageBar intent="warning">
                        <MessageBarBody>{t("document_library.review_rich_unsupported")}</MessageBarBody>
                    </MessageBar>
                ) : (
                    <>
                        <p>{t("document_library.review_rich_hint")}</p>
                        {(error || serializationError) && (
                            <MessageBar intent="error">
                                <MessageBarBody>{error ?? t("document_library.review_rich_serialize_error")}</MessageBarBody>
                            </MessageBar>
                        )}
                        <div className={styles.editorContainer}>
                            <EditorContent editor={editor} />
                        </div>
                    </>
                )}
            </DialogContent>
            <footer className={styles.actions}>
                {busy && <Caption1 role="status">{t("document_library.review_checking_changes")}</Caption1>}
                {compatible && (
                    <>
                        <Tooltip content={t("document_library.review_undo")} relationship="label">
                            <Button
                                appearance="subtle"
                                icon={<ArrowUndo20Regular />}
                                disabled={busy || !history?.undo}
                                onClick={() => editor?.chain().focus().undo().run()}
                            />
                        </Tooltip>
                        <Tooltip content={t("document_library.review_redo")} relationship="label">
                            <Button
                                appearance="subtle"
                                icon={<ArrowRedo20Regular />}
                                disabled={busy || !history?.redo}
                                onClick={() => editor?.chain().focus().redo().run()}
                            />
                        </Tooltip>
                    </>
                )}
                <Button ref={sourceButton} appearance="secondary" disabled={busy} onClick={returnToSource}>
                    {t("document_library.review_rich_source")}
                </Button>
                {compatible && (
                    <Button
                        appearance="primary"
                        disabled={busy || !dirty}
                        onClick={() => {
                            const draft = getDraft();
                            if (draft !== undefined && draft !== null) onSave(draft);
                        }}
                    >
                        {t("document_library.review_rich_save")}
                    </Button>
                )}
            </footer>
        </>
    );
}
