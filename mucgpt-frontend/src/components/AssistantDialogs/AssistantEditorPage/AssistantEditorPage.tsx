import type { CSSProperties, FormEvent, ReactNode } from "react";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
    Accordion,
    AccordionHeader,
    AccordionItem,
    AccordionPanel,
    Button,
    Field,
    Input,
    MessageBar,
    MessageBarBody,
    Text,
    Textarea,
    TextareaOnChangeData
} from "@fluentui/react-components";
import {
    Bot24Regular,
    Chat24Regular,
    ClipboardCheckmark24Regular,
    DocumentText24Regular,
    Info24Regular,
    PanelRightContract24Regular,
    PanelRightExpand20Regular,
    Save24Regular,
    Sparkle24Regular,
    Shield24Regular,
    Wrench24Regular
} from "@fluentui/react-icons";

import styles from "./AssistantEditorPage.module.css";
import { AssistantCreateFlow } from "./AssistantCreateFlow";
import { Assistant, AssistantState, ComplianceCheckResponse, ToolBase, ToolInfo } from "../../../api";
import { createCommunityAssistantApi } from "../../../api/assistant-client";
import { checkAssistantComplianceApi, generateAssistantDraftApi } from "../../../api/core-client";
import { ApiError } from "../../../api/fetch-utils";
import { useGlobalToastContext } from "../../GlobalToastHandler/GlobalToastContext";
import { StarterPromptModel } from "../../StarterPrompt";
import { LLMContext } from "../../LLMSelector/LLMContextProvider";
import { ConfigContext } from "../../../context/ConfigContext";
import { FollowUpActionModel } from "../../FollowUpAction";
import { useToolsContext } from "../../ToolsProvider";
import { useAssistantState } from "../shared/hooks/useAssistantState";
import { useCreateAssistantState } from "../shared/hooks/useCreateAssistantState";
import { ToolsSection, ConversationOptionsSection, AdvancedSettingsSection, VisibilitySection, ReviewSection, ExpandableTextarea } from "../shared";
import { ConfirmationDialog } from "../../ConfirmationDialog/ConfirmationDialog";
import { AssistantStrategy } from "../../../pages/assistant/AssistantStrategy";
import { CREATIVITY_LOW } from "../../../constants";
import { isValidInfoLink, normalizeInfoLink } from "../../../utils/infoLink";
import { EdelweissSpinner } from "../../EdelweissSpinner";
import { AssistantPreviewChat } from "../AssistantPreviewChat/AssistantPreviewChat";
import { useResizablePreview } from "./useResizablePreview";

type DiscardTarget = "back" | "discovery";

// A compliance review only applies to the exact prompt it was run against, so every gate compares the same way.
const hasSystemPromptChanged = (systemPrompt: string, savedSystemPrompt: string | undefined) => systemPrompt !== (savedSystemPrompt ?? "");

interface AssistantEditorPageCreateProps {
    mode: "create";
}

interface AssistantEditorPageEditProps {
    mode: "edit";
    assistant: Assistant;
    isOwner: boolean;
    strategy: AssistantStrategy;
    onSave: (assistant: Assistant) => Promise<{ persistedComplianceCheckResult?: ComplianceCheckResponse | null; state?: AssistantState } | void>;
}

type AssistantEditorPageProps = AssistantEditorPageCreateProps | AssistantEditorPageEditProps;

function SectionCard({
    title,
    children,
    className,
    hideTitle,
    icon,
    id
}: {
    title: string;
    children: ReactNode;
    className?: string;
    hideTitle?: boolean;
    icon?: ReactNode;
    id?: string;
}) {
    const contentId = id ? `${id}-content` : `section-${title.replace(/\s+/g, "-").toLowerCase()}-content`;
    const sectionClassName = [styles.sectionCard, className].filter(Boolean).join(" ");

    if (hideTitle) {
        return (
            <section className={sectionClassName} id={id}>
                <div className={styles.sectionContent}>{children}</div>
            </section>
        );
    }

    return (
        <section className={sectionClassName} id={id}>
            <Accordion collapsible defaultOpenItems={[contentId]} className={styles.sectionAccordion}>
                <AccordionItem value={contentId} className={styles.sectionAccordionItem}>
                    <AccordionHeader expandIconPosition="end" className={styles.sectionHeader}>
                        <span className={styles.sectionTitleGroup}>
                            {icon && <span className={styles.sectionIcon}>{icon}</span>}
                            <span className={styles.sectionTitle}>{title}</span>
                        </span>
                    </AccordionHeader>
                    <AccordionPanel className={styles.sectionPanel}>
                        <div className={styles.sectionContent}>{children}</div>
                    </AccordionPanel>
                </AccordionItem>
            </Accordion>
        </section>
    );
}

