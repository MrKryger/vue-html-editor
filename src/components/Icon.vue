<script setup lang="ts">
import { icons, type IconName } from './icons'
defineProps<{ name: IconName }>()
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- static paths from icons.ts -->
  <svg class="vhe-icon" viewBox="0 0 24 24" aria-hidden="true" v-html="icons[name]" />
</template>
