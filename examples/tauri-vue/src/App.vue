<script setup lang="ts">
import {
  GhostIdProvider,
  type GhostIdClientLike,
  type GhostIdFlowFactories,
  type GhostIdUiConfig
} from "@ghostid/vue";
import { computed, markRaw, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { createCameraScanner } from "./camera.js";
import { probeCapabilities } from "./capabilities.js";
import { formatSanitizedEvent } from "./event-log.js";
import {
  createGalleryClient,
  galleryScreens,
  identityFixture,
  secondIdentityFixture,
  VALID_24_WORDS,
  VALID_WORDS
} from "./gallery.js";
import {
  createLiveClient,
  ENDPOINT_PRESETS,
  LiveRuntimeCoordinator,
  type EndpointPresetId,
  type LiveSettings
} from "./live.js";
import LivePanel from "./LivePanel.vue";

type Mode = "gallery" | "live";
type Preview = "desktop" | "mobile";

const mode = ref<Mode>("gallery");
const screenName = ref("Welcome");
const visualState = ref<"normal" | "busy" | "error" | "success">("normal");
const preview = ref<Preview>("desktop");
const seedReveal = ref<"grid" | "sheet" | "one-at-a-time">("grid");
const verification = ref<"type" | "place">("type");
const unlock = ref<"card" | "split" | "focus">("card");
const terminology = ref<"identity" | "wallet" | "profile">("identity");
const theme = ref<"light" | "dark">("light");
const accent = ref<"spruce" | "blue" | "violet" | "rust">("spruce");
const network = ref<"kaspa:mainnet" | "kaspa:testnet-10">("kaspa:testnet-10");
const wordCount = ref<12 | 24>(12);
const autoLock = ref<"5" | "15" | "30" | "never">("15");
const account = ref(0);
const addressIndex = ref(0);
const endpointPreset = ref<EndpointPresetId>("local-direct");
const relayBaseUrl = ref("http://127.0.0.1:8787");
const generation = ref(0);
const eventLog = ref<readonly string[]>([]);
const liveError = ref("");
const livePending = ref(false);
const liveClient = shallowRef<GhostIdClientLike>();
const liveFlowFactories = shallowRef<GhostIdFlowFactories>({});
const galleryClient = shallowRef(createGalleryClient());
const phraseInput = ref<readonly string[]>(VALID_WORDS);
const nameInput = ref("Main identity");
const password = ref("");
const confirmation = ref("");
const currentPassword = ref("");
const linkValue = ref("ghostid://link/v1/ZXhhbXBsZS1wdWJsaWMtZ2FsbGVyeS12YWx1ZQ");
const autoLockValue = ref<
  { mode: "duration"; durationMs: number; resetOnActivity: true } | { mode: "never" } | null
>(null);

const capabilities = probeCapabilities();
const scanner = createCameraScanner();
const liveRuntime = new LiveRuntimeCoordinator();
const selectedEndpoint = computed(() => ENDPOINT_PRESETS[endpointPreset.value]);
const fixtureWords = computed(() => (wordCount.value === 24 ? VALID_24_WORDS : VALID_WORDS));
const activeClient = computed(() =>
  mode.value === "live" ? liveClient.value : galleryClient.value
);
const selectedComponent = computed(() =>
  markRaw(galleryScreens[screenName.value] ?? galleryScreens.Welcome!)
);
const uiConfig = computed<GhostIdUiConfig>(() => ({
  seedReveal: seedReveal.value,
  verification: verification.value,
  unlock: unlock.value,
  terminology: { identity: terminology.value, identities: `${terminology.value}s` },
  scanner
}));

const galleryProps = computed<Record<string, unknown>>(() => {
  const common = {
    busy: visualState.value === "busy",
    error:
      visualState.value === "error"
        ? "A controlled gallery error. Choose another state to continue."
        : undefined,
    step: 2,
    totalSteps: 4
  };
  switch (screenName.value) {
    case "GenerateSeed":
      return { ...common, words: fixtureWords.value };
    case "VerifySeed":
      return {
        ...common,
        modelValue: phraseInput.value.slice(0, wordCount.value),
        wordCount: wordCount.value,
        verify: (words: readonly string[]) => words.join(" ") === fixtureWords.value.join(" "),
        validateWord: (word: string) => fixtureWords.value.includes(word)
      };
    case "RestoreSeed":
      return {
        ...common,
        modelValue: phraseInput.value.slice(0, wordCount.value),
        wordCount: wordCount.value,
        validatePhrase: (words: readonly string[]) =>
          words.join(" ") === fixtureWords.value.join(" "),
        validateWord: (word: string) => fixtureWords.value.includes(word)
      };
    case "NameIdentity":
      return { ...common, modelValue: nameInput.value };
    case "CreatePassword":
      return {
        ...common,
        password: password.value,
        confirmation: confirmation.value
      };
    case "SelectIdentity":
      return { ...common, identities: [identityFixture, secondIdentityFixture] };
    case "EnterPassword":
      return { ...common, identity: identityFixture, modelValue: password.value };
    case "SetupComplete":
      return { ...common, identity: identityFixture };
    case "ShareCode":
      return { ...common, value: linkValue.value, expiresAt: "2026-09-11T18:05:00.000Z" };
    case "ReviewDevice":
      return {
        ...common,
        words: ["valley", "harbor", "cactus", "orbit"],
        peer: {
          name: "Chris's MacBook",
          app: "GhostID workbench",
          context: "dev.ghostid.example.tauri"
        }
      };
    case "ShareResult":
    case "JoinResult":
      return {
        ...common,
        success: visualState.value === "success",
        message:
          visualState.value === "success"
            ? "Durable import acknowledged."
            : "The session ended without importing an identity."
      };
    case "JoinEnterKey":
      return { ...common, modelValue: linkValue.value };
    case "JoinCompareWords":
      return { ...common, words: ["valley", "harbor", "cactus", "orbit"] };
    case "JoinUnlock":
      return { ...common, modelValue: password.value, identityLabel: identityFixture.label };
    case "IdentityHome":
      return { ...common, identity: identityFixture };
    case "RenameIdentity":
      return { ...common, modelValue: nameInput.value };
    case "ChangePassword":
      return {
        ...common,
        currentPassword: currentPassword.value,
        nextPassword: password.value,
        confirmation: confirmation.value
      };
    case "RevealSeed":
      return {
        ...common,
        password: password.value,
        words: visualState.value === "success" ? fixtureWords.value : []
      };
    case "AutoLockSettings":
      return { ...common, modelValue: autoLockValue.value };
    default:
      return common;
  }
});

const galleryListeners: Record<string, (...args: unknown[]) => void> = {
  "update:modelValue": (value) => {
    if (Array.isArray(value))
      phraseInput.value = [...value, ...Array.from({ length: 24 - value.length }, () => "")];
    else if (typeof value === "string") {
      if (screenName.value.includes("Join")) linkValue.value = value;
      else nameInput.value = value;
    }
  },
  "update:password": (value) => {
    password.value = String(value);
  },
  "update:confirmation": (value) => {
    confirmation.value = String(value);
  },
  "update:currentPassword": (value) => {
    currentPassword.value = String(value);
  },
  "update:nextPassword": (value) => {
    password.value = String(value);
  },
  "update:model-value": (value) => record("model-updated", value)
};
for (const event of [
  "continue",
  "back",
  "cancel",
  "complete",
  "retry",
  "choose",
  "select",
  "create",
  "restore",
  "link",
  "verified",
  "unlock",
  "all-identities",
  "forgot-password",
  "begin",
  "copy",
  "approve",
  "deny",
  "confirm",
  "reject",
  "scan-error",
  "rename",
  "change-password",
  "reveal-seed",
  "auto-lock",
  "delete",
  "save",
  "request",
  "hide",
  "done",
  "clear-sensitive"
]) {
  galleryListeners[event] = (...payload) =>
    record(event, payload.length === 1 ? payload[0] : payload);
}

function record(name: string, payload?: unknown) {
  eventLog.value = [formatSanitizedEvent(name, payload), ...eventLog.value].slice(0, 12);
}

function currentLiveSettings(): LiveSettings {
  return {
    network: network.value,
    wordCount: wordCount.value,
    autoLockMs: autoLock.value === "never" ? null : Number(autoLock.value) * 60_000,
    relayBaseUrl: relayBaseUrl.value,
    account: account.value,
    index: addressIndex.value
  };
}

function applyEndpointPreset() {
  const preset = ENDPOINT_PRESETS[endpointPreset.value];
  if (preset.relayBaseUrl) relayBaseUrl.value = preset.relayBaseUrl;
}

function markCustomEndpoint() {
  endpointPreset.value = "custom";
}

async function remount() {
  generation.value += 1;
  const requestedGeneration = generation.value;
  eventLog.value = [];
  phraseInput.value = fixtureWords.value;
  password.value = "";
  confirmation.value = "";
  currentPassword.value = "";
  liveClient.value = undefined;
  liveFlowFactories.value = {};
  liveError.value = "";
  if (mode.value === "gallery") {
    livePending.value = false;
    try {
      await liveRuntime.clear();
    } catch (reason) {
      if (requestedGeneration === generation.value && mode.value === "gallery") {
        liveError.value = reason instanceof Error ? reason.message : String(reason);
      }
      return;
    }
    if (requestedGeneration !== generation.value || mode.value !== "gallery") return;
    galleryClient.value = createGalleryClient();
    return;
  }
  livePending.value = true;
  try {
    const live = await liveRuntime.replace(() => createLiveClient(currentLiveSettings()));
    if (!live || requestedGeneration !== generation.value || mode.value !== "live") return;
    liveClient.value = live.client;
    liveFlowFactories.value = live.flowFactories;
  } catch (reason) {
    if (requestedGeneration === generation.value && mode.value === "live") {
      liveError.value = reason instanceof Error ? reason.message : String(reason);
    }
  } finally {
    if (requestedGeneration === generation.value) livePending.value = false;
  }
}

watch(wordCount, () => {
  phraseInput.value = fixtureWords.value;
});
watch(
  [
    seedReveal,
    verification,
    unlock,
    terminology,
    network,
    wordCount,
    autoLock,
    account,
    addressIndex,
    endpointPreset,
    relayBaseUrl
  ],
  () => void remount()
);
watch(mode, () => void remount(), { immediate: true });
onBeforeUnmount(() => {
  generation.value += 1;
  liveClient.value = undefined;
  liveFlowFactories.value = {};
  void liveRuntime.dispose().catch(() => undefined);
});
</script>

<template>
  <div class="workbench-shell">
    <aside class="workbench-controls" aria-label="Workbench configuration">
      <header>
        <p class="eyebrow">GhostID</p>
        <h1>Tauri + Vue workbench</h1>
        <p>Headless behavior and package integration, without app-specific identity logic.</p>
      </header>

      <fieldset>
        <legend>Mode</legend>
        <label><input v-model="mode" type="radio" value="gallery" /> Gallery</label>
        <label><input v-model="mode" type="radio" value="live" /> Live packages</label>
      </fieldset>

      <template v-if="mode === 'gallery'">
        <label
          >Screen<select v-model="screenName" data-workbench-part="gallery-screen">
            <option v-for="(_, name) in galleryScreens" :key="name" :value="name">
              {{ name }}
            </option>
          </select></label
        >
        <label
          >State<select v-model="visualState">
            <option value="normal">Normal</option>
            <option value="busy">Busy</option>
            <option value="error">Error</option>
            <option value="success">Success</option>
          </select></label
        >
      </template>

      <label
        >Seed reveal<select v-model="seedReveal">
          <option value="grid">Grid</option>
          <option value="sheet">Sheet</option>
          <option value="one-at-a-time">One at a time</option>
        </select></label
      >
      <label
        >Verification<select v-model="verification">
          <option value="type">Type</option>
          <option value="place">Place</option>
        </select></label
      >
      <label
        >Unlock layout<select v-model="unlock">
          <option value="card">Card</option>
          <option value="split">Split</option>
          <option value="focus">Focus</option>
        </select></label
      >
      <label
        >Terminology<select v-model="terminology">
          <option value="identity">Identity</option>
          <option value="wallet">Wallet</option>
          <option value="profile">Profile</option>
        </select></label
      >
      <label
        >Preview<select v-model="preview">
          <option value="desktop">Desktop</option>
          <option value="mobile">Mobile</option>
        </select></label
      >
      <label
        >Theme<select v-model="theme">
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select></label
      >
      <label
        >Accent<select v-model="accent">
          <option value="spruce">Spruce</option>
          <option value="blue">Blue</option>
          <option value="violet">Violet</option>
          <option value="rust">Rust</option>
        </select></label
      >
      <label
        >Network<select v-model="network">
          <option value="kaspa:testnet-10">Kaspa testnet 10</option>
          <option value="kaspa:mainnet">Kaspa mainnet</option>
        </select></label
      >
      <label
        >Words<select v-model="wordCount" data-workbench-part="word-count">
          <option :value="12">12</option>
          <option :value="24">24</option>
        </select></label
      >
      <label
        >Auto-lock<select v-model="autoLock">
          <option value="5">5 minutes</option>
          <option value="15">15 minutes</option>
          <option value="30">30 minutes</option>
          <option value="never">Never</option>
        </select></label
      >
      <details>
        <summary>Paths and endpoints</summary>
        <label>Account<input v-model.number="account" type="number" min="0" /></label>
        <label>Address index<input v-model.number="addressIndex" type="number" min="0" /></label>
        <label
          >Endpoint preset<select
            v-model="endpointPreset"
            data-workbench-part="endpoint-preset"
            @change="applyEndpointPreset"
          >
            <option value="local-direct">Local direct</option>
            <option value="local-forced-turn">Local forced TURN</option>
            <option value="custom">Custom</option>
          </select></label
        >
        <label
          >Relay HTTP base<input
            v-model="relayBaseUrl"
            data-workbench-part="relay-base-url"
            type="url"
            @input="markCustomEndpoint"
        /></label>
        <p data-workbench-part="ice-policy-expectation">
          Expected ICE policy:
          <strong>{{ selectedEndpoint.expectedIceTransportPolicy ?? "relay-provided" }}</strong
          >.
          {{ selectedEndpoint.detail }}
        </p>
        <p>
          Ephemeral TURN credentials are requested from the authenticated relay ICE endpoint; no
          TURN secret is stored in this app.
        </p>
        <p v-if="endpointPreset === 'custom'" data-workbench-part="custom-endpoint-policy">
          Custom endpoints work in the browser workbench. A native build must explicitly add the
          relay's exact HTTPS/WSS origins to its CSP before compilation.
        </p>
      </details>
      <button data-workbench-part="apply-configuration" type="button" @click="remount">
        Apply configuration and remount
      </button>

      <details>
        <summary>Capability diagnostics</summary>
        <ul class="capabilities">
          <li
            v-for="capability in capabilities"
            :key="capability.name"
            :data-supported="capability.supported"
          >
            <strong>{{ capability.supported ? "✓" : "×" }} {{ capability.name }}</strong>
            <span>{{ capability.detail }}</span>
          </li>
        </ul>
      </details>
    </aside>

    <main class="workbench-stage" :data-preview="preview">
      <div
        class="preview-frame"
        :data-ghostid-theme="theme"
        :data-accent="accent === 'spruce' ? undefined : accent"
      >
        <p v-if="livePending" role="status">Initializing real GhostID and Kaspa packages…</p>
        <p v-else-if="liveError" role="alert">{{ liveError }}</p>
        <GhostIdProvider
          v-else-if="activeClient"
          :key="generation"
          :client="activeClient"
          :config="uiConfig"
          :dispose-on-unmount="mode !== 'live'"
          :flow-factories="mode === 'live' ? liveFlowFactories : {}"
        >
          <LivePanel v-if="mode === 'live'" @event="record" />
          <component :is="selectedComponent" v-else v-bind="galleryProps" v-on="galleryListeners" />
        </GhostIdProvider>
      </div>
      <section class="event-log" aria-live="polite">
        <h2>Sanitized event log</h2>
        <p v-if="!eventLog.length">
          Interactions appear here; secret-bearing payloads are never shown.
        </p>
        <ol v-else>
          <li v-for="entry in eventLog" :key="entry">
            <code>{{ entry }}</code>
          </li>
        </ol>
      </section>
    </main>
  </div>
</template>