interface SettingsFormProps {
    title: string;
    description: string;
    infoLink: string;
    systemPrompt: string;
    onTitleChange: (value: string) => void;
    onDescriptionChange: (value: string) => void;
    onInfoLinkChange: (value: string) => void;
    onSystemPromptChange: (value: string) => void;
    creativity: string;
    defaultModel: string | undefined;
    onCreativityChange: (value: string) => void;
    onDefaultModelChange: (value: string | undefined) => void;
    selectedTools: ToolInfo[];
    onToolsChange: (tools: ToolBase[]) => void;
    followUpActions: FollowUpActionModel[];
    onFollowUpActionsChange: (value: FollowUpActionModel[]) => void;
    starterPrompts: StarterPromptModel[];
    onStarterPromptsChange: (value: StarterPromptModel[]) => void;
    isOwner: boolean;
    publishDepartments: string[];
    isVisible: boolean;
    setPublishDepartments: (departments: string[]) => void;
    setInvisibleChecked: (invisible: boolean) => void;
    onHasChanged?: (changed: boolean) => void;
    // Fired only when the system prompt changes, so the compliance review can be invalidated selectively.
    onSystemPromptChanged?: () => void;
    confirmed: boolean;
    confirmationResetKey: number;
    checkResult: ComplianceCheckResponse | null;
    checkLoading: boolean;
    checkOutdated: boolean;
    complianceCheckEnabled: boolean;
    onConfirmedChange: (confirmed: boolean) => void;
    onStartCheck: () => void;
}

