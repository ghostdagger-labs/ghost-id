<script setup lang="ts">
import type {
  GhostIdExperienceRequest,
  GhostIdExperienceResult,
  GhostIdSnapshot
} from "@ghostdagger/ghostid-core";
import { useGhostId } from "@ghostdagger/ghostid-vue";
import { Settings, X } from "@lucide/vue";
import { computed, nextTick, onMounted, ref, shallowRef, useId, watch } from "vue";
import BrandedExperience from "./BrandedExperience.vue";

export type LiveIntentName =
  "home" | "identities" | "create" | "restore" | "unlock" | "share" | "join" | "management";
export interface LiveIntent {
  readonly sequence: number;
  readonly name: LiveIntentName;
}
const props = withDefaults(
  defineProps<{
    intent?: LiveIntent | undefined;
    deviceLabel?: string;
    prefillLink?: string;
  }>(),
  { deviceLabel: "This device", prefillLink: "" }
);
const emit = defineEmits<{
  event: [name: string, payload?: unknown];
  "share-link": [value: string];
}>();
const { client, snapshot: runtimeSnapshot } = useGhostId<GhostIdSnapshot>();
const surface = ref<"experience" | "workspace" | "management">("experience");
const request = shallowRef<GhostIdExperienceRequest>({ intent: "access" });
const requestKey = ref(0);
const managementModalId = useId();
const managementModal = ref<HTMLElement>();
const settingsButton = ref<HTMLButtonElement>();
const managementReturnFocus = shallowRef<HTMLElement>();
const selectedIdentity = computed(() => {
  const snapshot = runtimeSnapshot.value;
  const id = snapshot.unlockedIdentityId ?? snapshot.activeIdentityId;
  return snapshot.identities?.find((identity) => identity.id === id);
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
function openExperience(
  next: GhostIdExperienceRequest,
  placement: "experience" | "management" = "experience"
) {
  request.value = next;
  requestKey.value++;
  surface.value = placement;
  emit("event", `${next.intent ?? "access"}-flow-started`, { device: props.deviceLabel });
}
async function leaveExperience() {
  const wasModal = surface.value === "management";
  await nextTick();
  if (runtimeSnapshot.value.unlockedIdentityId) surface.value = "workspace";
  else openExperience({ intent: "access" });
  if (wasModal) {
    await nextTick();
    (managementReturnFocus.value ?? settingsButton.value)?.focus();
    managementReturnFocus.value = undefined;
  }
}
async function completeExperience(result: GhostIdExperienceResult) {
  emit("event", `${result.intent}-flow-exited`, { device: props.deviceLabel });
  if (result.reason === "locked" || result.reason === "deleted") {
    openExperience({ intent: "access" });
    return;
  }
  await leaveExperience();
}
function manageIdentity(id: string, trigger?: EventTarget | null) {
  if (trigger instanceof HTMLElement) managementReturnFocus.value = trigger;
  openExperience(
    { intent: "manage", identityId: id },
    runtimeSnapshot.value.unlockedIdentityId ? "management" : "experience"
  );
}
async function closeManagement() {
  if (surface.value !== "management") return;
  emit("event", "management-modal-closed", { device: props.deviceLabel });
  await leaveExperience();
}
async function toggleManagement(id: string, trigger: EventTarget | null) {
  if (surface.value === "management") await closeManagement();
  else manageIdentity(id, trigger);
}
function shareIdentity(id: string) {
  openExperience({ intent: "share", identityId: id });
}
function showIdentities() {
  openExperience({ intent: "switch" });
}
async function lockNow() {
  await client.vault.lock();
  openExperience({ intent: "access" });
  emit("event", "identity-locked", { device: props.deviceLabel });
}
function forwardShareLink(value: string) {
  emit("share-link", value);
  emit("event", "share-link-copied", { device: props.deviceLabel });
}
function applyIntent(intent: LiveIntent | undefined) {
  if (!intent) return;
  if (intent.name === "home" && runtimeSnapshot.value.unlockedIdentityId) {
    surface.value = "workspace";
    return;
  }
  if (intent.name === "management" && selectedIdentity.value) {
    manageIdentity(selectedIdentity.value.id);
    return;
  }
  const names = {
    home: "access",
    identities: "switch",
    unlock: "access",
    management: "manage",
    create: "create",
    restore: "restore",
    share: "share",
    join: "join"
  } as const;
  const name = names[intent.name];
  openExperience(
    name === "join" ? { intent: name, pairingLink: props.prefillLink } : { intent: name }
  );
}
function handleManagementModalKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    void closeManagement();
    return;
  }
  if (event.key !== "Tab") return;
  const modal = managementModal.value;
  if (!modal) return;
  const focusable = Array.from(
    modal.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((element) => !element.hidden && element.getClientRects().length > 0);
  if (!focusable.length) {
    event.preventDefault();
    modal.focus();
    return;
  }
  const first = focusable[0]!;
  const last = focusable.at(-1)!;
  const active = document.activeElement;
  if (event.shiftKey && (active === first || active === modal || !modal.contains(active))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || active === modal || !modal.contains(active))) {
    event.preventDefault();
    first.focus();
  }
}
watch(
  () => props.intent?.sequence,
  () => applyIntent(props.intent)
);
watch(
  () => props.prefillLink,
  (pairingLink) => {
    if (surface.value === "experience" && pairingLink)
      openExperience({ intent: "join", pairingLink });
  }
);
watch(surface, (next) => {
  if (next === "management") void nextTick(() => managementModal.value?.focus());
});
watch(
  () => runtimeSnapshot.value.unlockedIdentityId,
  (unlocked, previous) => {
    if (surface.value === "workspace" && previous && !unlocked) {
      openExperience({ intent: "access" });
      emit("event", "auto-lock-observed", { device: props.deviceLabel });
    }
  }
);
onMounted(() => applyIntent(props.intent));
</script>

