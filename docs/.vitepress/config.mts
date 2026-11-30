import { defineConfig } from "vitepress";
import llmstxt from "vitepress-plugin-llms";

// GitHub Pages deploy overrides this via DOCS_BASE=/mucgpt/docs/ (see
// .github/workflows/deploy-github-pages.yml); local dev uses "/".
const base = process.env.DOCS_BASE ?? "/";

// https://vitepress.dev/reference/site-config
export default defineConfig({
    lang: "en",
    title: "MUCGPT",
    description: "Documentation for MUCGPT, the AI assistant platform for municipal work.",
    cleanUrls: true,
    base,
    // TODO(phase-2): fix cross-repo links (`../stack/README.md`, ...) and the
    // absolute screenshot paths instead of ignoring dead links.
    ignoreDeadLinks: true,
    lastUpdated: true,
    head: [["link", { rel: "icon", href: `${base}favicon.ico` }]],
    // Pretty routes without moving files; existing repo links to
    // docs/GETTING_STARTED.md etc. keep working on GitHub.
    rewrites: {
        "FEATURES.md": "features.md",
        "GETTING_STARTED.md": "getting-started.md",
        "AI_GOVERNANCE.md": "ai-governance.md",
        "DEVELOPMENT.md": "development.md",
        "AG_UI_CHAT.md": "ag-ui-chat.md",
        "virtual-file-system/README.md": "virtual-file-system.md"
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
            { text: "AI Governance", link: "/ai-governance" }
        ],
        sidebar: [
            {
                text: "Product",
                items: [{ text: "Features", link: "/features" }]
            },
            {
                text: "Operations",
                items: [{ text: "Getting Started", link: "/getting-started" }]
            },
            {
                text: "Governance",
                items: [{ text: "AI Governance & Compliance", link: "/ai-governance" }]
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
});
