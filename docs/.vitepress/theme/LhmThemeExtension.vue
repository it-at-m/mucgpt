<script setup>
import mediumZoom from "medium-zoom";
import { useRouter } from "vitepress";
import DefaultTheme from "vitepress/theme";
import { onMounted } from "vue";

import SiteFooter from "./SiteFooter.vue";
import AnimatedEdelweiss from "./components/AnimatedEdelweiss.vue";

const { Layout } = DefaultTheme;
const router = useRouter();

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

onMounted(setupMediumZoom);
router.onAfterRouteChange = setupMediumZoom;

// Landeshauptstadt München logo in the navbar (corporate chrome)
const lhmLogo = "https://assets.muenchen.de/logos/lhm/logo-lhm-muenchen.svg";
</script>

<template>
    <Layout>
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
