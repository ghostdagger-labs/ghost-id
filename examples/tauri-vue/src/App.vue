<script setup lang="ts">
import {
  ChooseAction,
  GhostIdProvider,
  Welcome,
  type AutoLockOption,
  type AutoLockPolicyLike,
  type GhostIdClientLike,
  type GhostIdFlowFactories,
  type GhostIdUiConfig
} from "@ghostdagger/ghostid-vue";
import { kaspaContent } from "@ghostdagger/ghostid-kaspa/presentation";
import { orreryTheme } from "@ghostdagger/ghostid-theme-orrery";
import { mergeGhostIdContent } from "@ghostdagger/ghostid-ui-contract";
import {
  OrreryMark,
  OrreryCreateIcon,
  OrreryImportIcon,
  OrreryLinkIcon,
  orreryIconsKey
} from "./orrery-icons.js";
import { ghostTheme } from "@ghostdagger/ghostid-theme-ghost";
import {
  KeyRound as GhostKeyRound,
  Keyboard as GhostKeyboard,
  Smartphone as GhostSmartphone
} from "@lucide/vue";
import {
  computed,
  provide,
  markRaw,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch
} from "vue";
import { createCameraScanner } from "./camera.js";
import { probeCapabilities } from "./capabilities.js";
import { formatSanitizedEvent } from "./event-log.js";
import {
  createGalleryClient,
  galleryScreens,
  identityFixture,
  secondIdentityFixture,
  thirdIdentityFixture,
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
import LivePanel, { type LiveIntent, type LiveIntentName } from "./LivePanel.vue";
import { PrototypeIcon } from "./prototype-icons.js";
import { workbenchQrAdapter } from "./qr.js";
import {
  buildExperienceUrl,
  focusConfigurationWindow,
  openExperienceWindow,
  parseWorkbenchLocation,
  type WorkbenchMode,
  type WorkbenchSettings
} from "./windowing.js";

type Preview = "desktop" | "mobile";

const TERMINOLOGY_PLURALS: Readonly<
  Record<Exclude<WorkbenchSettings["terminology"], "theme">, string>
> = Object.freeze({
  identity: "identities",
  wallet: "wallets",
  profile: "profiles"
});

interface GalleryRailGroup {
  readonly title: string;
  readonly items: readonly { readonly screen: string; readonly label: string }[];
}

const galleryRail: readonly GalleryRailGroup[] = Object.freeze([
  {
    title: "Start",
    items: [
      { screen: "Boot", label: "Boot" },
      { screen: "Welcome", label: "Welcome" },
      { screen: "ChooseAction", label: "Three ways in" }
    ]
  },
  {
    title: "Create",
    items: [
      { screen: "GenerateSeed", label: "Seed phrase" },
      { screen: "BackupPrompt", label: "Backup check" },
      { screen: "VerifySeed", label: "Verify" },
      { screen: "NameIdentity", label: "Name it" },
      { screen: "CreatePassword", label: "Password" },
      { screen: "SetupComplete", label: "Complete" }
    ]
  },
  {
    title: "Restore · Login",
    items: [
      { screen: "RestoreSeed", label: "Type a seed phrase" },
      { screen: "EnterPassword", label: "Unlock last used" },
      { screen: "SelectIdentity", label: "Choose an identity" }
    ]
  },
  {
    title: "Link · sharing device",
    items: [
      { screen: "ShareStart", label: "Cost of linking" },
      { screen: "ShareCode", label: "Show code" },
      { screen: "AwaitingDevice", label: "Awaiting device" },
      { screen: "ReviewDevice", label: "Review + approve" },
      { screen: "Transferring", label: "Transferring" },
      { screen: "ShareResult", label: "Sent" }
    ]
  },
  {
    title: "Link · new device",
    items: [
      { screen: "JoinEnterKey", label: "Scan or paste link" },
      { screen: "JoinConnecting", label: "Connecting" },
      { screen: "JoinCompareWords", label: "Compare words" },
      { screen: "JoinReceiving", label: "Receiving" },
      { screen: "JoinUnlock", label: "Unlock imported" },
      { screen: "JoinResult", label: "Result" }
    ]
  },
  {
    title: "Manage",
    items: [
      { screen: "IdentityHome", label: "Identity home" },
      { screen: "RenameIdentity", label: "Rename" },
      { screen: "ChangePassword", label: "Change password" },
      { screen: "RevealSeedGate", label: "Reveal seed · gate" },
      { screen: "RevealSeedShown", label: "Reveal seed · shown" },
      { screen: "AutoLockSettings", label: "Auto-lock" }
    ]
  },
  {
    title: "Edges",
    items: [
      { screen: "CorruptKeystore", label: "Corrupt keystore" },
      { screen: "LinkTimeout", label: "Link timed out" }
    ]
  }
]);

const prototypeAutoLockOptions: readonly AutoLockOption[] = Object.freeze([
  Object.freeze({
    label: "After 5 minutes",
    description: "Tightest. Good on a shared or portable machine.",
    policy: Object.freeze({ mode: "duration", durationMs: 300_000, resetOnActivity: true })
  }),
  Object.freeze({
    label: "After 15 minutes",
    description: "A balance most people are happy with.",
    policy: Object.freeze({ mode: "duration", durationMs: 900_000, resetOnActivity: true })
  }),
  Object.freeze({
    label: "After 30 minutes",
    description: "Fewer interruptions during long sessions.",
    policy: Object.freeze({ mode: "duration", durationMs: 1_800_000, resetOnActivity: true })
  }),
  Object.freeze({
    label: "Never, until I quit",
    description: "Only sensible on a machine nobody else touches.",
    policy: Object.freeze({ mode: "never" })
  })
]);

const initialLocation = parseWorkbenchLocation(window.location.search);
const appRoute = initialLocation.surface === "configuration" ? "root" : "experience";
const initialSettings = initialLocation.settings;
const mode = ref<WorkbenchMode>(initialSettings.mode);
const screenName = ref(initialSettings.screenName);
const visualState = ref<"normal" | "busy" | "error" | "success">(initialSettings.visualState);
const preview = ref<Preview>(initialSettings.preview);
const seedReveal = ref<"grid" | "sheet" | "one-at-a-time">(initialSettings.seedReveal);
const verification = ref<"type" | "place">(initialSettings.verification);
const unlock = ref<"card" | "split" | "focus">(initialSettings.unlock);
const terminology = ref<WorkbenchSettings["terminology"]>(initialSettings.terminology);
const showPresentationControls = ref(false);
const themeName = ref(initialSettings.themeName);
const selectedTheme = computed(() => (themeName.value === "orrery" ? orreryTheme : ghostTheme));
const useOrrery = computed(() => themeName.value === "orrery");
provide(orreryIconsKey, useOrrery);
const KeyRound = computed(() => (useOrrery.value ? OrreryCreateIcon : GhostKeyRound));
const Keyboard = computed(() => (useOrrery.value ? OrreryImportIcon : GhostKeyboard));
const Smartphone = computed(() => (useOrrery.value ? OrreryLinkIcon : GhostSmartphone));
const theme = ref<"light" | "dark">(initialSettings.theme);
const accent = ref<"spruce" | "teal" | "indigo" | "plum">(initialSettings.accent);
const network = ref<"kaspa:mainnet" | "kaspa:testnet-10">(initialSettings.network);
const wordCount = ref<12 | 24>(initialSettings.wordCount);
const autoLock = ref<"5" | "15" | "30" | "never">(initialSettings.autoLock);
const account = ref(initialSettings.account);
const addressIndex = ref(initialSettings.addressIndex);
const endpointPreset = ref<EndpointPresetId>(initialSettings.endpointPreset);
const relayBaseUrl = ref(initialSettings.relayBaseUrl);
const generation = ref(0);
const eventLog = ref<readonly string[]>([]);
const liveError = ref("");
const livePending = ref(false);
const liveClient = shallowRef<GhostIdClientLike>();
const liveFlowFactories = shallowRef<GhostIdFlowFactories>({});
const companionClient = shallowRef<GhostIdClientLike>();
const companionFlowFactories = shallowRef<GhostIdFlowFactories>({});
const windowLaunchPending = ref(false);
const windowLaunchError = ref("");
const windowLaunchState = ref<"idle" | "opening" | "opened" | "error">("idle");
const galleryClient = shallowRef(createGalleryClient());
const phraseInput = ref<readonly string[]>(VALID_WORDS);
const nameInput = ref("Main Identity");
const password = ref("");
const confirmation = ref("");
const currentPassword = ref("");
const linkValue = ref("ghostid://link/v1/ZXhhbXBsZS1wdWJsaWMtZ2FsbGVyeS12YWx1ZQ");
const transferredLink = ref("");
const autoLockValue = ref<
  { mode: "duration"; durationMs: number; resetOnActivity: true } | { mode: "never" } | null
>(null);
const primaryIntent = shallowRef<LiveIntent>();
const companionIntent = shallowRef<LiveIntent>();
let intentSequence = 0;

const capabilities = probeCapabilities();
const scanner = createCameraScanner();
const liveRuntime = new LiveRuntimeCoordinator();
const companionRuntime = new LiveRuntimeCoordinator();
const selectedEndpoint = computed(() => ENDPOINT_PRESETS[endpointPreset.value]);
const effectiveAutoLockPolicy = computed<AutoLockPolicyLike>(() =>
  autoLock.value === "never"
    ? { mode: "never" }
    : {
        mode: "duration",
        durationMs: Number(autoLock.value) * 60_000,
        resetOnActivity: true
      }
);
const fixtureWords = computed(() => (wordCount.value === 24 ? VALID_24_WORDS : VALID_WORDS));
const selectedComponent = computed(() =>
  markRaw(galleryScreens[screenName.value] ?? galleryScreens.Welcome!)
);
const galleryProgress = Object.freeze({
  GenerateSeed: { step: 1, totalSteps: 5, stepLabel: "Step 1 of 5 · Your seed phrase" },
  BackupPrompt: { step: 2, totalSteps: 5, stepLabel: "Step 2 of 5 · Backup check" },
  VerifySeed: { step: 3, totalSteps: 5, stepLabel: "Step 3 of 5 · Verify" },
  NameIdentity: { step: 4, totalSteps: 5, stepLabel: "Step 4 of 5 · Name it" },
  CreatePassword: { step: 5, totalSteps: 5, stepLabel: "Step 5 of 5 · Password" },
  ShareStart: { step: 1, totalSteps: 4, stepLabel: "Sharing device · step 1 of 4" },
  ShareCode: { step: 2, totalSteps: 4, stepLabel: "Sharing device · step 2 of 4" },
  ReviewDevice: {
    step: 3,
    totalSteps: 4,
    stepLabel: "Sharing device · step 3 of 4 · Stop and check"
  },
  JoinEnterKey: { step: 1, totalSteps: 4, stepLabel: "New device · step 1 of 4" },
  JoinCompareWords: {
    step: 2,
    totalSteps: 4,
    stepLabel: "New device · step 2 of 4 · Stop and check"
  },
  JoinUnlock: { step: 4, totalSteps: 4, stepLabel: "New device · step 4 of 4" }
} satisfies Readonly<
  Record<string, { readonly step: number; readonly totalSteps: number; readonly stepLabel: string }>
>);
const uiConfig = computed<GhostIdUiConfig>(() => ({
  seedReveal: seedReveal.value,
  verification: verification.value,
  unlock: unlock.value,
  ...(terminology.value === "theme"
    ? {}
    : {
        terminology: {
          identity: terminology.value,
          identities: TERMINOLOGY_PLURALS[terminology.value]
        }
      }),
  autoLockOptions: prototypeAutoLockOptions,
  qr: workbenchQrAdapter,
  scanner
}));

const presentation = computed(() =>
  mergeGhostIdContent([selectedTheme.value.content, kaspaContent.content, uiConfig.value])
);
const rawGalleryProps = computed<Record<string, unknown>>(() => {
  const common = {
    busy: visualState.value === "busy",
    error:
      visualState.value === "error"
        ? "A controlled gallery error. Choose another state to continue."
        : undefined,
    ...(galleryProgress[screenName.value as keyof typeof galleryProgress] ?? {})
  };
  if (useOrrery.value && "stepLabel" in common && typeof common.stepLabel === "string") {
    common.stepLabel = common.stepLabel
      .replace("Your seed phrase", "Recovery phrase")
      .replace("Stop and check", "Compare words");
  }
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
      return { ...common, password: password.value, confirmation: confirmation.value };
    case "SelectIdentity":
      return {
        ...common,
        identities: [identityFixture, secondIdentityFixture, thirdIdentityFixture]
      };
    case "EnterPassword":
      return {
        ...common,
        identity: identityFixture,
        identities: [identityFixture, secondIdentityFixture, thirdIdentityFixture],
        modelValue: password.value
      };
    case "SetupComplete":
      return { ...common, identity: identityFixture };
    case "ShareCode":
      return { ...common, value: linkValue.value, remainingSeconds: 272 };
    case "AwaitingDevice":
      return { ...common, remainingSeconds: 272 };
    case "ReviewDevice":
      return {
        ...common,
        words: ["valley", "harbor", "cactus", "orbit"],
        peer: {
          name: "Maria's iPhone 15",
          app: "Ledger Desk 0.4.2"
        },
        receives: `${identityFixture.label} — full copy`
      };
    case "Transferring":
      return {
        ...common,
        progress: 64,
        progressLabel: "Sending encrypted identity",
        title: "Sending encrypted bytes…"
      };
    case "JoinConnecting":
      return {
        ...common,
        progress: 64,
        progressLabel: "Connecting",
        title: "Verifying the pairing keys…"
      };
    case "JoinReceiving":
      return {
        ...common,
        progress: 64,
        progressLabel: "Receiving",
        title: "Validating the locked keystore…"
      };
    case "ShareResult": {
      const success = visualState.value !== "error";
      return {
        ...common,
        success,
        state: success ? "success" : "error",
        deviceName: "Maria's iPhone 15",
        identityLabel: identityFixture.label
      };
    }
    case "JoinResult":
      return {
        ...common,
        success: visualState.value === "success",
        state: visualState.value === "success" ? "success" : "denied",
        identityLabel: identityFixture.label
      };
    case "LinkTimeout":
      return { ...common, success: false, state: "timeout" };
    case "JoinEnterKey":
      return { ...common, modelValue: linkValue.value };
    case "JoinCompareWords":
      return {
        ...common,
        words: ["valley", "harbor", "cactus", "orbit"],
        awaitingApproval: visualState.value === "busy"
      };
    case "JoinUnlock":
      return { ...common, modelValue: password.value, identityLabel: identityFixture.label };
    case "IdentityHome":
      return {
        ...common,
        identity: { ...identityFixture, locked: false },
        effectivePolicy: { mode: "duration", durationMs: 900_000, resetOnActivity: true }
      };
    case "RenameIdentity":
      return { ...common, modelValue: nameInput.value };
    case "ChangePassword":
      return {
        ...common,
        currentPassword: currentPassword.value,
        nextPassword: password.value,
        confirmation: confirmation.value
      };
    case "RevealSeedGate":
      return {
        ...common,
        password: password.value,
        words: []
      };
    case "RevealSeedShown":
      return {
        ...common,
        password: "",
        words: fixtureWords.value,
        identityLabel: identityFixture.label,
        // Gallery fixtures stay fixed while accessibility and screenshot checks run.
        remainingSeconds: 60
      };
    case "AutoLockSettings":
      return {
        ...common,
        modelValue: autoLockValue.value,
        effectivePolicy: effectiveAutoLockPolicy.value
      };
    default:
      return common;
  }
});

