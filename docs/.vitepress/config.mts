import { defineConfig } from "vitepress";
import lightbox from "vitepress-plugin-lightbox";
import llmstxt from "vitepress-plugin-llms";
import { withMermaid } from "vitepress-plugin-mermaid";

// The docs are the entire GitHub Pages site at https://mucgpt.oss.muenchen.de/.
const base = "/";

const enProductSidebar = [
    {
        text: "Evaluate MUCGPT",
        items: [
            { text: "Overview", link: "/product/" },
            { text: "Features", link: "/product/features" },
            { text: "Integrations", link: "/product/integrations" },
            { text: "Privacy by design", link: "/product/privacy-by-design" },
            { text: "AI governance & compliance", link: "/product/ai-governance" },
            { text: "Architecture", link: "/product/architecture" },
            { text: "Roadmap", link: "/product/roadmap" }
        ]
    }
];

const enOperationsSidebar = [
    {
        text: "Operations",
        items: [
            { text: "Overview", link: "/operations/" },
            { text: "Quick start", link: "/operations/getting-started" },
            { text: "Operating safely", link: "/operations/safe-operation" },
            { text: "Configuration basics", link: "/operations/configuration" },
            { text: "Branding & links", link: "/operations/branding-and-links" },
            { text: "Services & storage", link: "/operations/services" },
            { text: "Tracing & observability", link: "/operations/observability" },
            { text: "Deployment", link: "/operations/docker-stack" },
            { text: "Troubleshooting", link: "/operations/troubleshooting" }
        ]
    },
    {
        text: "Helper scripts",
        items: [
            { text: "Overview", link: "/operations/scripts/" },
            { text: "Langfuse trace analysis", link: "/operations/scripts/agent-ops/langfuse-trace" }
        ]
    },
    {
        text: "Identity & access",
        items: [
            { text: "SSO & roles", link: "/operations/sso" },
            { text: "LDAP organization tree", link: "/operations/ldap" }
        ]
    },
    {
        text: "Models & prompts",
        items: [
            { text: "Language models", link: "/operations/models" },
            { text: "Prompts", link: "/operations/prompts" },
            { text: "On-device models", link: "/operations/transcription" }
        ]
    },
    {
        text: "Connectors",
        items: [{ text: "MCP & tool budgets", link: "/operations/mcp" }]
    },
    {
        text: "Feature configuration",
        items: [
            { text: "Settings overview", link: "/operations/feature-overview" },
            { text: "Documents", link: "/operations/documents" },
            { text: "Canvas", link: "/operations/canvas-whitelist" },
            { text: "Links & images", link: "/operations/link-domain-allowlist" }
        ]
    },
    {
        text: "Governance",
        items: [
            { text: "Guardrails", link: "/operations/guardrails" },
            { text: "AI governance & compliance", link: "/operations/ai-governance" },
            { text: "Data protection levels", link: "/operations/data-protection-policies" }
        ]
    }
];

const enDevelopmentSidebar = [
    {
        text: "Develop MUCGPT",
        items: [
            { text: "Overview", link: "/development/" },
            { text: "Development guide", link: "/development/workflow" },
            { text: "E2E testing", link: "/development/e2e-testing" },
            { text: "Code map", link: "/development/code-map" },
            { text: "For AI agents", link: "/development/for-ai-agents" }
        ]
    },
    {
        text: "Architecture & contracts",
        items: [
            { text: "AG-UI streaming", link: "/development/ag-ui-streaming" },
            { text: "Deep-Agent runtime", link: "/development/deep-agent-runtime" },
            { text: "Tools & MCP", link: "/development/tools-mcp" },
            { text: "AG-UI chat contract", link: "/development/ag-ui-chat" },
            { text: "Conversation persistence", link: "/development/conversation-persistence" },
            { text: "Browser chat migration", link: "/development/chat-migration" },
            { text: "Virtual file system", link: "/development/virtual-file-system" },
            { text: "Document review pipeline", link: "/development/document-review" },
            { text: "Canvas", link: "/development/canvas" }
        ]
    },
    {
        text: "Extending",
        items: [{ text: "Extending MUCGPT", link: "/development/extending" }]
    }
];

