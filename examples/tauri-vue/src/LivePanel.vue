<script setup lang="ts">
import type { BootFlowController, BootFlowSnapshot } from "@ghostid/core";
import {
  ChooseAction,
  CreateIdentityFlowHost,
  IdentityFlowHost,
  JoinIdentityFlowHost,
  RestoreIdentityFlowHost,
  SelectIdentity,
  ShareIdentityFlowHost,
  UnlockFlowHost,
  Welcome,
  useGhostId,
  useIdentities,
  type IdentitySummaryLike
} from "@ghostid/vue";
import { KeyRound, Keyboard, Settings, Smartphone } from "@lucide/vue";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { PrototypeIcon } from "./prototype-icons.js";

export type LiveIntentName =
  "home" | "identities" | "create" | "restore" | "unlock" | "share" | "join" | "management";

export interface LiveIntent {
  readonly sequence: number;
  readonly name: LiveIntentName;
}

type LiveFlow =
  | "boot"
  | "welcome"
  | "choose"
  | "identities"
  | "authenticated"
  | "create"
  | "restore"
  | "unlock"
  | "share"
  | "join"
  | "management";

const props = withDefaults(
  defineProps<{
    intent?: LiveIntent | undefined;
    wordCount?: 12 | 24;
    deviceLabel?: string;
    prefillLink?: string;
  }>(),
  {
    wordCount: 12,
    deviceLabel: "This device",
    prefillLink: ""
  }
);

const emit = defineEmits<{
  event: [name: string, payload?: unknown];
  preferences: [];
  "share-link": [value: string];
}>();

const { client, snapshot: clientSnapshot } = useGhostId();
const { identities, pending, error, refresh, select } = useIdentities();
const flow = ref<LiveFlow>("boot");
const flowGeneration = ref(0);
const selectedId = ref<string>();
const bootSnapshot = shallowRef<Readonly<BootFlowSnapshot>>();
let bootController: BootFlowController | undefined;
let stopBootSubscription: (() => void) | undefined;
let disposed = false;

const runtimeSnapshot = computed(
  () =>
    clientSnapshot.value as {
      readonly activeIdentityId?: string;
      readonly unlockedIdentityId?: string;
      readonly identities?: readonly IdentitySummaryLike[];
    }
);
const selectedIdentity = computed(() => {
  const id = selectedId.value ?? runtimeSnapshot.value.activeIdentityId;
  return identities.value.find((identity) => identity.id === id);
});
const selectedAddress = computed(
  () => selectedIdentity.value?.publicProfile?.addresses[0]?.address ?? "Deriving…"
);

function formatAddressPreview(address: string): string {
  const separator = address.indexOf(":");
  const prefix = separator >= 0 ? address.slice(0, separator + 1) : "";
  const payload = separator >= 0 ? address.slice(separator + 1) : address;
  return payload.length > 17 ? prefix + payload.slice(0, 8) + "…" + payload.slice(-8) : address;
}

function vaultSelection(): {
  readonly active: string | undefined;
  readonly unlocked: string | undefined;
} {
  const vault = client.vault as unknown as {
    getActiveIdentityId?: () => string | undefined;
    getUnlockedIdentityId?: () => string | undefined;
  };
  return {
    active: vault.getActiveIdentityId?.() ?? runtimeSnapshot.value.activeIdentityId,
    unlocked: vault.getUnlockedIdentityId?.() ?? runtimeSnapshot.value.unlockedIdentityId
  };
}

function disposeBootController() {
  stopBootSubscription?.();
  stopBootSubscription = undefined;
  bootController?.dispose();
  bootController = undefined;
}

async function runBoot() {
  disposeBootController();
  flow.value = "boot";
  bootSnapshot.value = undefined;
  await client.ready?.();
  await refresh();
  if (disposed) return;

  if (client.createBootFlow) {
    const controller = client.createBootFlow() as BootFlowController;
    bootController = controller;
    stopBootSubscription = controller.subscribe((value) => {
      bootSnapshot.value = value;
    });
    await controller.start();
    if (disposed || controller !== bootController) return;
    const state = controller.snapshot();
    if (state.state === "welcome") flow.value = "welcome";
    else if (state.state === "enter-password" && state.identity) {
      selectedId.value = state.identity.id;
      flow.value = "unlock";
    } else if (state.state === "select-identity") flow.value = "identities";
    else flow.value = state.identityCount ? "identities" : "welcome";
    disposeBootController();
    return;
  }

  // Custom test clients can omit BootFlow. Production always uses the public
  // controller path above.
  const selection = vaultSelection();
  if (!identities.value.length) flow.value = "welcome";
  else if (selection.unlocked) {
    selectedId.value = selection.unlocked;
    flow.value = "authenticated";
  } else if (selection.active) {
    selectedId.value = selection.active;
    flow.value = "unlock";
  } else flow.value = "identities";
}