function SettingsForm(props: SettingsFormProps) {
    const { t } = useTranslation();
    const { tools: availableTools } = useToolsContext();
    const infoLinkInvalid = !isValidInfoLink(props.infoLink);

    const onChange = (setter: (value: string) => void) => (_event: FormEvent<HTMLInputElement | HTMLTextAreaElement>, data?: TextareaOnChangeData) => {
        setter(data?.value || "");
        props.onHasChanged?.(true);
    };

    return (
        <div className={styles.builderLayout}>
            <main className={styles.builderMain} aria-label={t("components.assistant_editor.builder_main_label")}>
                <SectionCard title={t("components.assistant_editor.section_basic")} icon={<Info24Regular />} className={styles.sectionBasic}>
                    <Field size="large" className={styles.formField} label={{ children: t("components.assistant_editor.title") }} required>
                        <Textarea
                            placeholder={t("components.assistant_editor.title_placeholder")}
                            value={props.title}
                            rows={1}
                            resize="vertical"
                            onChange={onChange(props.onTitleChange)}
                            maxLength={100}
                            disabled={!props.isOwner}
                        />
                    </Field>
                    <Field size="large" className={styles.formField} label={{ children: t("components.assistant_editor.description") }}>
                        <ExpandableTextarea
                            value={props.description}
                            placeholder={t("components.assistant_editor.description_placeholder")}
                            rows={3}
                            onChange={v => {
                                props.onDescriptionChange(v);
                                props.onHasChanged?.(true);
                            }}
                            disabled={!props.isOwner}
                            dialogTitle={t("components.assistant_editor.description")}
                        />
                    </Field>
                    <Field
                        size="large"
                        className={styles.formField}
                        label={{ children: t("components.assistant_editor.info_link") }}
                        hint={t("components.assistant_editor.info_link_description")}
                        validationMessage={infoLinkInvalid ? t("components.assistant_editor.info_link_invalid") : undefined}
                        validationState={infoLinkInvalid ? "error" : undefined}
                    >
                        <Input
                            type="url"
                            placeholder={t("components.assistant_editor.info_link_placeholder")}
                            value={props.infoLink}
                            onChange={onChange(props.onInfoLinkChange)}
                            disabled={!props.isOwner}
                        />
                    </Field>
                </SectionCard>

                <SectionCard
                    title={t("components.assistant_editor.section_instructions")}
                    icon={<DocumentText24Regular />}
                    className={styles.sectionInstructions}
                >
                    <Field
                        size="large"
                        className={styles.formField}
                        label={{ className: styles.formLabel, children: t("components.assistant_editor.system_prompt") }}
                        required
                    >
                        <Text as="p" size={200} className={styles.fieldDescription}>
                            {t("components.assistant_editor.system_prompt_description")}
                        </Text>
                        <ExpandableTextarea
                            value={props.systemPrompt}
                            placeholder={t("components.assistant_editor.prompt_placeholder")}
                            rows={7}
                            onChange={v => {
                                props.onSystemPromptChange(v);
                                props.onHasChanged?.(true);
                                props.onSystemPromptChanged?.();
                            }}
                            // Locked while the compliance check runs so its result cannot end up attached to a
                            // prompt that changed in the meantime.
                            disabled={!props.isOwner || props.checkLoading}
                            dialogTitle={t("components.assistant_editor.system_prompt")}
                        />
                        {props.checkLoading && (
                            <Text as="p" size={200} className={styles.fieldDescription} role="status" aria-live="polite">
                                {t("components.assistant_editor.system_prompt_locked_during_check")}
                            </Text>
                        )}
                    </Field>
                </SectionCard>

                <SectionCard title={t("components.assistant_editor.section_behaviour")} icon={<Sparkle24Regular />} className={styles.sectionBehaviour}>
                    <AdvancedSettingsSection
                        creativity={props.creativity}
                        defaultModel={props.defaultModel}
                        onCreativityChange={props.onCreativityChange}
                        onDefaultModelChange={props.onDefaultModelChange}
                        onHasChanged={props.onHasChanged}
                        isOwner={props.isOwner}
                    />
                </SectionCard>

                <SectionCard
                    title={t("components.assistant_editor.section_conversation_options")}
                    icon={<Chat24Regular />}
                    className={styles.sectionConversationOptions}
                >
                    <ConversationOptionsSection
                        followUpActions={props.followUpActions}
                        starterPrompts={props.starterPrompts}
                        isOwner={props.isOwner}
                        onFollowUpActionsChange={props.onFollowUpActionsChange}
                        onStarterPromptsChange={props.onStarterPromptsChange}
                        onHasChanged={props.onHasChanged}
                    />
                </SectionCard>

                <SectionCard title={t("components.assistant_editor.section_tools")} icon={<Wrench24Regular />} className={styles.sectionTools}>
                    <ToolsSection
                        selectedTools={props.selectedTools}
                        availableTools={availableTools}
                        onToolsChange={props.onToolsChange}
                        onHasChanged={props.onHasChanged}
                    />
                </SectionCard>

                <SectionCard
                    title={t("components.assistant_editor.section_access")}
                    icon={<Shield24Regular />}
                    className={styles.sectionAccess}
                    id="visibility-settings"
                >
                    <VisibilitySection
                        isOwner={props.isOwner}
                        publishDepartments={props.publishDepartments}
                        invisibleChecked={!props.isVisible}
                        setPublishDepartments={props.setPublishDepartments}
                        onHasChanged={props.onHasChanged ?? (() => {})}
                        setInvisibleChecked={invisible => props.setInvisibleChecked(invisible)}
                    />
                </SectionCard>

                {props.complianceCheckEnabled && (
                    <SectionCard
                        title={t("components.assistant_editor.section_review")}
                        icon={<ClipboardCheckmark24Regular />}
                        className={styles.sectionReview}
                        id="compliance-review"
                    >
                        <ReviewSection
                            confirmed={props.confirmed}
                            confirmationResetKey={props.confirmationResetKey}
                            checkResult={props.checkResult}
                            checkLoading={props.checkLoading}
                            checkOutdated={props.checkOutdated}
                            isOwner={props.isOwner}
                            onConfirmedChange={props.onConfirmedChange}
                            onStartCheck={props.onStartCheck}
                        />
                    </SectionCard>
                )}
            </main>
        </div>
    );
}