const deProductSidebar = [
    {
        text: "MUCGPT bewerten",
        items: [
            { text: "Übersicht", link: "/de/product/" },
            { text: "Funktionen", link: "/de/product/features" },
            { text: "Integrationen", link: "/de/product/integrations" },
            { text: "Privacy by Design", link: "/de/product/privacy-by-design" },
            { text: "KI-Governance & Compliance", link: "/de/product/ai-governance" },
            { text: "Architektur", link: "/de/product/architecture" },
            { text: "Roadmap", link: "/de/product/roadmap" }
        ]
    }
];

const deOperationsSidebar = [
    {
        text: "Betrieb",
        items: [
            { text: "Übersicht", link: "/de/operations/" },
            { text: "Schnellstart", link: "/de/operations/getting-started" },
            { text: "Sicher betreiben", link: "/de/operations/safe-operation" },
            { text: "Konfigurationsgrundlagen", link: "/de/operations/configuration" },
            { text: "Branding & Links", link: "/de/operations/branding-and-links" },
            { text: "Dienste & Speicher", link: "/de/operations/services" },
            { text: "Tracing & Observability", link: "/de/operations/observability" },
            { text: "Bereitstellung", link: "/de/operations/docker-stack" },
            { text: "Fehlerbehebung", link: "/de/operations/troubleshooting" }
        ]
    },
    {
        text: "Hilfsskripte",
        items: [
            { text: "Übersicht", link: "/de/operations/scripts/" },
            { text: "Langfuse-Trace-Analyse", link: "/de/operations/scripts/agent-ops/langfuse-trace" }
        ]
    },
    {
        text: "Identität & Zugriff",
        items: [
            { text: "SSO & Rollen", link: "/de/operations/sso" },
            { text: "LDAP-Organisationsbaum", link: "/de/operations/ldap" }
        ]
    },
    {
        text: "Modelle & Prompts",
        items: [
            { text: "Sprachmodelle", link: "/de/operations/models" },
            { text: "Prompts", link: "/de/operations/prompts" },
            { text: "Modelle im Browser", link: "/de/operations/transcription" }
        ]
    },
    {
        text: "Konnektoren",
        items: [{ text: "MCP & Tool-Budgets", link: "/de/operations/mcp" }]
    },
    {
        text: "Funktionskonfiguration",
        items: [
            { text: "Einstellungsübersicht", link: "/de/operations/feature-overview" },
            { text: "Dokumente", link: "/de/operations/documents" },
            { text: "Canvas", link: "/de/operations/canvas-whitelist" },
            { text: "Links & Bilder", link: "/de/operations/link-domain-allowlist" }
        ]
    },
    {
        text: "Governance",
        items: [
            { text: "Guardrails", link: "/de/operations/guardrails" },
            { text: "KI-Governance & Compliance", link: "/de/operations/ai-governance" },
            { text: "Datenschutzstufen", link: "/de/operations/data-protection-policies" }
        ]
    }
];

