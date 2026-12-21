import { type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    Body1,
    Caption1,
    Checkbox,
    Field,
    MessageBar,
    MessageBarActions,
    MessageBarBody,
    Spinner,
    Title1,
    useRestoreFocusTarget
} from "@fluentui/react-components";
import { ArrowSyncRegular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";

import { getAdminMcpSourcesApi, updateAdminMcpSourceToolsApi } from "../../api/core-client";
import type { AdminMCPSourceInfo, AdminMCPSourceListResponse } from "../../api/models";
import { ApiError } from "../../api/fetch-utils";
import { Button } from "../../ui/Button";
import { Dropdown } from "../../ui/Dropdown";
import { Option } from "../../ui/Option";
import { toIntlLocale } from "../../utils/locale";
import { UserContext } from "../layout/UserContextProvider";
import { buildMcpToolGroups } from "./mcpToolGroups";
import { McpToolRow } from "./McpToolRow";
import { McpToolsSaveDialog } from "./McpToolsSaveDialog";
import styles from "./McpTools.module.css";

type Reconciliation = {
    sourceId: string;
    submitted: string[];
    phase: "reload" | "choose";
    outcome: "unknown" | "saved";
};

const sorted = (names: string[]) => [...new Set(names)].sort();
const sameNames = (left: string[], right: string[]) => sorted(left).join("\0") === sorted(right).join("\0");

const without = (names: string[], excluded: string[]) => names.filter(name => !excluded.includes(name));

const selectionFor = (source: AdminMCPSourceInfo): string[] => {
    if (source.admin_policy_configured) return sorted(source.admin_allowed_tools ?? []);
    if (source.discovery_status !== "available") return [];
    return sorted(source.tools.filter(tool => tool.deployment_permitted).map(tool => tool.name));
};

const McpTools = () => {
    const { t, i18n } = useTranslation();
    const restoreFocusTarget = useRestoreFocusTarget();
    const navigate = useNavigate();
    const { isAdmin, isLoading: isLoadingUser } = useContext(UserContext);
    const [sources, setSources] = useState<AdminMCPSourceInfo[]>([]);
    const [selectedKey, setSelectedKey] = useState<string | null>(null);
    const [baseline, setBaseline] = useState<string[]>([]);
    const [draft, setDraft] = useState<string[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [inventoryFresh, setInventoryFresh] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isConfirming, setIsConfirming] = useState(false);
    const [reconciliation, setReconciliation] = useState<Reconciliation | null>(null);
    const saveButtonRef = useRef<HTMLButtonElement | null>(null);
    const saveStatusRef = useRef<HTMLDivElement | null>(null);
    const focusSaveStatusAfterSave = useRef(false);
    const submitting = useRef(false);
    const initialLoadStarted = useRef(false);

    const applySource = useCallback((source: AdminMCPSourceInfo | undefined) => {
        const next = source ? selectionFor(source) : [];
        setBaseline(next);
        setDraft(next);
    }, []);

    const reconcileInventory = useCallback(
        (inventory: AdminMCPSourceListResponse, pending: Reconciliation | null) => {
            const nextGroups = buildMcpToolGroups(inventory.sources);
            const sameGroup = nextGroups.find(item => item.key === selectedKey);
            setSources(inventory.sources);
            if (pending) {
                const source = inventory.sources.find(item => item.id === pending.sourceId);
                const group = sameGroup ?? nextGroups.find(item => item.sourceId === pending.sourceId);
                setSelectedKey(group?.key ?? null);
                applySource(source);
                const matches = source?.admin_policy_configured && sameNames(source.admin_allowed_tools ?? [], pending.submitted);
                setReconciliation(matches ? null : { ...pending, phase: "choose" });
                return;
            }

            const group = sameGroup ?? nextGroups[0];
            setSelectedKey(group?.key ?? null);
            applySource(inventory.sources.find(item => item.id === group?.sourceId));
            setReconciliation(null);
        },
        [applySource, selectedKey]
    );

    const loadInventory = useCallback(
        async (pending: Reconciliation | null, forceReload = false) => {
            setIsLoading(true);
            setError(null);
            try {
                const inventory = await getAdminMcpSourcesApi(forceReload);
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

    useEffect(() => {
        if (isConfirming || isSaving || !focusSaveStatusAfterSave.current) return;
        focusSaveStatusAfterSave.current = false;
        if (saveButtonRef.current && !saveButtonRef.current.disabled) {
            saveButtonRef.current.focus();
        } else {
            saveStatusRef.current?.focus();
        }
    }, [isConfirming, isSaving]);

    const groups = useMemo(() => buildMcpToolGroups(sources), [sources]);
    const selectedGroup = groups.find(item => item.key === selectedKey);
    const source = sources.find(item => item.id === selectedGroup?.sourceId);
    const dirty = !sameNames(draft, baseline);
    const slashSource = Boolean(source?.id.includes("/"));
    const discoveryUnavailable = source?.discovery_status === "unavailable";
    const readOnly = !source || !inventoryFresh || discoveryUnavailable || slashSource || isSaving || isLoading || reconciliation !== null;
    const canSave = Boolean(source && !readOnly && (source.admin_policy_configured ? dirty : true));

    const setAllowed = (names: string[], allowed: boolean) => setDraft(current => sorted(allowed ? [...current, ...names] : without(current, names)));
    const chooseGroup = (key: string | undefined) => {
        const next = groups.find(item => item.key === key);
        if (!next || reconciliation || (dirty && next.sourceId !== source?.id)) return;
        setSelectedKey(next.key);
        if (next.sourceId !== source?.id) {
            applySource(sources.find(item => item.id === next.sourceId));
        }
        setError(null);
    };
    const discardDraft = () => setDraft(baseline);
    const useServerSelection = () => {
        discardDraft();
        setReconciliation(null);
    };
    const reapplySubmitted = () => {
        if (!reconciliation) return;
        setDraft(reconciliation.submitted);
        setReconciliation(null);
    };

    const save = async () => {
        if (!source || !canSave || submitting.current) return;
        const submitted = sorted(draft);
        submitting.current = true;
        focusSaveStatusAfterSave.current = true;
        setIsSaving(true);
        setIsConfirming(false);
        setError(null);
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

    const statusBar = (text: string, intent: "info" | "warning" | "error" = "info", actions?: ReactNode) => (
        <MessageBar className={styles.status} intent={intent} layout="multiline">
            <MessageBarBody>{text}</MessageBarBody>
            {actions && <MessageBarActions>{actions}</MessageBarActions>}
        </MessageBar>
    );

    /** Shows only the most important message, so that it does not get lost among others. */
    const renderStatus = () => {
        if (error) return statusBar(error.startsWith("admin.mcp_tools.") ? t(error) : error, "error");
        if (reconciliation?.phase === "choose") {
            if (!source) {
                return statusBar(
                    t("admin.mcp_tools.source_missing"),
                    "warning",
                    <Button onClick={() => setReconciliation(null)} disabled={isLoading}>
                        {t("common.cancel")}
                    </Button>
                );
            }
            return statusBar(
                t("admin.mcp_tools.reconciled"),
                "warning",
                <>
                    <Button onClick={useServerSelection} disabled={isLoading}>
                        {t("admin.mcp_tools.use_server")}
                    </Button>
                    <Button onClick={reapplySubmitted} disabled={isLoading}>
                        {t("admin.mcp_tools.reapply")}
                    </Button>
                </>
            );
        }
        if (isLoading && sources.length === 0) return null;
        if (sources.length === 0) return statusBar(t("admin.mcp_tools.no_sources"));
        if (discoveryUnavailable) return statusBar(t("admin.mcp_tools.unavailable"), "warning");
        if (slashSource) return statusBar(t("admin.mcp_tools.slash_read_only"), "warning");
        if (source && source.tools.length === 0) return statusBar(t("admin.mcp_tools.empty"));
        return null;
    };

    if (isLoadingUser) return <Spinner label={t("common.loading")} />;
    if (!isAdmin) return <div className={styles.page}>{statusBar(t("common.errors.unauthorized_title"), "error")}</div>;

    const groupTools = source?.tools.filter(tool => tool.group === selectedGroup?.group) ?? [];
    const editableNames = groupTools.filter(tool => tool.deployment_permitted).map(tool => tool.name);
    const allowedCount = editableNames.filter(name => draft.includes(name)).length;

    // Saved names without a discovered tool have no group of their own, so the server's first group lists them.
    const isFirstGroupOfSource = groups.find(item => item.sourceId === source?.id)?.key === selectedGroup?.key;
    const undiscoveredNames =
        source && isFirstGroupOfSource
            ? without(
                  draft,
                  source.tools.map(tool => tool.name)
              )
            : [];
    const undiscoveredBadge = (name: string) => {
        // While discovery is unavailable nothing is known about the name, and the status message already says so.
        if (!source || discoveryUnavailable) return undefined;
        const isRestricted = source.allowlist_configured && !source.missing_allowed_tools?.includes(name);
        return t(isRestricted ? "admin.mcp_tools.deployment_restricted_saved" : "admin.mcp_tools.unavailable_saved");
    };

    const added = without(draft, baseline);
    const removed = without(baseline, draft);
    const saveStatus = dirty
        ? t("admin.mcp_tools.changes", { allowed: added.length, blocked: removed.length })
        : t(source?.admin_policy_configured ? "admin.mcp_tools.no_changes" : "admin.mcp_tools.no_fixed_list");

    return (
        <div className={styles.page}>
            <div className={styles.contentWrapper}>
                <header className={styles.header}>
                    <div className={styles.headerCopy}>
                        <Title1 as="h1">{t("admin.mcp_tools.title")}</Title1>
                        <Body1>{t("admin.mcp_tools.subtitle")}</Body1>
                    </div>
                    <Button
                        appearance="subtle"
                        icon={isLoading ? <Spinner size="tiny" /> : <ArrowSyncRegular />}
                        // Recovering from an unclear save only needs the saved list, so it must not depend on reachable MCP servers.
                        onClick={() => void loadInventory(reconciliation, reconciliation === null)}
                        disabled={isLoading || isSaving || (dirty && !reconciliation)}
                    >
                        {t("admin.mcp_tools.reload")}
                    </Button>
                </header>

                {groups.length > 0 && (
                    <Field className={styles.groupField} label={t("admin.mcp_tools.source")}>
                        <Dropdown
                            value={selectedGroup ? `${selectedGroup.label} — ${t("admin.mcp_tools.source_id", { id: selectedGroup.sourceId })}` : ""}
                            selectedOptions={selectedGroup ? [selectedGroup.key] : []}
                            onOptionSelect={(_, data) => chooseGroup(data.optionValue)}
                            disabled={isLoading || isSaving || reconciliation !== null}
                        >
                            {groups.map(item => {
                                const optionLabel = `${item.label} — ${t("admin.mcp_tools.source_id", { id: item.sourceId })}`;
                                return (
                                    <Option key={item.key} value={item.key} disabled={dirty && item.sourceId !== source?.id}>
                                        {optionLabel}
                                    </Option>
                                );
                            })}
                        </Dropdown>
                    </Field>
                )}

                {renderStatus()}
                {isLoading && sources.length === 0 && <Spinner label={t("common.loading")} />}

                {source && selectedGroup && (
                    <>
                        {groupTools.length + undiscoveredNames.length > 0 && (
                            <section className={styles.tools} aria-label={selectedGroup.label}>
                                {editableNames.length > 0 && (
                                    <div className={styles.toolsHeader}>
                                        <Checkbox
                                            checked={allowedCount === 0 ? false : allowedCount === editableNames.length ? true : "mixed"}
                                            disabled={readOnly}
                                            label={t("admin.mcp_tools.all_tools")}
                                            onChange={() => setAllowed(editableNames, allowedCount < editableNames.length)}
                                        />
                                        <Caption1 className={styles.secondary}>
                                            {t("admin.mcp_tools.allowed_count", { allowed: allowedCount, total: groupTools.length })}
                                        </Caption1>
                                    </div>
                                )}
                                <ul className={styles.toolList}>
                                    {groupTools.map(tool => {
                                        const isSaved = draft.includes(tool.name);
                                        const row = { name: tool.name, description: tool.description, checked: isSaved, disabled: readOnly };
                                        const key = `${source.id}/${tool.name}`;
                                        return tool.deployment_permitted ? (
                                            <McpToolRow key={key} {...row} onChange={checked => setAllowed([tool.name], checked)} />
                                        ) : (
                                            <McpToolRow
                                                key={key}
                                                {...row}
                                                badge={t(isSaved ? "admin.mcp_tools.deployment_restricted_saved" : "admin.mcp_tools.deployment_restricted")}
                                                onRemove={isSaved ? () => setAllowed([tool.name], false) : undefined}
                                            />
                                        );
                                    })}
                                    {undiscoveredNames.map(name => (
                                        <McpToolRow
                                            key={`${source.id}/${name}`}
                                            name={name}
                                            checked
                                            disabled={readOnly}
                                            badge={undiscoveredBadge(name)}
                                            onRemove={() => setAllowed([name], false)}
                                        />
                                    ))}
                                </ul>
                            </section>
                        )}

                        {source.policy_updated_at && (
                            <div className={styles.lastChanged}>
                                <Caption1>
                                    {t("admin.mcp_tools.last_changed", {
                                        date: new Intl.DateTimeFormat(toIntlLocale(i18n.resolvedLanguage || i18n.language), { dateStyle: "medium" }).format(
                                            new Date(source.policy_updated_at)
                                        )
                                    })}
                                </Caption1>
                            </div>
                        )}

                        <div className={styles.saveBar}>
                            <div ref={saveStatusRef} role="status" tabIndex={-1} className={styles.saveStatus}>
                                <Body1>{saveStatus}</Body1>
                            </div>
                            <div className={styles.saveActions}>
                                <Button appearance="secondary" onClick={discardDraft} disabled={!dirty || isSaving || reconciliation !== null}>
                                    {t("admin.mcp_tools.discard")}
                                </Button>
                                <Button
                                    {...restoreFocusTarget}
                                    ref={saveButtonRef}
                                    appearance="primary"
                                    onClick={() => setIsConfirming(true)}
                                    disabled={!canSave}
                                >
                                    {isSaving ? t("common.loading") : t("components.assistant_editor.save")}
                                </Button>
                            </div>
                        </div>

                        <McpToolsSaveDialog
                            open={isConfirming}
                            added={added}
                            removed={removed}
                            sourceId={source.id}
                            isFirstSave={!source.admin_policy_configured}
                            onClose={() => setIsConfirming(false)}
                            onConfirm={() => void save()}
                        />
                    </>
                )}
            </div>
        </div>
    );
};

export default McpTools;
