<script setup lang="ts">
import { GhostIdExperience, useGhostId } from "@ghostdagger/ghostid-vue";
import { computed, inject } from "vue";
import { KeyRound, Keyboard, Smartphone } from "@lucide/vue";
import {
  OrreryMark,
  OrreryCreateIcon,
  OrreryImportIcon,
  OrreryLinkIcon,
  orreryIconsKey
} from "./orrery-icons.js";
import GhostMark from "./GhostMark.vue";
import { PrototypeIcon } from "./prototype-icons.js";

defineOptions({ inheritAttrs: false });
const orrery = inject(orreryIconsKey);
const { config } = useGhostId();
const CreateIcon = computed(() => (orrery?.value ? OrreryCreateIcon : KeyRound));
const ImportIcon = computed(() => (orrery?.value ? OrreryImportIcon : Keyboard));
const LinkIcon = computed(() => (orrery?.value ? OrreryLinkIcon : Smartphone));
</script>

<template>
  <GhostIdExperience v-bind="$attrs">
    <template #loading>
      <section
        data-ghostid-screen="boot"
        data-ghostid-part="boot"
        data-state="active"
        aria-live="polite"
      >
        <div data-ghostid-part="boot-mark" aria-hidden="true">
          <OrreryMark v-if="orrery" /><GhostMark v-else />
        </div>
        <p role="status">Loading {{ config.terminology.identities }}…</p>
      </section>
    </template>
    <template #mark><OrreryMark v-if="orrery" /><GhostMark v-else /></template>
    <template #createIcon><CreateIcon /></template>
    <template #restoreIcon><ImportIcon /></template>
    <template #linkIcon><LinkIcon /></template>
    <template #identityChevron
      ><PrototypeIcon name="chevron" data-ghostid-part="identity-chevron"
    /></template>
    <template #localIcon
      ><PrototypeIcon name="lock" :size="13" data-ghostid-part="local-icon"
    /></template>
    <template #unlockIcon="scope"
      ><PrototypeIcon
        v-if="scope?.variant === 'focus'"
        name="arrow"
        data-ghostid-part="unlock-icon"
    /></template>
    <template #renameIcon><PrototypeIcon name="rename" data-ghostid-part="rename-icon" /></template>
    <template #changePasswordIcon
      ><PrototypeIcon name="key" data-ghostid-part="change-password-icon"
    /></template>
    <template #autoLockIcon
      ><PrototypeIcon name="timer" data-ghostid-part="auto-lock-icon"
    /></template>
    <template #revealSeedIcon
      ><PrototypeIcon name="reveal" data-ghostid-part="reveal-seed-icon"
    /></template>
    <template #actionChevron
      ><PrototypeIcon name="chevron" data-ghostid-part="action-chevron"
    /></template>
    <template #deleteIcon><PrototypeIcon name="trash" data-ghostid-part="delete-icon" /></template>
    <template #overviewIcon
      ><PrototypeIcon name="shield" data-ghostid-part="overview-icon"
    /></template>
    <template #lockIcon><PrototypeIcon name="lock" data-ghostid-part="lock-icon" /></template>
    <template #revealIcon="scope"
      ><PrototypeIcon :name="scope?.revealed ? 'hide' : 'reveal'" data-ghostid-part="reveal-icon"
    /></template>
    <template #hideIcon><PrototypeIcon name="hide" data-ghostid-part="hide-icon" /></template>
    <template #lossIcon><PrototypeIcon name="warning" data-ghostid-part="notice-icon" /></template>
    <template #exposureIcon><PrototypeIcon name="hide" data-ghostid-part="notice-icon" /></template>
    <template #passwordIcon><PrototypeIcon name="key" data-ghostid-part="notice-icon" /></template>
    <template #resultIcon="scope"
      ><PrototypeIcon
        :name="
          scope?.state === 'timeout' ? 'timer' : scope?.success === false ? 'warning' : 'success'
        "
        :size="22"
        data-ghostid-part="result-icon"
    /></template>
    <template #scanIcon="scope"
      ><PrototypeIcon
        name="scan"
        :size="30"
        data-ghostid-part="scan-icon"
        :data-state="scope?.scanning ? 'active' : 'idle'"
    /></template>
  </GhostIdExperience>
</template>
