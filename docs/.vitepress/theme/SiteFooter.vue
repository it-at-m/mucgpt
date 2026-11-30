<script setup lang="ts">
import { useData, withBase } from "vitepress";
import { computed } from "vue";

// Corporate chrome like the LHM navbar logo; only the labels follow the
// active locale — the legal page itself stays German.
const { lang } = useData();
const isGerman = computed(() => lang.value.startsWith("de"));
const followLabel = computed(() => (isGerman.value ? "Folgen Sie uns auf:" : "Follow us on:"));
const socialNavLabel = computed(() => (isGerman.value ? "Soziale Medien" : "Social media"));
const contactLabel = computed(() => (isGerman.value ? "Kontakt IT-Referat" : "Contact IT-Referat"));
const imprintLabel = computed(() => (isGerman.value ? "Impressum & Datenschutz" : "Imprint & privacy"));
</script>

<template>
    <footer class="site-footer" role="contentinfo">
        <div class="footer-left">
            <a href="https://muenchen.digital/" target="_blank" rel="noopener">
                <img src="https://assets.muenchen.de/logos/rit/RIT_Basislogo_umbragrau-64.png" alt="Logo München Digital" />
            </a>
        </div>
        <div class="footer-center">
            <a href="https://muenchen.digital/kontakt.html" target="_blank" rel="noopener">
                {{ contactLabel }}
            </a>
            <a :href="withBase('/impressum')">{{ imprintLabel }}</a>
        </div>
        <div class="footer-right">
            <div class="follow-label">{{ followLabel }}</div>
            <nav class="social-links" :aria-label="socialNavLabel">
                <a class="social-icon" href="https://www.instagram.com/muenchen.digital/" target="_blank" rel="noopener" aria-label="Instagram">
                    <img :src="withBase('/img/social/instagram.svg')" alt="Instagram" />
                </a>
                <a class="social-icon" href="https://www.youtube.com/channel/UCkZIh0tBls7FIGTvYPF-H-w" target="_blank" rel="noopener" aria-label="YouTube">
                    <img :src="withBase('/img/social/youtube.svg')" alt="YouTube" />
                </a>
                <a class="social-icon" href="https://www.linkedin.com/company/it-referat-muenchen" target="_blank" rel="noopener" aria-label="LinkedIn">
                    <img :src="withBase('/img/social/linkedin.svg')" alt="LinkedIn" />
                </a>
                <a
                    class="social-icon"
                    href="https://service.muenchen.de/intelliform/forms/01/01/01/newsletter/index?newsletter.rit_6=1"
                    target="_blank"
                    rel="noopener"
                    aria-label="Newsletter"
                >
                    <img :src="withBase('/img/social/newsletter.svg')" alt="Newsletter" />
                </a>
            </nav>
        </div>
    </footer>
</template>