export const AssistantEditorPage = (props: AssistantEditorPageProps) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { LLM } = useContext(LLMContext);
    const appConfig = useContext(ConfigContext);
    const { showError, showSuccess } = useGlobalToastContext();
    const { tools: availableTools } = useToolsContext();

    const isCreate = props.mode === "create";
    const isOwner = isCreate ? true : (props as AssistantEditorPageEditProps).isOwner;

    const createState = useCreateAssistantState({ enabled: isCreate });
    const createView = createState.view;
    const setCreateView = createState.setView;

    const editAssistant = isCreate ? null : (props as AssistantEditorPageEditProps).assistant;
    const emptyAssistant: Assistant = useMemo(
        () => ({
            id: undefined,
            title: "",
            description: "",
            system_message: "",
            quick_prompts: [],
            starterPrompts: [],
            creativity: CREATIVITY_LOW,
            default_model: LLM.id,
            tools: [],
            publish: false,
            owner_ids: [],
            hierarchical_access: [],
            tags: [],
            is_visible: false,
            version: "0"
        }),
        [LLM.id]
    );
    const editState = useAssistantState(editAssistant ?? emptyAssistant);

    const state = isCreate ? createState : editState;
    const isComplianceCheckEnabled = appConfig.ai_act_compliance_check_enabled;

    const [loading, setLoading] = useState(false);
    const [discardOpen, setDiscardOpen] = useState(false);
    const discardTriggerRef = useRef<HTMLButtonElement>(null);
    const [discardTarget, setDiscardTarget] = useState<DiscardTarget>("back");
    // A restored edit draft can already carry an unsaved system prompt change. It never passed through the
    // change handler, so the review has to start out invalidated just like after a live edit. Only the value
    // at mount matters here.
    const [draftHasUnreviewedPrompt] = useState(() => !isCreate && hasSystemPromptChanged(editState.systemPrompt, editAssistant?.system_message));
    // Compliance confirmation is displayed independently from the optional screening result.
    const [reviewConfirmed, setReviewConfirmed] = useState<boolean>(draftHasUnreviewedPrompt ? false : (editAssistant?.compliance_confirmation ?? false));
    // On failure this holds a synthetic result with overall_status "error".
    const [reviewCheckResult, setReviewCheckResult] = useState<ComplianceCheckResponse | null>(editAssistant?.compliance_check_result ?? null);
    const [reviewCheckLoading, setReviewCheckLoading] = useState(false);
    const [reviewCheckOutdated, setReviewCheckOutdated] = useState(draftHasUnreviewedPrompt);
    // Bumped whenever the confirmation is reset so the checkbox remounts and reliably reflects the cleared state.
    const [reviewResetKey, setReviewResetKey] = useState(0);

    useEffect(() => {
        if (!isCreate && !editState.hasChanged) {
            setReviewCheckResult(editAssistant?.compliance_check_result ?? null);
            setReviewCheckOutdated(false);
            setReviewConfirmed(editAssistant?.compliance_confirmation ?? false);
        }
    }, [
        isCreate,
        editAssistant?.id,
        editAssistant?.version,
        editAssistant?.compliance_check_result,
        editAssistant?.compliance_confirmation,
        editState.hasChanged
    ]);

    const selectedTools = useMemo(() => {
        if (!availableTools) return [] as ToolInfo[];
        const toolMap = new Map(availableTools.tools.map(tool => [tool.id, tool]));
        return (state.tools ?? []).map(tool => toolMap.get(tool.id)).filter(Boolean) as ToolInfo[];
    }, [availableTools, state.tools]);

    const handleCancel = useCallback(() => {
        const hasChanges = isCreate ? createState.hasChanges : editState.hasChanged;
        if (hasChanges) {
            setDiscardTarget("back");
            setDiscardOpen(true);
        } else {
            if (isCreate) createState.resetAll();
            navigate(-1);
        }
    }, [isCreate, createState.hasChanges, createState.resetAll, editState.hasChanged, navigate]);

    const handleDiscardConfirm = useCallback(() => {
        setDiscardOpen(false);
        if (isCreate) {
            createState.resetAll();
        } else {
            editState.resetToOriginal();
        }
        if (discardTarget === "discovery") {
            return navigate("/discovery");
        }
        return navigate(-1);
    }, [discardTarget, isCreate, createState.resetAll, editState.resetToOriginal, navigate]);

    const handleSave = useCallback(async () => {
        if (loading) return;

        const s = state as typeof createState & typeof editState;
        const assistantTitle = s.title.trim();
        // Keep the prompt byte-for-byte intact for both the compliance result and the saved assistant.
        // Trimming is only suitable for the separate required-field check below.
        const systemPrompt = s.systemPrompt;
        const systemPromptChanged = !isCreate && hasSystemPromptChanged(systemPrompt, editAssistant?.system_message);
        const requiresComplianceReview = isComplianceCheckEnabled && (isCreate || systemPromptChanged);

        const complianceCheckFailed = reviewCheckResult?.overall_status === "error";
        if (
            assistantTitle === "" ||
            systemPrompt.trim() === "" ||
            (requiresComplianceReview && (!reviewCheckResult || reviewCheckOutdated || complianceCheckFailed || !reviewConfirmed))
        ) {
            showError(t("components.assistant_editor.assistant_save_failed"), t("components.assistant_editor.save_config_failed"));
            return;
        }

        // Mirror the backend validation: only absolute http(s) URLs are stored.
        if (!isValidInfoLink(s.infoLink)) {
            showError(t("components.assistant_editor.assistant_save_failed"), t("components.assistant_editor.info_link_invalid"));
            return;
        }

        setLoading(true);

        const complianceResultToSave = isComplianceCheckEnabled ? (reviewCheckOutdated ? undefined : (reviewCheckResult ?? undefined)) : undefined;
        const complianceConfirmationToSave = isComplianceCheckEnabled ? reviewConfirmed : false;

        const validFollowUpActions = (s.followUpActions ?? []).filter(
            (followUpAction: FollowUpActionModel) => followUpAction.label?.trim() && followUpAction.prompt?.trim()
        );
        const validStarterPrompts = (s.starterPrompts ?? []).filter(
            (starterPrompt: StarterPromptModel) => starterPrompt.text?.trim() && starterPrompt.value?.trim()
        );
        const assistantDescription = s.description || "";

        try {
            if (isCreate) {
                const response = await createCommunityAssistantApi({
                    name: assistantTitle,
                    description: assistantDescription,
                    info_link: normalizeInfoLink(createState.infoLink),
                    system_prompt: systemPrompt,
                    creativity: createState.creativity,
                    default_model: createState.defaultModel,
                    tools: createState.tools ?? [],
                    owner_ids: [],
                    examples: validStarterPrompts.map(starterPrompt => ({ text: starterPrompt.text, value: starterPrompt.value })),
                    quick_prompts: validFollowUpActions.map(followUpAction => ({
                        label: followUpAction.label,
                        prompt: followUpAction.prompt
                    })),
                    tags: [],
                    hierarchical_access: createState.hierarchicalAccess ?? [],
                    is_visible: createState.isVisible,
                    compliance_check_result: complianceResultToSave,
                    compliance_confirmation: complianceConfirmationToSave
                });

                const persistedComplianceResult = response?.latest_version?.compliance_check_result;
                if (complianceResultToSave && !persistedComplianceResult) {
                    throw new Error(t("components.assistant_editor.compliance_not_persisted_message"));
                }

                if (response?.id) {
                    showSuccess(
                        t("components.assistant_editor.assistant_saved_success"),
                        t("components.assistant_editor.assistant_saved_message", { title: assistantTitle })
                    );
                    createState.resetAll();
                    navigate(`/owned/communityassistant/${response.id}`);
                } else {
                    showError(t("components.assistant_editor.assistant_creation_failed"), t("components.assistant_editor.save_config_failed"));
                }
            } else {
                const editProps = props as AssistantEditorPageEditProps;
                const updatedAssistant = editState.createAssistantForSaving();
                updatedAssistant.compliance_check_result = complianceResultToSave;
                updatedAssistant.compliance_confirmation = complianceConfirmationToSave;
                const saveResult = await editProps.onSave(updatedAssistant);
                if (complianceResultToSave && !saveResult?.persistedComplianceCheckResult) {
                    throw new Error(t("components.assistant_editor.compliance_not_persisted_message"));
                }
                showSuccess(
                    t("components.assistant_editor.saved_successfully"),
                    t("components.assistant_editor.assistant_saved_description", { assistantName: updatedAssistant.title || "" })
                );
                editState.clearDraft();
                if (saveResult?.state === "pending_legal_review" && editProps.assistant.id) {
                    navigate(`/discovery?openAssistant=${encodeURIComponent(editProps.assistant.id)}`);
                } else {
                    navigate(-1);
                }
            }
        } catch (error) {
            let errorMessage = error instanceof Error ? error.message : t("components.assistant_editor.save_config_failed");
            if (error instanceof ApiError && error.status === 422 && error.message.toLowerCase().includes("compliance")) {
                errorMessage = t("components.assistant_editor.compliance_verification_failed_actionable");
            }
            showError(t("components.assistant_editor.assistant_save_failed"), errorMessage);
        } finally {
            setLoading(false);
        }
    }, [
        loading,
        state,
        isCreate,
        createState,
        editState,
        editAssistant,
        reviewCheckResult,
        reviewCheckOutdated,
        reviewConfirmed,
        t,
        showError,
        showSuccess,
        navigate,
        props,
        isComplianceCheckEnabled
    ]);

    const handleGenerate = useCallback(async () => {
        if (!createState.input.trim() || loading) return;
        setLoading(true);

        try {
            // We treat the AI input as a first draft of the system prompt and
            // use the assistant-draft endpoint to suggest title/description.
            const draft = await generateAssistantDraftApi({ prompt_seed: createState.input });

            if (!draft.title?.trim()) {
                throw new Error(t("components.assistant_editor.assistant_generation_failed"));
            }

            createState.setGeneratedAssistant(draft.title, draft.description ?? "", draft.system_prompt || createState.input);
            setCreateView("settings");
            showSuccess(t("components.assistant_editor.assistant_generated_success"), t("components.assistant_editor.assistant_generated_message"));
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : t("components.assistant_editor.assistant_generation_failed");
            showError(t("components.assistant_editor.assistant_creation_failed"), errorMessage);
        } finally {
            setLoading(false);
        }
    }, [createState, loading, showError, showSuccess, t]);

    // Any change to the assistant marks the edit "hasChanged" flag (used for discard detection).
    const handleHasChanged = useCallback(
        (changed: boolean) => {
            if (!changed) return;
            if (!isCreate) {
                editState.setHasChanged?.(true);
            }
        },
        [isCreate, editState]
    );

    // Only changes to the system prompt invalidate the optional compliance review.
    const handleSystemPromptChanged = useCallback(() => {
        setReviewCheckOutdated(true);
        setReviewConfirmed(prev => {
            if (prev) setReviewResetKey(key => key + 1);
            return false;
        });
    }, []);

    // Runs the EU AI Act high-risk compliance check on the current system prompt.
    const handleStartComplianceCheck = useCallback(async () => {
        if (reviewCheckLoading) return;

        const s = state as typeof createState & typeof editState;
        setReviewCheckLoading(true);
        // A re-check invalidates the previous confirmation. The previous result stays on screen until the new one
        // arrives, so the user keeps the findings in view while the check runs.
        setReviewConfirmed(prev => {
            if (prev) setReviewResetKey(key => key + 1);
            return false;
        });

        try {
            const result = await checkAssistantComplianceApi({
                system_prompt: s.systemPrompt
            });
            setReviewCheckResult(result);
            setReviewCheckOutdated(false);
        } catch {
            // A failed check blocks saving until a successful re-check exists.
            setReviewCheckResult({ overall_status: "error", results: [] });
            setReviewCheckOutdated(false);
        } finally {
            setReviewCheckLoading(false);
        }
    }, [reviewCheckLoading, state]);

    const splitContainerRef = useRef<HTMLDivElement | null>(null);
    const { previewPercent, isCollapsed, collapsePreview, expandPreview, onDividerMouseDown, onDividerKeyDown } = useResizablePreview(splitContainerRef);

    const pageTitle = isCreate ? t("components.assistant_editor.create_title") : t("components.assistant_editor.edit_title");
    const pageHelper = isCreate ? t("components.assistant_editor.page_helper_create") : t("components.assistant_editor.page_helper_edit");
    const settingsState = isCreate ? createState : editState;
    const previewToolIds = useMemo(() => (settingsState.tools ?? []).map(tool => tool.id), [settingsState.tools]);
    const systemPromptChanged = !isCreate && hasSystemPromptChanged(settingsState.systemPrompt, editAssistant?.system_message);
    const requiresComplianceReview = isComplianceCheckEnabled && (isCreate || systemPromptChanged);
    const isSettingsValid =
        settingsState.title.trim() !== "" &&
        settingsState.systemPrompt.trim() !== "" &&
        (!requiresComplianceReview || (reviewCheckResult !== null && reviewCheckResult.overall_status !== "error" && !reviewCheckOutdated && reviewConfirmed));
    const showSettingsForm = !isCreate || createView === "settings";
    const showCreateModeSelector = isCreate && createView === "mode_select";
    const actionStatusLabel = !isOwner
        ? t("components.assistant_editor.action_status_read_only")
        : isSettingsValid
          ? t(isCreate ? "components.assistant_editor.action_status_ready_create" : "components.assistant_editor.action_status_ready_save")
          : t("components.assistant_editor.action_status_required_open");
    const actionStatusTone = !isOwner ? "subtle" : isSettingsValid ? "success" : "warning";

    useEffect(() => {
        // Support both hash router (/#/route#fragment) and regular routing (#fragment)
        const parts = window.location.hash.split("#");
        const hash = parts[2] || parts[1];
        if (hash !== "visibility-settings" && hash !== "compliance-review") {
            return;
        }

        requestAnimationFrame(() => {
            document.getElementById(hash)?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
    }, []);

    const formPane = (
        <>
            <div className={[styles.header, showCreateModeSelector ? styles.headerNoDivider : ""].filter(Boolean).join(" ")}>
                <div className={styles.headerContent}>
                    {!showCreateModeSelector && (
                        <div className={styles.headerLeft}>
                            <div className={styles.headerText}>
                                <div className={styles.headerTitleRow}>
                                    <Bot24Regular className={styles.headerIcon} aria-hidden="true" />
                                    <h1 className={styles.headerTitle}>{pageTitle}</h1>
                                </div>
                                <p className={styles.headerDescription}>{pageHelper}</p>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {!isCreate && isComplianceCheckEnabled && editAssistant?.state === "inactive" && (
                <MessageBar intent="error" role="status">
                    <MessageBarBody>{t("components.assistant_editor.inactive_notice")}</MessageBarBody>
                </MessageBar>
            )}

            <div className={[styles.body, showSettingsForm ? styles.bodyWithActions : ""].filter(Boolean).join(" ")}>
                {isCreate && createView !== "settings" && (
                    <AssistantCreateFlow
                        view={createView}
                        input={createState.input}
                        loading={loading}
                        onSelectManual={() => setCreateView("settings")}
                        onSelectGenerate={() => setCreateView("ai_input")}
                        onInputChange={createState.updateInput}
                        onGenerate={handleGenerate}
                        onBack={() => setCreateView("mode_select")}
                        onExampleClick={example => createState.updateInput(example)}
                    />
                )}

                {showSettingsForm && (
                    <SettingsForm
                        title={settingsState.title}
                        description={settingsState.description}
                        infoLink={settingsState.infoLink ?? ""}
                        systemPrompt={settingsState.systemPrompt}
                        onTitleChange={settingsState.updateTitle}
                        onDescriptionChange={settingsState.updateDescription}
                        onInfoLinkChange={settingsState.updateInfoLink}
                        onSystemPromptChange={settingsState.updateSystemPrompt}
                        creativity={settingsState.creativity}
                        defaultModel={settingsState.defaultModel}
                        onCreativityChange={settingsState.updateCreativity}
                        onDefaultModelChange={settingsState.updateDefaultModel}
                        selectedTools={selectedTools}
                        onToolsChange={settingsState.updateTools}
                        followUpActions={settingsState.followUpActions ?? []}
                        onFollowUpActionsChange={settingsState.setFollowUpActions}
                        starterPrompts={settingsState.starterPrompts ?? []}
                        onStarterPromptsChange={settingsState.setStarterPrompts}
                        isOwner={isOwner}
                        publishDepartments={settingsState.hierarchicalAccess ?? []}
                        isVisible={settingsState.isVisible ?? false}
                        setPublishDepartments={settingsState.updateHierarchicalAccess}
                        setInvisibleChecked={invisible => settingsState.updateIsVisible(!invisible)}
                        onHasChanged={handleHasChanged}
                        onSystemPromptChanged={handleSystemPromptChanged}
                        confirmed={reviewConfirmed}
                        confirmationResetKey={reviewResetKey}
                        checkResult={reviewCheckResult}
                        checkLoading={reviewCheckLoading}
                        checkOutdated={reviewCheckOutdated}
                        complianceCheckEnabled={isComplianceCheckEnabled}
                        onConfirmedChange={setReviewConfirmed}
                        onStartCheck={handleStartComplianceCheck}
                    />
                )}
            </div>

            {showSettingsForm && (
                <div className={styles.stickyActionBar}>
                    <div className={styles.actionBarContent}>
                        {!isCreate && isComplianceCheckEnabled && editAssistant?.state === "pending_legal_review" ? (
                            <MessageBar className={styles.pendingReviewAction} intent="warning" role="status">
                                <MessageBarBody>{t("components.assistant_editor.pending_review_notice")}</MessageBarBody>
                            </MessageBar>
                        ) : (
                            <div className={styles.actionStatus} data-tone={actionStatusTone} role="status" aria-live="polite">
                                {actionStatusLabel}
                            </div>
                        )}
                        <div className={styles.actionButtonGroup}>
                            <Button ref={discardTriggerRef} appearance="subtle" onClick={handleCancel} disabled={loading}>
                                {t("common.cancel")}
                            </Button>
                            <Button
                                appearance="primary"
                                onClick={handleSave}
                                disabled={loading || !isOwner || !isSettingsValid}
                                icon={loading ? <EdelweissSpinner size="tiny" variant="white" /> : <Save24Regular />}
                                className={styles.primaryActionButton}
                            >
                                {isCreate ? t("common.create") : t("components.assistant_editor.save")}
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );

    return (
        <div className={styles.page}>
            {showSettingsForm ? (
                <div
                    className={[styles.splitLayout, isCollapsed ? styles.splitLayoutCollapsed : ""].filter(Boolean).join(" ")}
                    ref={splitContainerRef}
                    style={{ "--previewPercent": `${previewPercent}%` } as CSSProperties}
                >
                    <div className={styles.formPane}>{formPane}</div>
                    {isCollapsed ? (
                        <Button appearance="primary" className={styles.previewExpandButton} icon={<PanelRightExpand20Regular />} onClick={expandPreview}>
                            {t("components.assistant_preview.show")}
                        </Button>
                    ) : (
                        <>
                            <div
                                className={styles.previewDivider}
                                role="separator"
                                aria-orientation="vertical"
                                aria-label={t("components.assistant_preview.resize")}
                                tabIndex={0}
                                onMouseDown={onDividerMouseDown}
                                onKeyDown={onDividerKeyDown}
                            >
                                <span className={styles.previewDividerHandle} aria-hidden="true" />
                            </div>
                            <div className={styles.previewPane}>
                                <AssistantPreviewChat
                                    systemPrompt={settingsState.systemPrompt}
                                    creativity={settingsState.creativity}
                                    selectedToolIds={previewToolIds}
                                    starterPrompts={settingsState.starterPrompts ?? []}
                                    followUpActions={settingsState.followUpActions ?? []}
                                    defaultModel={settingsState.defaultModel}
                                    onCollapse={collapsePreview}
                                    collapseIcon={<PanelRightContract24Regular />}
                                />
                            </div>
                        </>
                    )}
                </div>
            ) : (
                formPane
            )}

            <ConfirmationDialog
                open={discardOpen}
                onOpenChange={setDiscardOpen}
                onConfirm={handleDiscardConfirm}
                returnFocusRef={discardTriggerRef}
                title={t("components.assistant_editor.discard_title")}
                message={t("components.assistant_editor.discard_message")}
                cancelLabel={t("components.assistant_editor.discard_cancel_label")}
                confirmLabel={t("components.assistant_editor.discard_confirm_label")}
                tone="danger"
            />
        </div>
    );
};
