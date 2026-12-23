<script setup lang="ts">
import Icon from './Icon.vue'
import type { IconName } from './icons'

defineProps<{ title: string; icon?: IconName; active?: boolean; disabled?: boolean; menu?: boolean; swatch?: string }>()
defineEmits<{ press: [el: HTMLElement] }>()
</script>

<template>
  <!-- mousedown.prevent: the button must not take focus and reset the selection -->
  <button
    type="button"
    class="vhe-btn"
    :class="{ 'is-active': active, 'has-menu': menu }"
    :title="title"
    :aria-label="title"
    :aria-pressed="menu ? undefined : !!active"
    :aria-haspopup="menu || undefined"
    :disabled="disabled"
    @mousedown.prevent
    @click="$emit('press', $event.currentTarget as HTMLElement)"
  >
    <Icon v-if="icon" :name="icon" />
    <slot />
    <span v-if="swatch !== undefined" class="vhe-btn-swatch" :style="{ background: swatch || 'transparent' }" />
    <Icon v-if="menu" name="chevron" class="vhe-chevron" />
  </button>
</template>