const galleryProps = computed(() => {
  const props = { ...rawGalleryProps.value };
  if (useOrrery.value) {
    delete props.title;
    delete props.progressLabel;
  }
  return props;
});

const galleryListeners: Record<string, (...args: unknown[]) => void> = {
  "update:wordCount": (value) => {
    if (value === 12 || value === 24) wordCount.value = value;
  },
  "update:modelValue": (value) => {
    if (Array.isArray(value))
      phraseInput.value = [...value, ...Array.from({ length: 24 - value.length }, () => "")];
    else if (typeof value === "string") {
      if (screenName.value === "JoinEnterKey") linkValue.value = value;
      else if (["EnterPassword", "JoinUnlock"].includes(screenName.value)) password.value = value;
      else nameInput.value = value;
    } else if (
      screenName.value === "AutoLockSettings" &&
      (value === null || typeof value === "object")
    ) {
      autoLockValue.value = value as typeof autoLockValue.value;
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

function currentLiveSettings(storageScope?: string, deviceName?: string): LiveSettings {
  return {
    network: network.value,
    wordCount: wordCount.value,
    autoLockMs: autoLock.value === "never" ? null : Number(autoLock.value) * 60_000,
    relayBaseUrl: relayBaseUrl.value,
    account: account.value,
    index: addressIndex.value,
    ...(storageScope ? { storageScope } : {}),
    ...(deviceName ? { deviceName } : {})
  };
}

function applyEndpointPreset() {
  const preset = ENDPOINT_PRESETS[endpointPreset.value];
  if (preset.relayBaseUrl) relayBaseUrl.value = preset.relayBaseUrl;
}

function markCustomEndpoint() {
  endpointPreset.value = "custom";
}

function requestFlow(target: "primary" | "companion", name: LiveIntentName) {
  const intent = { sequence: ++intentSequence, name } as const;
  if (target === "primary") primaryIntent.value = intent;
  else companionIntent.value = intent;
}

function captureShareLink(value: string) {
  transferredLink.value = value;
  record("pairing-link-ready");
}

function currentWorkbenchSettings(): WorkbenchSettings {
  return {
    mode: mode.value,
    preview: preview.value,
    seedReveal: seedReveal.value,
    verification: verification.value,
    unlock: unlock.value,
    terminology: terminology.value,
    themeName: themeName.value,
    theme: theme.value,
    accent: accent.value,
    network: network.value,
    wordCount: wordCount.value,
    autoLock: autoLock.value,
    account: account.value,
    addressIndex: addressIndex.value,
    endpointPreset: endpointPreset.value,
    relayBaseUrl: relayBaseUrl.value,
    screenName: screenName.value,
    visualState: visualState.value
  };
}

const experienceUrl = computed(() => buildExperienceUrl(currentWorkbenchSettings()).href);

async function launchExperience() {
  windowLaunchPending.value = true;
  windowLaunchError.value = "";
  windowLaunchState.value = "opening";
  try {
    await openExperienceWindow(currentWorkbenchSettings());
    windowLaunchState.value = "opened";
  } catch (reason) {
    windowLaunchError.value = reason instanceof Error ? reason.message : String(reason);
    windowLaunchState.value = "error";
  } finally {
    windowLaunchPending.value = false;
  }
}

function handlePreferencesShortcut(event: KeyboardEvent) {
  if (appRoute === "experience" && event.altKey && event.code === "KeyT") {
    event.preventDefault();
    showPresentationControls.value = !showPresentationControls.value;
    return;
  }
  if (appRoute !== "experience" || (!event.metaKey && !event.ctrlKey) || event.key !== ",") return;
  event.preventDefault();
  void focusConfigurationWindow();
}

async function remount() {
  generation.value += 1;
  const requestedGeneration = generation.value;
  // Let the outgoing screen run its sensitive-data cleanup before seeding the
  // deterministic fixture state used by the newly mounted gallery/provider.
  await nextTick();
  if (requestedGeneration !== generation.value) return;
  eventLog.value = [];
  transferredLink.value = "";
  phraseInput.value = fixtureWords.value;
  password.value = "";
  confirmation.value = "";
  currentPassword.value = "";
  liveClient.value = undefined;
  liveFlowFactories.value = {};
  companionClient.value = undefined;
  companionFlowFactories.value = {};
  liveError.value = "";
  livePending.value = true;

  try {
    if (mode.value === "gallery") {
      await Promise.all([liveRuntime.clear(), companionRuntime.clear()]);
      if (requestedGeneration !== generation.value || mode.value !== "gallery") return;
      galleryClient.value = createGalleryClient();
      return;
    }

    if (mode.value === "live") {
      await companionRuntime.clear();
      const live = await liveRuntime.replace(() => createLiveClient(currentLiveSettings()));
      if (!live || requestedGeneration !== generation.value || mode.value !== "live") return;
      liveClient.value = live.client;
      liveFlowFactories.value = live.flowFactories;
      return;
    }

    const [primary, companion] = await Promise.all([
      liveRuntime.replace(() =>
        createLiveClient(currentLiveSettings("device-a", "Workbench device A"))
      ),
      companionRuntime.replace(() =>
        createLiveClient(currentLiveSettings("device-b", "Workbench device B"))
      )
    ]);
    if (
      !primary ||
      !companion ||
      requestedGeneration !== generation.value ||
      mode.value !== "pairing"
    )
      return;
    liveClient.value = primary.client;
    liveFlowFactories.value = primary.flowFactories;
    companionClient.value = companion.client;
    companionFlowFactories.value = companion.flowFactories;
  } catch (reason) {
    if (requestedGeneration === generation.value) {
      await Promise.allSettled([liveRuntime.clear(), companionRuntime.clear()]);
    }
    if (requestedGeneration === generation.value) {
      liveError.value = reason instanceof Error ? reason.message : String(reason);
    }
  } finally {
    if (requestedGeneration === generation.value) livePending.value = false;
  }
}

watch([themeName, theme, accent, terminology], () => {
  if (appRoute === "experience") history.replaceState(null, "", experienceUrl.value);
});
watch(wordCount, () => {
  phraseInput.value = fixtureWords.value;
});
onMounted(() => {
  document.title =
    appRoute === "root"
      ? "GhostID Workbench Configuration"
      : mode.value === "live"
        ? "Ledger Desk"
        : mode.value === "pairing"
          ? "GhostID Pairing Lab"
          : "GhostID Component Gallery";
  if (appRoute === "experience") void remount();
  window.addEventListener("keydown", handlePreferencesShortcut);
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", handlePreferencesShortcut);
  generation.value += 1;
  liveClient.value = undefined;
  companionClient.value = undefined;
  void Promise.all([liveRuntime.dispose(), companionRuntime.dispose()]).catch(() => undefined);
});
</script>

<template>
  <div
    class="workbench-shell"
    :data-shell-theme="theme"
    :data-shell-accent="accent"
    :data-route="appRoute"
  >
    <section
      v-if="showPresentationControls"
      class="presentation-controls"
      aria-label="Preview appearance"
    >
      <label
        >Theme<select v-model="themeName">
          <option value="ghost">Ghost</option>
          <option value="orrery">Orrery</option>
        </select></label
      >
      <label
        >Appearance<select v-model="theme">
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select></label
      >
      <button type="button" @click="showPresentationControls = false">
        Close appearance controls
      </button>
    </section>
    <aside class="workbench-controls" aria-label="Workbench configuration">
      <header class="workbench-brand">
        <span class="workbench-brand__mark" aria-hidden="true">G</span>
        <div class="workbench-brand__copy">
          <p>GhostID package workbench</p>
          <h1>Configure Ledger Desk</h1>
          <span
            >Exercise the real packages under the conditions your app will use. Press Alt+T in a
            preview to switch appearance without restarting.</span
          >
        </div>
        <span class="workbench-brand__tag">Workbench</span>
      </header>

      <fieldset class="segment-group segment-group--workspace">
        <legend>Experience</legend>
        <div class="segmented">
          <label
            ><input v-model="mode" type="radio" value="live" /><span>Live packages</span></label
          >
          <label
            ><input v-model="mode" type="radio" value="pairing" /><span>Pairing lab</span></label
          >
          <label><input v-model="mode" type="radio" value="gallery" /><span>Gallery</span></label>
        </div>
      </fieldset>

      <fieldset class="segment-group">
        <legend>Theme</legend>
        <div class="segmented">
          <label><input v-model="themeName" type="radio" value="ghost" /><span>Ghost</span></label>
          <label
            ><input v-model="themeName" type="radio" value="orrery" /><span>Orrery</span></label
          >
        </div>
      </fieldset>
      <fieldset class="segment-group">
        <legend>Appearance</legend>
        <div class="segmented">
          <label><input v-model="theme" type="radio" value="light" /><span>Light</span></label>
          <label><input v-model="theme" type="radio" value="dark" /><span>Dark</span></label>
        </div>
      </fieldset>
      <fieldset v-if="!useOrrery" class="segment-group">
        <legend>Accent</legend>
        <div class="segmented segmented--four">
          <label><input v-model="accent" type="radio" value="spruce" /><span>Spruce</span></label>
          <label><input v-model="accent" type="radio" value="teal" /><span>Teal</span></label>
          <label><input v-model="accent" type="radio" value="indigo" /><span>Indigo</span></label>
          <label><input v-model="accent" type="radio" value="plum" /><span>Plum</span></label>
        </div>
      </fieldset>
      <fieldset class="segment-group">
        <legend>Window</legend>
        <div class="segmented">
          <label
            ><input v-model="preview" type="radio" value="desktop" /><span>Desktop</span></label
          >
          <label><input v-model="preview" type="radio" value="mobile" /><span>Mobile</span></label>
        </div>
      </fieldset>
      <fieldset class="segment-group">
        <legend>Seed reveal</legend>
        <div class="segmented">
          <label><input v-model="seedReveal" type="radio" value="grid" /><span>Grid</span></label>
          <label><input v-model="seedReveal" type="radio" value="sheet" /><span>Sheet</span></label>
          <label
            ><input v-model="seedReveal" type="radio" value="one-at-a-time" /><span
              >One word</span
            ></label
          >
        </div>
      </fieldset>
      <fieldset class="segment-group">
        <legend>Verification</legend>
        <div class="segmented">
          <label><input v-model="verification" type="radio" value="type" /><span>Type</span></label>
          <label
            ><input v-model="verification" type="radio" value="place" /><span>Place</span></label
          >
        </div>
      </fieldset>
      <fieldset class="segment-group">
        <legend>Unlock landing</legend>
        <div class="segmented">
          <label><input v-model="unlock" type="radio" value="card" /><span>Card</span></label>
          <label><input v-model="unlock" type="radio" value="split" /><span>Split</span></label>
          <label><input v-model="unlock" type="radio" value="focus" /><span>Focus</span></label>
        </div>
      </fieldset>

      <div class="workbench-divider"></div>

      <template v-if="mode === 'gallery'">
        <label class="gallery-select">
          Screen
          <select v-model="screenName" data-workbench-part="gallery-screen">
            <option v-for="(_, name) in galleryScreens" :key="name" :value="name">
              {{ name }}
            </option>
          </select>
        </label>
        <label class="gallery-select">
          State
          <select v-model="visualState" data-workbench-part="gallery-state">
            <option value="normal">Normal</option>
            <option value="busy">Busy</option>
            <option value="error">Error</option>
            <option value="success">Success</option>
          </select>
        </label>
        <nav class="screen-rail" aria-label="Component gallery screens">
          <section v-for="group in galleryRail" :key="group.title">
            <h2>{{ group.title }}</h2>
            <button
              v-for="(item, index) in group.items"
              :key="item.screen"
              type="button"
              :aria-current="screenName === item.screen ? 'page' : undefined"
              @click="screenName = item.screen"
            >
              <span>{{ index + 1 }}</span
              >{{ item.label }}
            </button>
          </section>
        </nav>
      </template>

      <nav
        v-else-if="appRoute === 'experience'"
        class="screen-rail"
        aria-label="Real package flows"
      >
        <section>
          <h2>{{ mode === "pairing" ? "Device A · sharing" : "Application" }}</h2>
          <button type="button" @click="requestFlow('primary', 'home')">
            <span>1</span>App home
          </button>
          <button type="button" @click="requestFlow('primary', 'create')">
            <span>2</span>Create identity
          </button>
          <button type="button" @click="requestFlow('primary', 'restore')">
            <span>3</span>Restore identity
          </button>
          <button type="button" @click="requestFlow('primary', 'identities')">
            <span>4</span>Switch identity
          </button>
          <button type="button" @click="requestFlow('primary', 'share')">
            <span>5</span>Share identity
          </button>
          <button type="button" @click="requestFlow('primary', 'management')">
            <span>6</span>Manage identity
          </button>
        </section>
        <section v-if="mode === 'pairing'">
          <h2>Device B · joining</h2>
          <button type="button" @click="requestFlow('companion', 'home')">
            <span>1</span>App home
          </button>
          <button type="button" @click="requestFlow('companion', 'join')">
            <span>2</span>Receive identity
          </button>
          <p class="pairing-link-status" :data-ready="Boolean(transferredLink)">
            {{
              transferredLink
                ? "Share link is ready and prefilled on device B."
                : "Copy the link on device A to hand it to device B."
            }}
          </p>
        </section>
      </nav>

      <details class="workbench-details">
        <summary>App configuration</summary>
        <label
          >Terminology<select v-model="terminology">
            <option value="theme">Theme default</option>
            <option value="identity">Identity</option>
            <option value="wallet">Wallet</option>
            <option value="profile">Profile</option>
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
        <p v-if="endpointPreset === 'custom'" data-workbench-part="custom-endpoint-policy">
          Native builds must add the relay's exact HTTPS/WSS origins to CSP before compilation.
        </p>
      </details>

      <button
        data-workbench-part="apply-configuration"
        type="button"
        :data-launch-url="experienceUrl"
        :data-launch-state="windowLaunchState"
        :disabled="windowLaunchPending"
        @click="launchExperience"
      >
        {{
          windowLaunchPending
            ? "Opening…"
            : mode === "live"
              ? "Open Ledger Desk"
              : mode === "pairing"
                ? "Open pairing lab"
                : "Open gallery"
        }}
      </button>
      <p v-if="windowLaunchError" class="window-launch-error" role="alert">
        {{ windowLaunchError }}
      </p>

      <details class="workbench-details">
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

      <details
        v-if="appRoute === 'experience'"
        class="workbench-details event-log"
        :open="Boolean(eventLog.length)"
      >
        <summary>Sanitized event log</summary>
        <p v-if="!eventLog.length">Interactions appear here; secret payloads are never shown.</p>
        <ol v-else>
          <li v-for="entry in eventLog" :key="entry">
            <code>{{ entry }}</code>
          </li>
        </ol>
      </details>
    </aside>

    <main
      v-if="appRoute === 'experience'"
      class="workbench-stage"
      :data-preview="preview"
      :data-mode="mode"
    >
      <p v-if="livePending" class="runtime-status" role="status">
        Initializing real GhostID, Argon2, and Kaspa packages…
      </p>
      <p v-else-if="liveError" class="runtime-status runtime-status--error" role="alert">
        {{ liveError }}
      </p>

      <div
        v-else-if="mode !== 'pairing'"
        class="preview-frame"
        :data-ghostid-theme="themeName"
        :data-ghostid-color-scheme="theme"
        :data-ghostid-accent="useOrrery || accent === 'spruce' ? undefined : accent"
      >
        <div class="preview-viewport">
          <GhostIdProvider
            v-if="mode === 'live' && liveClient"
            :key="generation"
            :client="liveClient"
            :config="uiConfig"
            :theme="selectedTheme"
            :content="kaspaContent"
            :color-scheme="theme"
            :data-ghostid-accent="useOrrery || accent === 'spruce' ? undefined : accent"
            :dispose-on-unmount="false"
            :flow-factories="liveFlowFactories"
          >
            <LivePanel
              :intent="primaryIntent"
              device-label="This device"
              @event="record"
              @share-link="captureShareLink"
            />
          </GhostIdProvider>
          <GhostIdProvider
            v-else-if="mode === 'gallery'"
            :key="generation"
            :client="galleryClient"
            :config="uiConfig"
            :theme="selectedTheme"
            :content="kaspaContent"
            :color-scheme="theme"
            :data-ghostid-accent="useOrrery || accent === 'spruce' ? undefined : accent"
          >
            <Welcome v-if="screenName === 'Welcome'" v-bind="galleryProps">
              <template v-if="useOrrery" #mark><OrreryMark /></template>
              <template #actions>
                <button
                  type="button"
                  data-ghostid-part="continue-button"
                  data-intent="primary"
                  @click="screenName = 'ChooseAction'"
                >
                  {{ presentation.copy.strings.welcomeContinue }}
                </button>
                <button
                  type="button"
                  data-ghostid-part="link-existing-button"
                  data-intent="quiet"
                  @click="screenName = 'JoinEnterKey'"
                >
                  {{
                    useOrrery
                      ? `Link an existing ${presentation.terminology.identity}`
                      : "I already have an identity on another device"
                  }}
                </button>
              </template>
            </Welcome>
            <ChooseAction
              v-else-if="screenName === 'ChooseAction'"
              v-bind="galleryProps"
              v-on="galleryListeners"
            >
              <template #createIcon><KeyRound /></template>
              <template #restoreIcon><Keyboard /></template>
              <template #linkIcon><Smartphone /></template>
            </ChooseAction>
            <component :is="selectedComponent" v-else v-bind="galleryProps" v-on="galleryListeners">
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
              <template #lossIcon>
                <PrototypeIcon name="warning" data-ghostid-part="notice-icon" />
              </template>
              <template #exposureIcon>
                <PrototypeIcon name="hide" data-ghostid-part="notice-icon" />
              </template>
              <template #passwordIcon>
                <PrototypeIcon name="key" data-ghostid-part="notice-icon" />
              </template>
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
              <template #scanIcon="scope">
                <PrototypeIcon
                  name="scan"
                  :size="30"
                  data-ghostid-part="scan-icon"
                  :data-state="scope?.scanning ? 'active' : 'idle'"
                />
              </template>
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
              <template #revealIcon="scope">
                <PrototypeIcon
                  :name="scope?.revealed ? 'hide' : 'reveal'"
                  data-ghostid-part="reveal-icon"
                />
              </template>
              <template #hideIcon>
                <PrototypeIcon name="hide" :size="14" data-ghostid-part="hide-icon" />
              </template>
            </component>
          </GhostIdProvider>
        </div>
      </div>

      <section v-else class="pairing-stage" aria-label="Two isolated real devices">
        <article
          v-for="device in ['primary', 'companion'] as const"
          :key="device"
          class="device-preview"
          :data-ghostid-theme="themeName"
          :data-ghostid-color-scheme="theme"
          :data-ghostid-accent="useOrrery || accent === 'spruce' ? undefined : accent"
        >
          <header>{{ device === "primary" ? "Device A · sharing" : "Device B · joining" }}</header>
          <div class="preview-frame preview-frame--device">
            <div class="preview-viewport">
              <GhostIdProvider
                v-if="device === 'primary' && liveClient"
                :key="`a:${generation}`"
                :client="liveClient"
                :config="uiConfig"
                :theme="selectedTheme"
                :content="kaspaContent"
                :color-scheme="theme"
                :data-ghostid-accent="useOrrery || accent === 'spruce' ? undefined : accent"
                :dispose-on-unmount="false"
                :flow-factories="liveFlowFactories"
              >
                <LivePanel
                  :intent="primaryIntent"
                  device-label="Device A"
                  @event="record"
                  @share-link="captureShareLink"
                />
              </GhostIdProvider>
              <GhostIdProvider
                v-else-if="device === 'companion' && companionClient"
                :key="`b:${generation}`"
                :client="companionClient"
                :config="uiConfig"
                :theme="selectedTheme"
                :content="kaspaContent"
                :color-scheme="theme"
                :data-ghostid-accent="useOrrery || accent === 'spruce' ? undefined : accent"
                :dispose-on-unmount="false"
                :flow-factories="companionFlowFactories"
              >
                <LivePanel
                  :intent="companionIntent"
                  device-label="Device B"
                  :prefill-link="transferredLink"
                  @event="record"
                />
              </GhostIdProvider>
            </div>
          </div>
        </article>
      </section>
    </main>
  </div>
</template>