const deDevelopmentSidebar = [
    {
        text: "MUCGPT entwickeln",
        items: [
            { text: "Übersicht", link: "/de/development/" },
            { text: "Entwicklungsleitfaden", link: "/de/development/workflow" },
            { text: "E2E-Tests", link: "/de/development/e2e-testing" },
            { text: "Code-Landkarte", link: "/de/development/code-map" },
            { text: "Für KI-Agenten", link: "/de/development/for-ai-agents" }
        ]
    },
    {
        text: "Architektur & Verträge",
        items: [
            { text: "AG-UI-Streaming", link: "/de/development/ag-ui-streaming" },
            { text: "Deep-Agent-Laufzeit", link: "/de/development/deep-agent-runtime" },
            { text: "Werkzeuge & MCP", link: "/de/development/tools-mcp" },
            { text: "AG-UI-Chat-Vertrag", link: "/de/development/ag-ui-chat" },
            { text: "Konversationspersistenz", link: "/de/development/conversation-persistence" },
            { text: "Browser-Chat-Migration", link: "/de/development/chat-migration" },
            { text: "Virtuelles Dateisystem", link: "/de/development/virtual-file-system" },
            { text: "Dokumentenprüfungs-Ablauf", link: "/de/development/document-review" },
            { text: "Canvas", link: "/de/development/canvas" }
        ]
    },
    {
        text: "Erweitern",
        items: [{ text: "MUCGPT erweitern", link: "/de/development/extending" }]
    }
];