function launch(next: Exclude<LiveFlow, "boot" | "welcome" | "choose">) {
  flow.value = next;
  flowGeneration.value += 1;
  emit("event", `${next}-flow-started`, { device: props.deviceLabel });
}

function chooseAcquisition(action: "create" | "restore" | "link") {
  launch(action === "link" ? "join" : action);
}

async function unlockIdentity(id: string) {
  selectedId.value = id;
  await select(id);
  launch("unlock");
}

async function manageIdentity(id: string) {
  selectedId.value = id;
  await client.vault.selectIdentity?.(id);
  launch("management");
}

async function shareIdentity(id: string) {
  selectedId.value = id;
  await client.vault.selectIdentity?.(id);
  launch("share");
}

async function routeAfterFlow() {
  const previous = flow.value;
  await refresh();
  await nextTick();
  const selection = vaultSelection();
  selectedId.value = selection.unlocked ?? selection.active;
  if (selection.unlocked) flow.value = "authenticated";
  else if (identities.value.length) flow.value = selection.active ? "unlock" : "identities";
  else flow.value = "welcome";
  emit("event", `${previous}-flow-exited`, { device: props.deviceLabel });
}

async function showIdentities() {
  const selection = vaultSelection();
  if (selection.unlocked) await client.vault.lock(selection.unlocked);
  selectedId.value = undefined;
  await refresh();
  flow.value = "identities";
  emit("event", "identity-switcher-opened", { device: props.deviceLabel });
}

async function lockNow() {
  const selection = vaultSelection();
  if (selection.unlocked) await client.vault.lock(selection.unlocked);
  selectedId.value = selection.active;
  flow.value = selectedId.value ? "unlock" : "identities";
  emit("event", "identity-locked", { device: props.deviceLabel });
}

function restartFlow() {
  flowGeneration.value += 1;
  emit("event", `${flow.value}-flow-restarted`, { device: props.deviceLabel });
}

function forwardShareLink(value: string) {
  emit("share-link", value);
  emit("event", "share-link-copied", { device: props.deviceLabel });
}

async function applyIntent(intent: LiveIntent | undefined) {
  if (!intent || disposed) return;
  if (intent.name === "home") {
    const selection = vaultSelection();
    if (selection.unlocked) {
      selectedId.value = selection.unlocked;
      flow.value = "authenticated";
    } else await runBoot();
    return;
  }
  if (intent.name === "identities") {
    await showIdentities();
    return;
  }
  const selection = vaultSelection();
  if (["unlock", "share", "management"].includes(intent.name) && !selection.active) {
    flow.value = "identities";
    return;
  }
  selectedId.value = selection.unlocked ?? selection.active;
  if (intent.name === "share" && !selection.unlocked) {
    flow.value = "unlock";
    return;
  }
  launch(intent.name);
}

watch(
  () => props.intent?.sequence,
  () => void applyIntent(props.intent)
);
watch(
  () => runtimeSnapshot.value.unlockedIdentityId,
  (unlocked, previous) => {
    if (!disposed && flow.value === "authenticated" && previous && !unlocked) {
      selectedId.value = runtimeSnapshot.value.activeIdentityId;
      flow.value = selectedId.value ? "unlock" : "identities";
      emit("event", "auto-lock-observed", { device: props.deviceLabel });
    }
  }
);

onMounted(() => void runBoot().then(() => applyIntent(props.intent)));
onBeforeUnmount(() => {
  disposed = true;
  disposeBootController();
});
</script>

