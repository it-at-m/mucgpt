<script setup lang="ts">
import { withBase } from "vitepress";
</script>

<template>
    <footer class="site-footer" role="contentinfo">
        <div class="footer-left">
            <a href="https://muenchen.digital/" target="_blank" rel="noopener">
                <img src="https://assets.muenchen.de/logos/rit/RIT_Basislogo_umbragrau-64.png" alt="Logo München Digital" />
            </a>
        </div>
        <div class="footer-center">
            <a href="https://muenchen.digital/kontakt.html" target="_blank" rel="noopener"> Kontakt IT-Referat </a>
            <!-- TODO: imprint target still open (see docs issue #1544, open questions) -->
            <a href="https://github.com/it-at-m/mucgpt" target="_blank" rel="noopener">GitHub</a>
        </div>
    </footer>
</template>