// https://vitepress.dev/reference/site-config
export default withMermaid(
    defineConfig({
        title: "MUCGPT",
        description: "Documentation for MUCGPT, the AI assistant platform for municipal work.",
        cleanUrls: true,
        base,
        lastUpdated: true,
        head: [
            ["link", { rel: "icon", type: "image/svg+xml", id: "favicon", href: `${base}edelweiss_black_96.svg` }],
            [
                "script",
                {},
                // Swap the tab icon with the browser color scheme, like the frontend does.
                `(function(){var u="${base}";var f=function(){var l=document.getElementById("favicon");if(!l)return;l.href=window.matchMedia("(prefers-color-scheme: dark)").matches?u+"edelweiss_white_96.svg":u+"edelweiss_black_96.svg"};f();window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change",f)})();`
            ]
        ],
        sitemap: {
            hostname: "https://mucgpt.oss.muenchen.de"
        },
        transformPageData(pageData) {
            // Redirect stubs stay reachable for old links but should not be indexed.
            if (typeof pageData.frontmatter.redirect === "string") {
                pageData.frontmatter.head = [...(pageData.frontmatter.head ?? []), ["meta", { name: "robots", content: "noindex" }]];
            }
        },
        // Local search must be enabled here: VitePress derives the
        // __VP_LOCAL_SEARCH__ build constant only from the top-level
        // themeConfig.search, not from locale overrides.
        themeConfig: {
            search: { provider: "local" }
        },
        locales: {
            root: {
                label: "English",
                lang: "en",
                themeConfig: {
                    // https://vitepress.dev/reference/default-theme-config
                    logo: {
                        light: "/edelweiss_black_96.svg",
                        dark: "/edelweiss_white_96.svg"
                    },
                    nav: [
                        { text: "Product", link: "/product/", activeMatch: "^/product/" },
                        { text: "Operations", link: "/operations/", activeMatch: "^/operations/" },
                        { text: "Development", link: "/development/", activeMatch: "^/development/" }
                    ],
                    sidebar: {
                        "/product/": enProductSidebar,
                        "/operations/": enOperationsSidebar,
                        "/development/": enDevelopmentSidebar
                    },
                    outline: { level: [2, 3], label: "On this page" },
                    socialLinks: [{ icon: "github", link: "https://github.com/it-at-m/mucgpt" }],
                    editLink: {
                        pattern: "https://github.com/it-at-m/mucgpt/blob/main/docs/:path",
                        text: "Edit this page on GitHub"
                    },
                    search: {
                        provider: "local"
                    },
                    docFooter: { prev: "Previous page", next: "Next page" },
                    darkModeSwitchLabel: "Appearance",
                    lightModeSwitchTitle: "Switch to light theme",
                    darkModeSwitchTitle: "Switch to dark theme",
                    sidebarMenuLabel: "Menu",
                    returnToTopLabel: "Back to top",
                    externalLinkIcon: true,
                    lastUpdated: {
                        text: "Last updated",
                        formatOptions: {
                            dateStyle: "short",
                            timeStyle: "short"
                        }
                    }
                }
            },
            de: {
                label: "Deutsch",
                lang: "de-DE",
                description: "Dokumentation für MUCGPT, die KI-Assistenten-Plattform für die Verwaltung.",
                themeConfig: {
                    logo: {
                        light: "/edelweiss_black_96.svg",
                        dark: "/edelweiss_white_96.svg"
                    },
                    nav: [
                        { text: "Produkt", link: "/de/product/", activeMatch: "^/de/product/" },
                        { text: "Betrieb", link: "/de/operations/", activeMatch: "^/de/operations/" },
                        { text: "Entwicklung", link: "/de/development/", activeMatch: "^/de/development/" }
                    ],
                    sidebar: {
                        "/de/product/": deProductSidebar,
                        "/de/operations/": deOperationsSidebar,
                        "/de/development/": deDevelopmentSidebar
                    },
                    outline: { level: [2, 3], label: "Seiteninhalt" },
                    socialLinks: [{ icon: "github", link: "https://github.com/it-at-m/mucgpt" }],
                    editLink: {
                        pattern: "https://github.com/it-at-m/mucgpt/blob/main/docs/:path",
                        text: "Diese Seite auf GitHub bearbeiten"
                    },
                    search: {
                        provider: "local",
                        options: {
                            locales: {
                                de: {
                                    translations: {
                                        button: { buttonText: "Suche", buttonAriaLabel: "Suche" },
                                        modal: {
                                            displayDetails: "Details anzeigen",
                                            resetButtonTitle: "Suche zurücksetzen",
                                            backButtonTitle: "Suche schließen",
                                            noResultsText: "Keine Ergebnisse",
                                            footer: {
                                                selectText: "Auswählen",
                                                selectKeyAriaLabel: "Eingabetaste",
                                                navigateText: "Navigieren",
                                                navigateUpKeyAriaLabel: "Pfeil nach oben",
                                                navigateDownKeyAriaLabel: "Pfeil nach unten",
                                                closeText: "Schließen"
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    },
                    docFooter: { prev: "Vorherige Seite", next: "Nächste Seite" },
                    darkModeSwitchLabel: "Darstellung",
                    lightModeSwitchTitle: "Zum hellen Modus wechseln",
                    darkModeSwitchTitle: "Zum dunklen Modus wechseln",
                    sidebarMenuLabel: "Menü",
                    returnToTopLabel: "Zurück nach oben",
                    externalLinkIcon: true,
                    lastUpdated: {
                        text: "Zuletzt aktualisiert",
                        formatOptions: {
                            dateStyle: "short",
                            timeStyle: "short"
                        }
                    }
                }
            }
        },
        markdown: {
            // Open every markdown image in a lightbox (marks images with
            // data-zoomable; LhmThemeExtension.vue activates medium-zoom).
            config: md => {
                md.use(lightbox, {});
            }
        },
        vite: {
            optimizeDeps: {
                // mermaid 11.13+ depends on fastdom, whose UMD source has no
                // default export. The mermaid plugin pre-bundles mermaid's
                // peripheral deps but not fastdom itself, so in dev the raw
                // UMD file is served and the app dies with
                // "does not provide an export named 'default'" before mounting.
                // Forcing fastdom into the dep optimizer fixes dev mode.
                // mermaid also imports the promised extension subpath, which
                // needs its own include entry (served raw otherwise).
                include: ["fastdom", "fastdom/extensions/fastdom-promised.js"]
            },
            plugins: [
                llmstxt({
                    ignoreFiles: [
                        "README.md",
                        // Redirect stubs for old URLs should not appear in llms.txt.
                        "features.md",
                        "privacy-by-design.md",
                        "architecture.md",
                        "roadmap.md",
                        "ai-governance.md",
                        "getting-started.md",
                        "de/features.md",
                        "de/privacy-by-design.md",
                        "de/architecture.md",
                        "de/roadmap.md",
                        "de/ai-governance.md",
                        "de/getting-started.md"
                    ]
                })
            ]
        }
    })
);