<template>
  <div data-ghostid-part="live-workbench" :data-device="deviceLabel">
    <section
      v-if="flow === 'boot'"
      data-ghostid-screen
      data-ghostid-part="boot"
      data-state="active"
      aria-live="polite"
    >
      <div data-ghostid-part="boot-mark" aria-hidden="true">G</div>
      <p role="status">
        {{
          bootSnapshot?.busy === false
            ? "Opening your identity…"
            : "Reading identities stored on this device…"
        }}
      </p>
    </section>

    <Welcome v-else-if="flow === 'welcome'" @continue="flow = 'choose'">
      <template #actions>
        <button
          type="button"
          data-ghostid-part="continue-button"
          data-intent="primary"
          @click="flow = 'choose'"
        >
          I understand — get started
        </button>
        <button
          type="button"
          data-ghostid-part="link-existing-button"
          data-intent="quiet"
          @click="launch('join')"
        >
          I already have an identity on another device
        </button>
      </template>
    </Welcome>
    <ChooseAction v-else-if="flow === 'choose'" @choose="chooseAcquisition">
      <template #createIcon><KeyRound /></template>
      <template #restoreIcon><Keyboard /></template>
      <template #linkIcon><Smartphone /></template>
    </ChooseAction>

    <template v-else-if="flow === 'identities'">
      <p v-if="pending" role="status">Reading the real IndexedDB vault…</p>
      <p v-else-if="error" role="alert">{{ String(error) }}</p>
      <SelectIdentity
        v-else
        :identities="identities"
        @select="unlockIdentity"
        @create="launch('create')"
        @restore="launch('restore')"
        @link="launch('join')"
      >
        <template #identityChevron>
          <PrototypeIcon name="chevron" data-ghostid-part="identity-chevron" />
        </template>
      </SelectIdentity>
    </template>

    <section
      v-else-if="flow === 'authenticated' && selectedIdentity"
      class="ledger-home"
      data-app-screen="authenticated"
    >
      <header class="ledger-home__bar">
        <span class="ledger-home__wordmark">Ledger Desk</span>
        <span class="ledger-home__session"><i aria-hidden="true"></i> Identity unlocked</span>
        <button
          type="button"
          class="ledger-home__preferences"
          aria-label="Preferences"
          title="Show configuration (⌘,)"
          @click="emit('preferences')"
        >
          <Settings aria-hidden="true" />
        </button>
      </header>
      <div class="ledger-home__content">
        <p class="ledger-home__eyebrow">Sovereign session</p>
        <h2>Welcome, {{ selectedIdentity.label }}</h2>
        <p>
          This ordinary application screen follows a real local unlock. GhostID keeps private
          material inside the package while Ledger Desk receives only public identity data.
        </p>
        <dl class="ledger-home__identity">
          <div>
            <dt>Active identity</dt>
            <dd>{{ selectedIdentity.label }}</dd>
          </div>
          <div>
            <dt>Kaspa address</dt>
            <dd>
              <code :title="selectedAddress" :aria-label="selectedAddress">{{
                formatAddressPreview(selectedAddress)
              }}</code>
            </dd>
          </div>
          <div>
            <dt>Fingerprint</dt>
            <dd>
              <code>{{ selectedIdentity.fingerprint }}</code>
            </dd>
          </div>
        </dl>
        <div class="ledger-home__actions" aria-label="Identity session actions">
          <button
            type="button"
            data-workbench-action="primary"
            @click="manageIdentity(selectedIdentity.id)"
          >
            Manage identity
          </button>
          <button type="button" data-workbench-action @click="shareIdentity(selectedIdentity.id)">
            Link another device
          </button>
          <button type="button" data-workbench-action @click="showIdentities">
            Switch identity
          </button>
          <button type="button" data-workbench-action @click="lockNow">Lock now</button>
        </div>
      </div>
    </section>

    <template v-else>
      <CreateIdentityFlowHost
        v-if="flow === 'create'"
        :key="flowGeneration"
        @exit="routeAfterFlow"
        @restart="restartFlow"
      >
        <template #resultIcon>
          <PrototypeIcon name="success" :size="22" data-ghostid-part="result-icon" />
        </template>
        <template #revealIcon="scope">
          <PrototypeIcon
            :name="scope?.revealed ? 'hide' : 'reveal'"
            data-ghostid-part="reveal-icon"
          />
        </template>
        <template #hideIcon>
          <PrototypeIcon name="hide" data-ghostid-part="hide-icon" />
        </template>
        <template #lossIcon>
          <PrototypeIcon name="warning" data-ghostid-part="notice-icon" />
        </template>
        <template #exposureIcon>
          <PrototypeIcon name="hide" data-ghostid-part="notice-icon" />
        </template>
        <template #passwordIcon>
          <PrototypeIcon name="key" data-ghostid-part="notice-icon" />
        </template>
      </CreateIdentityFlowHost>
      <RestoreIdentityFlowHost
        v-else-if="flow === 'restore'"
        :key="flowGeneration"
        :screen-props="{ wordCount }"
        @exit="routeAfterFlow"
        @restart="restartFlow"
      >
        <template #resultIcon>
          <PrototypeIcon name="success" :size="22" data-ghostid-part="result-icon" />
        </template>
      </RestoreIdentityFlowHost>
      <UnlockFlowHost
        v-else-if="flow === 'unlock' && selectedId"
        :key="flowGeneration"
        @select="unlockIdentity"
        @create="launch('create')"
        @restore="launch('restore')"
        @link="launch('join')"
        @all-identities="showIdentities"
        @exit="routeAfterFlow"
        @forgot-password="launch('restore')"
        @restart="restartFlow"
      >
        <template #identityChevron>
          <PrototypeIcon name="chevron" data-ghostid-part="identity-chevron" />
        </template>
        <template #localIcon>
          <PrototypeIcon name="lock" :size="13" data-ghostid-part="local-icon" />
        </template>
        <template #unlockIcon="scope">
          <PrototypeIcon
            v-if="scope?.variant === 'focus'"
            name="arrow"
            data-ghostid-part="unlock-icon"
          />
        </template>
      </UnlockFlowHost>
      <ShareIdentityFlowHost
        v-else-if="flow === 'share' && selectedId"
        :key="flowGeneration"
        @copy="forwardShareLink"
        @exit="routeAfterFlow"
        @restart="restartFlow"
      >
        <template #resultIcon="scope">
          <PrototypeIcon
            :name="
              scope?.state === 'timeout'
                ? 'timer'
                : scope?.success === false
                  ? 'warning'
                  : 'success'
            "
            :size="22"
            data-ghostid-part="result-icon"
          />
        </template>
      </ShareIdentityFlowHost>
      <JoinIdentityFlowHost
        v-else-if="flow === 'join'"
        :key="flowGeneration"
        :screen-props="prefillLink ? { modelValue: prefillLink } : {}"
        @exit="routeAfterFlow"
        @restore="launch('restore')"
        @restart="restartFlow"
      >
        <template #resultIcon="scope">
          <PrototypeIcon
            :name="
              scope?.state === 'timeout'
                ? 'timer'
                : scope?.success === false
                  ? 'warning'
                  : 'success'
            "
            :size="22"
            data-ghostid-part="result-icon"
          />
        </template>
        <template #scanIcon="scope">
          <PrototypeIcon
            name="scan"
            :size="30"
            data-ghostid-part="scan-icon"
            :data-state="scope?.scanning ? 'active' : 'idle'"
          />
        </template>
      </JoinIdentityFlowHost>
      <IdentityFlowHost
        v-else-if="flow === 'management' && selectedId"
        :key="flowGeneration"
        @exit="routeAfterFlow"
        @restart="restartFlow"
      >
        <template #renameIcon>
          <PrototypeIcon name="rename" data-ghostid-part="rename-icon" />
        </template>
        <template #changePasswordIcon>
          <PrototypeIcon name="key" data-ghostid-part="change-password-icon" />
        </template>
        <template #autoLockIcon>
          <PrototypeIcon name="timer" data-ghostid-part="auto-lock-icon" />
        </template>
        <template #revealSeedIcon>
          <PrototypeIcon name="reveal" data-ghostid-part="reveal-seed-icon" />
        </template>
        <template #actionChevron>
          <PrototypeIcon name="chevron" data-ghostid-part="action-chevron" />
        </template>
        <template #deleteIcon>
          <PrototypeIcon name="trash" data-ghostid-part="delete-icon" />
        </template>
        <template #overviewIcon>
          <PrototypeIcon name="shield" data-ghostid-part="overview-icon" />
        </template>
        <template #lockIcon>
          <PrototypeIcon name="lock" data-ghostid-part="lock-icon" />
        </template>
        <template #revealIcon>
          <PrototypeIcon name="reveal" data-ghostid-part="reveal-icon" />
        </template>
        <template #hideIcon>
          <PrototypeIcon name="hide" :size="14" data-ghostid-part="hide-icon" />
        </template>
      </IdentityFlowHost>
    </template>
  </div>
</template>
