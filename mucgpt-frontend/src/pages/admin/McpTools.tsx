import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Body2, Button, Checkbox, Dropdown, Field, MessageBar, MessageBarBody, Option, Spinner, Title1 } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";

import { getAdminMcpSourcesApi, updateAdminMcpSourceToolsApi } from "../../api/core-client";
import type { AdminMCPSourceInfo, AdminMCPSourceListResponse } from "../../api/models";
import { ApiError } from "../../api/fetch-utils";
import { UserContext } from "../layout/UserContextProvider";
import styles from "./McpTools.module.css";

type Reconciliation = {
    sourceId: string;
    submitted: string[];
    phase: "reload" | "choose";
    outcome: "unknown" | "saved";
};

const sorted = (names: string[]) => [...new Set(names)].sort();
const sameNames = (left: string[], right: string[]) => sorted(left).join("\0") === sorted(right).join("\0");

const selectionFor = (source: AdminMCPSourceInfo): string[] => {
    if (source.admin_policy_configured) return sorted(source.admin_allowed_tools ?? []);
    if (source.discovery_status !== "available") return [];
    return sorted(source.tools.filter(tool => tool.deployment_permitted).map(tool => tool.name));
};

const McpTools = () => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { isAdmin, isLoading: isLoadingUser } = useContext(UserContext);
    const [sources, setSources] = useState<AdminMCPSourceInfo[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [baseline, setBaseline] = useState<string[]>([]);
    const [draft, setDraft] = useState<string[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [inventoryFresh, setInventoryFresh] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [reconciliation, setReconciliation] = useState<Reconciliation | null>(null);
    const submitting = useRef(false);
    const initialLoadStarted = useRef(false);

    const applySource = useCallback((source: AdminMCPSourceInfo | undefined) => {
        const next = source ? selectionFor(source) : [];
        setSelectedId(source?.id ?? null);
        setBaseline(next);
        setDraft(next);
    }, []);

    const reconcileInventory = useCallback(
        (inventory: AdminMCPSourceListResponse, pending: Reconciliation | null) => {
            setSources(inventory.sources);
            if (pending) {
                const source = inventory.sources.find(item => item.id === pending.sourceId);
                setSelectedId(source?.id ?? pending.sourceId);
                if (!source) {
                    setBaseline([]);
                    setDraft([]);
                    setReconciliation({ ...pending, phase: "choose" });
                    setNotice("admin.mcp_tools.source_missing");
                    return;
                }

                const authoritative = selectionFor(source);
                setBaseline(authoritative);
                setDraft(authoritative);
                const matches = source.admin_policy_configured && sameNames(source.admin_allowed_tools ?? [], pending.submitted);
                setReconciliation(matches ? null : { ...pending, phase: "choose" });
                setNotice(matches ? null : "admin.mcp_tools.reconciled");
                return;
            }

            applySource(inventory.sources.find(item => item.id === selectedId) ?? inventory.sources[0]);
            setReconciliation(null);
        },
        [applySource, selectedId]
    );

    const loadInventory = useCallback(
        async (pending: Reconciliation | null) => {
            setIsLoading(true);
            setError(null);
            try {
                const inventory = await getAdminMcpSourcesApi();
                setInventoryFresh(true);
                reconcileInventory(inventory, pending);
            } catch (loadError) {
                setInventoryFresh(false);
                if (loadError instanceof ApiError && (loadError.status === 401 || loadError.status === 403)) {
                    navigate("/unauthorized");
                } else if (pending) {
                    setReconciliation({ ...pending, phase: "reload" });
                    setError(pending.outcome === "saved" ? "admin.mcp_tools.saved_refresh_failed" : "admin.mcp_tools.write_unknown");
                } else {
                    setError(loadError instanceof Error ? loadError.message : t("admin.mcp_tools.load_failed"));
                }
            } finally {
                setIsLoading(false);
            }
        },
        [navigate, reconcileInventory, t]
    );

    useEffect(() => {
        if (!isLoadingUser && isAdmin && !initialLoadStarted.current) {
            initialLoadStarted.current = true;
            void loadInventory(null);
        }
    }, [isAdmin, isLoadingUser, loadInventory]);

    const source = sources.find(item => item.id === selectedId);
    const dirty = !sameNames(draft, baseline);
    const slashSource = Boolean(source?.id.includes("/"));
    const discoveryUnavailable = source?.discovery_status === "unavailable";
    const readOnly = !source || !inventoryFresh || discoveryUnavailable || slashSource || isSaving || isLoading || reconciliation !== null;
    const canSave = Boolean(source && !readOnly && (source.admin_policy_configured ? dirty : true));
    const message = (text: string, intent: "info" | "warning" | "error" = "info") => (
        <MessageBar intent={intent}>
            <MessageBarBody>{text}</MessageBarBody>
        </MessageBar>
    );

    const updateDraft = (name: string, checked: boolean) => {
        setDraft(current => sorted(checked ? [...current, name] : current.filter(item => item !== name)));
    };

    const removeSavedName = (name: string) => setDraft(current => current.filter(item => item !== name));
    const cancelDraft = () => {
        setDraft(baseline);
        setNotice(null);
    };
    const useServerSelection = () => {
        cancelDraft();
        setReconciliation(null);
    };
    const reapplySubmitted = () => {
        if (!reconciliation) return;
        setDraft(reconciliation.submitted);
        setReconciliation(null);
        setNotice(null);
    };

    const save = async () => {
        if (!source || !canSave || submitting.current) return;
        const submitted = sorted(draft);
        submitting.current = true;
        setIsSaving(true);
        setError(null);
        setNotice(null);
        try {
            await updateAdminMcpSourceToolsApi(source.id, { allowed_tools: submitted });
        } catch (saveError) {
            const status = saveError instanceof ApiError ? saveError.status : 0;
            if (status === 401 || status === 403) navigate("/unauthorized");
            else if (status === 422) {
                setError("admin.mcp_tools.validation_failed");
            } else if (status === 0 || status >= 500 || status === 408 || status === 429) {
                setReconciliation({ sourceId: source.id, submitted, phase: "reload", outcome: "unknown" });
                setError("admin.mcp_tools.write_unknown");
            } else {
                setError(saveError instanceof Error ? saveError.message : t("admin.mcp_tools.validation_failed"));
            }
            submitting.current = false;
            setIsSaving(false);
            return;
        }

        const pending: Reconciliation = { sourceId: source.id, submitted, phase: "reload", outcome: "saved" };
        setReconciliation(pending);
        try {
            const inventory = await getAdminMcpSourcesApi();
            reconcileInventory(inventory, pending);
        } catch (refreshError) {
            setReconciliation(pending);
            setError("admin.mcp_tools.saved_refresh_failed");
            if (refreshError instanceof ApiError && (refreshError.status === 401 || refreshError.status === 403)) navigate("/unauthorized");
        } finally {
            submitting.current = false;
            setIsSaving(false);
        }
    };

    if (isLoadingUser) return <Spinner label={t("common.loading")} />;
    if (!isAdmin) return <main className={styles.page}>{message(t("common.errors.unauthorized_title"), "error")}</main>;

    const discovered = new Set(source?.tools.map(tool => tool.name) ?? []);
    const savedRestricted = draft.filter(name => {
        const tool = source?.tools.find(item => item.name === name);
        return source?.allowlist_configured
            ? source.discovery_status === "available" && !source.missing_allowed_tools?.includes(name) && !tool?.deployment_permitted
            : tool?.deployment_permitted === false;
    });
    const savedUnavailable = draft.filter(name => !discovered.has(name) && !savedRestricted.includes(name));
    const unsavedNames = [...new Set([...savedRestricted, ...savedUnavailable])];
    const availableTools = source?.tools.filter(tool => tool.deployment_permitted) ?? [];
    const restrictedTools = source?.tools.filter(tool => !tool.deployment_permitted && !draft.includes(tool.name)) ?? [];
    const disableEditing = readOnly;

    return (
        <main className={styles.page}>
            <header className={styles.header}>
                <Title1>{t("admin.mcp_tools.title")}</Title1>
                <Button
                    appearance="secondary"
                    onClick={() => void loadInventory(reconciliation)}
                    disabled={isLoading || isSaving || (dirty && !reconciliation)}
                >
                    {t("admin.mcp_tools.reload")}
                </Button>
            </header>

            {error && message(error.startsWith("admin.mcp_tools.") ? t(error) : error, "error")}
            {notice && message(t(notice))}
            {isLoading && sources.length === 0 ? (
                <Spinner label={t("common.loading")} />
            ) : error && sources.length === 0 ? null : sources.length === 0 ? (
                message(t("admin.mcp_tools.no_sources"))
            ) : (
                <>
                    <Field label={t("admin.mcp_tools.source")}>
                        <Dropdown
                            value={source ? `${source.display_name || source.id} (${source.id})` : ""}
                            selectedOptions={source ? [source.id] : []}
                            onOptionSelect={(_, data) => {
                                const next = sources.find(item => item.id === data.optionValue);
                                if (next && !dirty && !reconciliation) {
                                    applySource(next);
                                    setError(null);
                                    setNotice(null);
                                }
                            }}
                            disabled={dirty || isLoading || isSaving || reconciliation !== null}
                        >
                            {sources.map(item => (
                                <Option key={item.id} value={item.id}>{`${item.display_name || item.id} (${item.id})`}</Option>
                            ))}
                        </Dropdown>
                    </Field>

                    {source ? (
                        <section className={styles.content} aria-label={t("admin.mcp_tools.nav")}>
                            <Body2>{t("admin.mcp_tools.inventory_note")}</Body2>
                            {!source.admin_policy_configured && message(t("admin.mcp_tools.no_policy"))}
                            {message(t("admin.mcp_tools.effect"))}
                            {discoveryUnavailable && message(t("admin.mcp_tools.unavailable"), "warning")}
                            {source.discovery_status === "available" && source.tools.length === 0 && message(t("admin.mcp_tools.empty"))}
                            {slashSource && message(t("admin.mcp_tools.slash_read_only"), "warning")}

                            <h2>{t("admin.mcp_tools.nav")}</h2>
                            <ul className={styles.toolList}>
                                {availableTools.map(tool => (
                                    <li key={tool.name}>
                                        <Checkbox
                                            checked={draft.includes(tool.name)}
                                            disabled={disableEditing}
                                            label={tool.name}
                                            onChange={(_, data) => updateDraft(tool.name, data.checked === true)}
                                            aria-describedby={`mcp-tool-description-${tool.name}`}
                                        />
                                        <Body2 id={`mcp-tool-description-${tool.name}`}>{tool.description}</Body2>
                                    </li>
                                ))}
                            </ul>

                            {restrictedTools.length > 0 && (
                                <>
                                    <h2>{t("admin.mcp_tools.deployment_restricted")}</h2>
                                    <ul className={styles.toolList}>
                                        {restrictedTools.map(tool => (
                                            <li key={tool.name}>
                                                <strong>{tool.name}</strong>
                                                <Body2>{tool.description}</Body2>
                                            </li>
                                        ))}
                                    </ul>
                                </>
                            )}

                            {unsavedNames.length > 0 && (
                                <ul className={styles.savedList}>
                                    {unsavedNames.map(name => (
                                        <li key={name} className={styles.savedRow}>
                                            <span>
                                                <strong>{name}</strong>
                                                <Body2>
                                                    {t(
                                                        savedRestricted.includes(name)
                                                            ? "admin.mcp_tools.deployment_restricted_saved"
                                                            : "admin.mcp_tools.unavailable_saved"
                                                    )}
                                                </Body2>
                                            </span>
                                            <Button appearance="subtle" size="small" disabled={disableEditing} onClick={() => removeSavedName(name)}>
                                                {t("admin.mcp_tools.remove", { name })}
                                            </Button>
                                        </li>
                                    ))}
                                </ul>
                            )}

                            {dirty && <Body2 role="status">{t("admin.mcp_tools.unsaved")}</Body2>}

                            {reconciliation?.phase === "choose" && (
                                <div>
                                    <Button appearance="secondary" onClick={useServerSelection} disabled={isLoading}>
                                        {t("admin.mcp_tools.use_server")}
                                    </Button>
                                    <Button appearance="secondary" onClick={reapplySubmitted} disabled={isLoading}>
                                        {t("admin.mcp_tools.reapply")}
                                    </Button>
                                </div>
                            )}

                            <div>
                                <Button appearance="primary" onClick={() => void save()} disabled={!canSave}>
                                    {isSaving ? t("common.loading") : t("components.assistant_editor.save")}
                                </Button>
                                <Button appearance="secondary" onClick={cancelDraft} disabled={!dirty || isSaving || reconciliation !== null}>
                                    {t("common.cancel")}
                                </Button>
                            </div>
                        </section>
                    ) : reconciliation ? (
                        <MessageBar intent="warning">
                            <MessageBarBody>
                                {t("admin.mcp_tools.source_missing")}{" "}
                                <Button appearance="subtle" onClick={() => setReconciliation(null)} disabled={isLoading}>
                                    {t("common.cancel")}
                                </Button>
                            </MessageBarBody>
                        </MessageBar>
                    ) : null}
                </>
            )}
        </main>
    );
};

export default McpTools;
