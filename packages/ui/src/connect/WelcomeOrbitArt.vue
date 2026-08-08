<script setup lang="ts">
/** Welcome hero from done.svg — inlined so main ink follows currentColor. */
import orbitHeroSvg from '../assets/welcome/orbit-hero.svg?raw';
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div
    class="welcome-orbit-art-wrap"
    v-html="orbitHeroSvg"
  />
</template>
