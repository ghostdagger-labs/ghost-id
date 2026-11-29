<script setup lang="ts">
withDefaults(defineProps<{ height?: number }>(), { height: 29 });
</script>

<template>
  <svg viewBox="12 8 40 48" :width="(height * 40) / 48" :height="height" aria-hidden="true">
    <path
      d="M14 50 V28 A18 18 0 0 1 50 28 V50 q-4.5 6.75 -9 0 q-4.5 6.75 -9 0 q-4.5 6.75 -9 0 q-4.5 6.75 -9 0 Z M23 29 a3 3 0 0 1 6 0 v7 a3 3 0 0 1 -6 0 Z M35 29 a3 3 0 0 1 6 0 v7 a3 3 0 0 1 -6 0 Z"
      fill="currentColor"
      fill-rule="evenodd"
    />
  </svg>
</template>
