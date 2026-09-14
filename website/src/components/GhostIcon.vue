<script setup lang="ts">
import { computed } from "vue";
import { iconPaths, type IconName } from "../icons.js";

const props = withDefaults(
  defineProps<{
    name: IconName;
    size?: number;
  }>(),
  { size: 17 }
);

const paths = computed(() => iconPaths[props.name]);
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    :width="size"
    :height="size"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path v-for="path in paths" :key="path" :d="path" />
  </svg>
</template>
