import { ApplicationConfig } from "./api";
import { IndexedDBStorage } from "./service/indexedDBStorage";

//APP Config
export const DEFAULT_APP_CONFIG: ApplicationConfig = {
    models: [
        {
            id: "example-model",
            max_input_tokens: 128000,
            description: "",
            knowledge_cut_off: "",
            input_cost_per_token: 1,
            output_cost_per_token: 1,
            supports_reasoning: null
        },
        {
            id: "UnknownGPT",
            max_input_tokens: 128000,
            description: "",
            knowledge_cut_off: "",
            input_cost_per_token: 1,
            output_cost_per_token: 1,
            supports_reasoning: null
        },
        {
            id: "AnnonymGPT",
            max_input_tokens: 128000,
            description: "",
            knowledge_cut_off: "",
            input_cost_per_token: 1,
            output_cost_per_token: 1,
            supports_reasoning: null
        }
    ],
    env_name: "MUC tschibidi-C",
    alternative_logo: true,
    app_version: "2.0",
    core_version: "DEV 1.0.0",
    frontend_version: "DEV 1.0.0",
    assistant_version: "DEV 1.0.0",
    release_notes: [],
    document_processing_enabled: false,
    transcription_enabled: false,
    transcription_model: null,
    ai_act_compliance_check_enabled: true,
    classifications: {
        confidentiality: { levels: [] },
        personal_data: { levels: [] }
    },
    trusted_document_remediation_personal_data_levels: [],
    canvas_content_max_chars: 256 * 1024,
    canvas_editor_max_chars: 512 * 1024,
    canvas_export_image_max_bytes: 5 * 1024 * 1024,
    canvas_allowed_html_tags: ["u"],
    allowed_link_domains: [],
    faq_url: "https://ki.muenchen.de",
    incident_report_url: "https://ki.muenchen.de",
    feature_request_url: "https://ki.muenchen.de",
    admin_role: "mucgpt-admin"
};

export const CREATIVITY_LOW = "low";
export const CREATIVITY_MEDIUM = "medium";
export const CREATIVITY_HIGH = "high";

//IDB storage configs
export const ASSISTANT_STORE: IndexedDBStorage = {
    db_name: "MUCGPT-ASSISTANTS",
    objectStore_name: "bots",
    db_version: 1
};

export const CHAT_STORE: IndexedDBStorage = {
    db_name: "MUCGPT-CHAT",
    objectStore_name: "chat",
    db_version: 3
};

export const COMMUNITY_ASSISTANT_STORE: IndexedDBStorage = {
    db_name: "MUCGPT-COMMUNITY-ASSISTANTS",
    objectStore_name: "assistants",
    db_version: 1
};

/** Up to this viewport width, the app uses its mobile layout: an overlay sidebar behind a floating menu button. */
export const MOBILE_LAYOUT_BREAKPOINT = 640;
export const MOBILE_LAYOUT_MEDIA_QUERY = `(max-width: ${MOBILE_LAYOUT_BREAKPOINT}px)`;
