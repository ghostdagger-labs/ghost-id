# @ghostdagger/ghostid-vue

Headless Vue 3 bindings for GhostID. The package owns provider-scoped flow subscriptions, semantic structure, accessibility wiring, security gates, and stable `data-ghostid-part` / state attributes. It ships no CSS.

Pass a `GhostIdClient` to `GhostIdProvider`. Behavioral choices (`seedReveal`, `verification`, `unlock`, auto-lock choices, QR, and scanner adapters) resolve once per provider. Theme, content, copy, terminology, template values, and color scheme update reactively without replacing the client or current flow. Remount the provider only when changing behavior.

## Standard integration

Install `@ghostdagger/ghostid-core @ghostdagger/ghostid-kaspa @ghostdagger/ghostid-vue @ghostdagger/ghostid-theme-ghost vue` using Vue 3.5.42 or newer within Vue 3. Create the real client in `identity.ts` using the [core setup](../core/README.md), then mount this component in your application:

```vue
<script setup lang="ts">
import { ref } from "vue";
import { GhostIdProvider, GhostIdExperience } from "@ghostdagger/ghostid-vue";
import type { GhostIdExperienceResult } from "@ghostdagger/ghostid-core";
import { ghostTheme } from "@ghostdagger/ghostid-theme-ghost";
import { kaspaContent } from "@ghostdagger/ghostid-kaspa/presentation";
import "@ghostdagger/ghostid-theme-ghost/theme.css";
import { client } from "./identity";

const open = ref(true);
const identityId = ref<string>();
function complete(result: GhostIdExperienceResult) {
  identityId.value = result.identityId;
  open.value = false;
}
</script>

<template>
  <GhostIdProvider :client="client" :theme="ghostTheme" :content="kaspaContent">
    <GhostIdExperience v-if="open" intent="access" @complete="complete" @cancel="open = false" />
    <p v-else>Application workspace: {{ identityId }}</p>
  </GhostIdProvider>
</template>
```

Use the experience in a route component for full-page access, or inside an app-owned dialog for `manage`, `switch`, or `share`. The application owns router calls, modal placement, Escape/backdrop handling, focus trapping/restoration, and application pages. GhostID owns identity-screen transitions. Closing a dialog unmounts the experience silently; it does not dispose or lock the client. Keep the provider above surfaces that reopen. The provider disposes its client on unmount by default; use `:dispose-on-unmount="false"` when another application owner disposes it.

The props are `intent` (default `access`), `identityId` (access/manage/share), and `pairingLink` (join). Requests are fixed for a mounted instance. Change a Vue `:key` or unmount/remount to start a new request. A pairing link only prefills the editable field; the user still chooses Connect.