<template>
  <div data-ghostid-part="live-workbench" :data-device="deviceLabel">
    <template v-if="surface !== 'experience' && selectedIdentity">
      <section
        class="ledger-home"
        data-app-screen="authenticated"
        :inert="surface === 'management'"
        :aria-hidden="surface === 'management' ? 'true' : undefined"
      >
        <header class="ledger-home__bar">
          <button
            ref="settingsButton"
            type="button"
            class="ledger-home__preferences"
            aria-label="Manage identity"
            title="Manage identity"
            aria-haspopup="dialog"
            :aria-controls="managementModalId"
            :aria-expanded="surface === 'management'"
            @click="toggleManagement(selectedIdentity.id, $event.currentTarget)"
          >
            <Settings aria-hidden="true" />
          </button>
          <span class="ledger-home__wordmark">Ledger Desk</span>
          <span class="ledger-home__session"><i aria-hidden="true"></i> Identity unlocked</span>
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
              @click="manageIdentity(selectedIdentity.id, $event.currentTarget)"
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

      <Transition name="ledger-modal">
        <div
          v-if="surface === 'management'"
          class="ledger-home__modal-layer"
          @pointerdown.self="closeManagement"
        >
          <section
            :id="managementModalId"
            ref="managementModal"
            class="ledger-home__management-modal"
            role="dialog"
            aria-label="Manage identity"
            aria-modal="true"
            tabindex="-1"
            @keydown="handleManagementModalKeydown"
          >
            <header class="ledger-home__modal-toolbar">
              <strong>Manage identity</strong>
              <button type="button" aria-label="Close manage identity" @click="closeManagement">
                <X aria-hidden="true" />
              </button>
            </header>
            <div class="ledger-home__modal-body">
              <BrandedExperience
                :key="requestKey"
                v-bind="request"
                @complete="completeExperience"
                @cancel="leaveExperience"
                @copy="forwardShareLink"
              />
            </div>
          </section>
        </div>
      </Transition>
    </template>
    <BrandedExperience
      v-else
      :key="requestKey"
      v-bind="request"
      @complete="completeExperience"
      @cancel="leaveExperience"
      @copy="forwardShareLink"
    />
  </div>
</template>
