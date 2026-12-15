import { defineConfig } from "vitepress";
import lightbox from "vitepress-plugin-lightbox";
import llmstxt from "vitepress-plugin-llms";
import { withMermaid } from "vitepress-plugin-mermaid";

// The docs are the entire GitHub Pages site at https://mucgpt.oss.muenchen.de/.
const base = "/";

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
                        {
                            text: "Product",
                            activeMatch: "^/(features|privacy-by-design|architecture|roadmap)",
                            items: [
                                { text: "Features", link: "/features" },
                                { text: "Privacy by design", link: "/privacy-by-design" },
                                { text: "Architecture", link: "/architecture" },
                                { text: "Roadmap", link: "/roadmap" }
                            ]
                        },
                        { text: "Operations", link: "/operations/", activeMatch: "^/(getting-started|operations/)" },
                        {
                            text: "Development",
                            activeMatch: "^/development/",
                            items: [
                                { text: "Overview", link: "/development/" },
                                { text: "Development guide", link: "/development/workflow" },
                                { text: "AG-UI streaming", link: "/development/ag-ui-streaming" },
                                { text: "Deep-Agent runtime", link: "/development/deep-agent-runtime" },
                                { text: "Tools & MCP", link: "/development/tools-mcp" },
                                { text: "AG-UI chat contract", link: "/development/ag-ui-chat" },
                                { text: "Conversation persistence", link: "/development/conversation-persistence" },
                                { text: "Virtual file system", link: "/development/virtual-file-system" }
                            ]
                        }
                    ],
                    sidebar: [
                        {
                            text: "Product",
                            items: [
                                { text: "Features", link: "/features" },
                                { text: "Privacy by design", link: "/privacy-by-design" }
                            ]
                        },
                        {
                            text: "Operations",
                            items: [
                                { text: "Overview", link: "/operations/" },
                                { text: "Quick start", link: "/getting-started" },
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
                                { text: "AI governance & compliance", link: "/ai-governance" },
                                { text: "Data protection levels", link: "/operations/data-protection-policies" }
                            ]
                        },
                        {
                            text: "Project",
                            items: [
                                { text: "Architecture", link: "/architecture" },
                                { text: "Roadmap", link: "/roadmap" }
                            ]
                        },
                        {
                            text: "Development",
                            collapsed: true,
                            items: [
                                { text: "Overview", link: "/development/" },
                                { text: "Development guide", link: "/development/workflow" },
                                { text: "E2E testing", link: "/development/e2e-testing" },
                                { text: "AG-UI streaming", link: "/development/ag-ui-streaming" },
                                { text: "Deep-Agent runtime", link: "/development/deep-agent-runtime" },
                                { text: "Tools & MCP", link: "/development/tools-mcp" },
                                { text: "AG-UI chat contract", link: "/development/ag-ui-chat" },
                                { text: "Conversation persistence", link: "/development/conversation-persistence" },
                                { text: "Virtual file system", link: "/development/virtual-file-system" }
                            ]
                        }
                    ],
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
                        {
                            text: "Produkt",
                            activeMatch: "^/de/(features|privacy-by-design|architecture|roadmap)",
                            items: [
                                { text: "Funktionen", link: "/de/features" },
                                { text: "Privacy by Design", link: "/de/privacy-by-design" },
                                { text: "Architektur", link: "/de/architecture" },
                                { text: "Roadmap", link: "/de/roadmap" }
                            ]
                        },
                        { text: "Betrieb", link: "/de/operations/", activeMatch: "^/de/(getting-started|operations/)" },
                        {
                            text: "Entwicklung",
                            activeMatch: "^/development/",
                            items: [
                                { text: "Overview", link: "/development/" },
                                { text: "Development guide", link: "/development/workflow" },
                                { text: "AG-UI streaming", link: "/development/ag-ui-streaming" },
                                { text: "Deep-Agent runtime", link: "/development/deep-agent-runtime" },
                                { text: "Tools & MCP", link: "/development/tools-mcp" },
                                { text: "AG-UI chat contract", link: "/development/ag-ui-chat" },
                                { text: "Conversation persistence", link: "/development/conversation-persistence" },
                                { text: "Virtual file system", link: "/development/virtual-file-system" }
                            ]
                        }
                    ],
                    sidebar: [
                        {
                            text: "Produkt",
                            items: [
                                { text: "Funktionen", link: "/de/features" },
                                { text: "Privacy by Design", link: "/de/privacy-by-design" }
                            ]
                        },
                        {
                            text: "Betrieb",
                            items: [
                                { text: "Übersicht", link: "/de/operations/" },
                                { text: "Schnellstart", link: "/de/getting-started" },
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
                            text: "Features",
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
                                { text: "KI-Governance & Compliance", link: "/de/ai-governance" },
                                { text: "Datenschutzstufen", link: "/de/operations/data-protection-policies" }
                            ]
                        },
                        {
                            text: "Projekt",
                            items: [
                                { text: "Architektur", link: "/de/architecture" },
                                { text: "Roadmap", link: "/de/roadmap" }
                            ]
                        },
                        {
                            // The development docs are English-only; the items
                            // intentionally link to the English tree.
                            text: "Entwicklung",
                            collapsed: true,
                            items: [
                                { text: "Overview", link: "/development/" },
                                { text: "Development guide", link: "/development/workflow" },
                                { text: "E2E testing", link: "/development/e2e-testing" },
                                { text: "AG-UI streaming", link: "/development/ag-ui-streaming" },
                                { text: "Deep-Agent runtime", link: "/development/deep-agent-runtime" },
                                { text: "Tools & MCP", link: "/development/tools-mcp" },
                                { text: "AG-UI chat contract", link: "/development/ag-ui-chat" },
                                { text: "Conversation persistence", link: "/development/conversation-persistence" },
                                { text: "Virtual file system", link: "/development/virtual-file-system" }
                            ]
                        }
                    ],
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
                    ignoreFiles: ["README.md"]
                })
            ]
        }
    })
);