`complete` emits the original intent, identity ID, and completion reason. `cancel` emits the intent and cancellation reason. `error` reports coordinator/initialization failures; field validation remains in the existing screens. `copy` forwards the user-requested sharing-link handoff for applications such as Pairing Lab. Never log that link. See the [core intent/outcome contract](../core/README.md#coordinated-journeys). Creation, restoration, and pairing retain success screens until acknowledged. Unlock needs no result screen. Management's Link device action resumes after unlock and returns to management on completion/cancellation.

There is one active experience per client. A second surface reports `EXPERIENCE_BUSY` without disturbing the first. Retryable error surfaces hold the lease until retry, cancellation, or unmount. Two clients support two independent panes. Linking controls use `client.capabilities.linking`; standalone acquisition/selection/unlock screens retain their backward-compatible `linkingAvailable=true` default.

## Custom markup and standalone flows

`useGhostIdExperience(request)` starts on mount and disposes on scope teardown. It returns typed readonly `state` and `activeFlow` refs, typed `send`, and `dispose`. Its snapshot contains no sensitive child state. Render routes from `state.value.route` and use the discriminated handle to choose a borrowed flow binding/host. For example, this child renders a custom create UI using the same typed actions (the parent passes the `create` handle's controller):

```vue
<script setup lang="ts">
import { useCreateIdentity } from "@ghostdagger/ghostid-vue";
import type { ExperienceFlow } from "@ghostdagger/ghostid-core";

const props = defineProps<{ flow: Extract<ExperienceFlow, { kind: "create" }> }>();
const { state, send } = useCreateIdentity(props.flow.controller, { ownership: "borrowed" });
</script>

<template>
  <button v-if="state?.state === 'generate-seed'" @click="send({ type: 'reveal' })">
    Reveal recovery phrase
  </button>
</template>
```

Use `send({ type: "flow-exit", flowId: flow.id, outcome: { type: "complete" } })` on the experience when the user acknowledges a result. Core verifies the outcome. For stock hosts, forward their typed `outcome` event and pass `controller-ownership="borrowed"`; legacy `exit` remains available for existing consumers. The experience itself handles this wiring.

Existing standalone controllers, composables, flow hosts, and individual screens remain supported. Their bindings/hosts own supplied controllers by default; borrowed mode only detaches subscriptions and clears UI state. Provider `flowFactories` overrides are adapted for experiences as well, preserving presentation decorators; omitted factories use the client's defaults and configured word count. Forward icon/presentation slots directly to `GhostIdExperience`. Theme/copy changes do not restart the journey.

## Styling contract

`@ghostdagger/ghostid-vue` deliberately has no visual defaults. Consumers can build a skin against the semantic anatomy without relying on component implementation details:

- Every `ScreenFrame` root has both `data-ghostid-screen="<screen>"` and its existing `data-ghostid-part`, plus `data-state`.
- Behavior-dependent screens expose `data-variant`; seed and SAS collections expose `data-word-count` where the count is known.
- `GhostIdButton` accepts an `intent` of `primary`, `secondary`, `danger`, or `quiet` and renders it as `data-intent`. Stock screens assign intents to their actions.
- Progress uses `step-indicator`, `step-track`, and one `step-segment` per step. Segments expose `data-index` and a `data-state` of `complete`, `active`, or `upcoming`. `ScreenFrame.stepLabel` can replace the visible progress copy; stock flow hosts provide route-aware labels and step counts when snapshots omit presentation metadata, while explicit `screenProps` still win.
- Linking always provides a `qr-container` around either the configured QR renderer or the text fallback. Waiting and terminal views expose `waiting-indicator` / `waiting-pulse` and `result-indicator` / `result-symbol` anatomy.
- `Welcome` exposes `welcome-mark` and a semantic `welcome-warning`; its `mark`, `warning`, `warningTitle`, `warningDescription`, and `continue` slots replace stock content without removing the surrounding accessibility structure.
- `ChooseAction` renders three equal-intent action cards with `action-icon`, `action-copy`, `action-title`, and `action-description` parts. Use the `createIcon`, `restoreIcon`, and `linkIcon` slots (and their matching `Title` / `Description` slots) to supply an icon system such as Lucide without coupling this package to it.
- Setup screens expose skinning groups without changing security behavior: `seed-surface` / `seed-cover`, `backup-notices` / `backup-notice`, `seed-input-control` / `seed-word-validity`, `restore-toolbar`, `name-suggestions`, `strength-summary`, `password-warning`, `identity-avatar` / `identity-copy` / `identity-chevron`, `unlock-identity` / `unlock-controls` / `unlock-secondary-actions`, and `setup-summary`. Generated seed words still do not enter the DOM until the user deliberately reveals them.
- Prototype-style icons remain app-owned. Relevant named slots include `revealIcon`; `lossIcon`, `exposureIcon`, and `passwordIcon`; `identityAvatar` and `identityChevron`; unlock `localIcon` and `unlockIcon`; completion/result `resultIcon`; scanner `scanIcon`; management action icon slots plus `actionChevron`; and reveal-seed `revealIcon` / `hideIcon`. Empty semantic icon containers remain available when a slot is omitted.
- Linking presentation can be populated without global state: `ShareStart.identityLabel`, `ReviewDevice.receives`, waiting-screen `status` / `progress` / `remainingSeconds` / `expiresAt`, and `ShareCode.remainingSeconds` / `expiresAt` are optional. `JoinCompareWords.awaitingApproval` represents the post-confirmation wait for the administrator. The stock share host derives its identity label and full-copy review value from the provider client snapshot.
- Management screens expose prototype-ready, style-free groups for the identity heading/status, public addresses and metadata, descriptive action rows, current/new password sections, the reveal warning and time-limited revealed surface, and auto-lock card radios. Identity home provides a working `lock-button` / `lockIcon` header action (`showLock` can disable it); the destructive row is omitted by default and can be enabled per screen with `showDelete` or provider-wide with `GhostIdUiConfig.showDelete`. Apps may provide `IdentityHome.status` / `autoLockLabel` / `effectivePolicy`, `AutoLockSettings.effectivePolicy`, `RevealSeed.identityLabel` / `remainingSeconds` / `revealDurationSeconds`, and optional `AutoLockOption.description` values. The effective policy selects an inherited timeout without turning it into a per-identity override. Named slots cover identity/overview/action icons, independent password toggles, reveal warnings, and reveal/hide icons.
- Flow-host `screenProps` are final presentation overrides. The join host safely seeds its editable `modelValue` from a supplied public device link without reapplying it over user edits, and the share host projects the validated `appContext` into `ReviewDevice` rather than reading app-global state.

All hooks are attributes only: they add no inline styles, classes, remote assets, or global state. Web bindings share these parts and states so the same theme can serve Vue and future React or Solid packages. `GhostIdProvider` emits the selected `data-ghostid-theme` and explicit `data-ghostid-color-scheme`; other attributes such as `data-ghostid-accent` are forwarded.

`@ghostdagger/ghostid-ui-contract` is canonical for themes and presentation presets; this package re-exports its types and helpers. Every stock UI string is typed and provider-scoped. Override action labels with
`config.copy.actions` and screen, seed, accessibility, status, and management text with
`config.copy.strings`. Templates support `{identity}`, `{identities}`, `{Identity}`,
`{Identities}`, `{anIdentity}`, and `{AnIdentity}` plus value placeholders used by the default
(for example `{chainName}`, `{addressLabel}`, `{label}`, `{count}`, `{position}`, `{step}`, and
`{total}`). `config.terminology`, `config.copyValues`, and `config.copy` are the final layer after
framework defaults, theme content, and each `content` preset in array order. Later values win per
key; unknown placeholders are preserved for component-local formatting.
