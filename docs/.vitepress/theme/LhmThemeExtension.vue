<script setup>
import mediumZoom from "medium-zoom";
import { useRouter } from "vitepress";
import DefaultTheme from "vitepress/theme";
import { onMounted } from "vue";

import SiteFooter from "./SiteFooter.vue";

const { Layout } = DefaultTheme;
const router = useRouter();

// Zoom images marked with [data-zoomable]; re-apply after every route change
const setupMediumZoom = () => {
    mediumZoom("[data-zoomable]", {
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
</style>
