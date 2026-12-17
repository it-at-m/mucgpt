<script setup>
import mediumZoom from "medium-zoom";
import { useData, useRouter, withBase } from "vitepress";
import DefaultTheme from "vitepress/theme";
import { computed, onMounted, watch } from "vue";

import SiteFooter from "./SiteFooter.vue";
import AnimatedEdelweiss from "./components/AnimatedEdelweiss.vue";

const { Layout } = DefaultTheme;
const router = useRouter();
const { frontmatter, lang } = useData();

// Old URLs stay reachable through pages with a `redirect` frontmatter target.
// GitHub Pages has no server-side redirects, so the client navigates instead.
const redirectTo = computed(() => (typeof frontmatter.value.redirect === "string" ? frontmatter.value.redirect : null));
const isGerman = computed(() => lang.value.startsWith("de"));
const withRedirectFragment = target => {
    const fragment = typeof window === "undefined" ? "" : window.location.hash;
    return `${withBase(target)}${fragment}`;
};

// Also redirect when an old URL is opened through in-site client navigation.
watch(redirectTo, target => {
    if (target) window.location.replace(withRedirectFragment(target));
});

// Zoom images marked with [data-zoomable]; re-apply after every route change.
// One instance is reused: medium-zoom keeps attached images registered until
// detach(), so creating a new instance per route would retain old pages.
let zoom = null;
const setupMediumZoom = () => {
    if (zoom) {
        zoom.detach();
        zoom.attach("[data-zoomable]");
        return;
    }
    zoom = mediumZoom("[data-zoomable]", {
        background: "transparent"
    });
};

onMounted(() => {
    setupMediumZoom();
    if (redirectTo.value) window.location.replace(withRedirectFragment(redirectTo.value));
});
router.onAfterRouteChange = setupMediumZoom;

// Landeshauptstadt München logo in the navbar (corporate chrome)
const lhmLogo = "https://assets.muenchen.de/logos/lhm/logo-lhm-muenchen.svg";
</script>

<template>
    <div v-if="redirectTo" class="redirect-notice">
        <p>
            {{ isGerman ? "Diese Seite wurde verschoben." : "This page has moved." }}
            <a :href="withRedirectFragment(redirectTo)">{{ isGerman ? "Weiter zur neuen Adresse" : "Continue to the new location" }}</a>
        </p>
    </div>
    <Layout v-else>
        <template #layout-bottom>
            <SiteFooter />
        </template>
        <template #home-hero-image>
            <div class="home-logo">
                <AnimatedEdelweiss />
            </div>
        </template>
        <template #nav-bar-content-after>
            <div class="logo">
                <a href="https://stadt.muenchen.de/" target="_blank" rel="noopener">
                    <img :src="lhmLogo" alt="Logo Landeshauptstadt München" />
                </a>
            </div>
        </template>
    </Layout>
</template>

<style scoped>
.redirect-notice {
    max-width: 688px;
    margin: 0 auto;
    padding: 96px 24px;
    line-height: 1.6;
}

.logo {
    display: flex;
    align-items: center;
}

@media (min-width: 768px) {
    .extra + .logo:before {
        margin-right: 16px;
        margin-left: 16px;
        width: 1px;
        height: 24px;
        background-color: var(--vp-c-divider);
        content: "";
    }
}

.logo img {
    filter: var(--muc-logo-filter);
    height: 28px;
}

.home-logo {
    width: min(100%, 18rem);
}
</style>
