import { defineConfig } from "vitepress";
import llmstxt from "vitepress-plugin-llms";
import { withMermaid } from "vitepress-plugin-mermaid";

// GitHub Pages deploy overrides this via DOCS_BASE=/mucgpt/docs/ (see
// .github/workflows/deploy-github-pages.yml); local dev uses "/".
const base = process.env.DOCS_BASE ?? "/";

// https://vitepress.dev/reference/site-config
export default withMermaid(
    defineConfig({
        lang: "en",
        title: "MUCGPT Docs",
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
        // Pretty routes without moving files; existing repo links to
        // docs/GETTING_STARTED.md etc. keep working on GitHub.
        rewrites: {
            "FEATURES.md": "features.md",
            "GETTING_STARTED.md": "getting-started.md",
            "AI_GOVERNANCE.md": "ai-governance.md"
        },
        sitemap: {
            hostname: "https://it-at-m.github.io"
        },
        locales: {
            // TODO(phase-6): add the `de` locale (mirror tree under docs/de/).
            root: {
                label: "English",
                lang: "en"
            }
        },
        themeConfig: {
            // https://vitepress.dev/reference/default-theme-config
            logo: {
                light: "/edelweiss_black_96.svg",
                dark: "/edelweiss_white_96.svg"
            },
            nav: [
                { text: "Home", link: "/" },
                { text: "Features", link: "/features" },
                { text: "Getting Started", link: "/getting-started" },
                { text: "Architecture", link: "/architecture" },
                { text: "AI Governance", link: "/ai-governance" }
            ],
            sidebar: [
                {
                    text: "Product",
                    items: [{ text: "Features", link: "/features" }]
                },
                {
                    text: "Operations",
                    items: [
                        { text: "Getting Started", link: "/getting-started" },
                        { text: "Configuration", link: "/operations/configuration" },
                        { text: "Models", link: "/operations/models" },
                        { text: "Prompts", link: "/operations/prompts" },
                        { text: "Documents", link: "/operations/documents" },
                        { text: "Transcription", link: "/operations/transcription" },
                        { text: "Canvas HTML whitelist", link: "/operations/canvas-whitelist" },
                        { text: "LDAP", link: "/operations/ldap" },
                        { text: "SSO", link: "/operations/sso" },
                        { text: "MCP", link: "/operations/mcp" },
                        { text: "Docker stack", link: "/operations/docker-stack" },
                        { text: "Troubleshooting", link: "/operations/troubleshooting" }
                    ]
                },
                {
                    text: "Governance",
                    items: [{ text: "AI Governance & Compliance", link: "/ai-governance" }]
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
        },
        vite: {
            plugins: [
                llmstxt({
                    ignoreFiles: ["README.md"]
                })
            ]
        }
    })
);
