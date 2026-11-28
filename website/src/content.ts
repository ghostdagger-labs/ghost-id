export const INSTALL_COMMAND =
  "bun add @ghostdagger/ghostid-core@beta @ghostdagger/ghostid-kaspa@beta @ghostdagger/ghostid-vue@beta @ghostdagger/ghostid-theme-ghost@beta vue";

export const heroStats = [
  { value: "BIP-39 / 32 / 44", label: "Standard derivation" },
  { value: "Argon2id + AES-GCM", label: "Keystore v1" },
  { value: "WebRTC", label: "Device-to-device path" },
  { value: "0 accounts", label: "Servers you must trust" }
] as const;

export const seedChips = [
  "ripple",
  "harvest",
  "candle",
  "oxygen",
  "marble",
  "tunnel",
  "shadow",
  "velvet",
  "ember",
  "quantum",
  "ladder",
  "swim"
].map((word, index) => ({ number: String(index + 1).padStart(2, "0"), word }));

export const routes = [
  {
    icon: "key",
    tag: "~2 min",
    title: "Create new",
    body: "GhostID generates a phrase, makes you transcribe it, then verifies the paper — not your memory. A password encrypts the keystore locally.",
    cost: "You are now the only backup."
  },
  {
    icon: "keyboard",
    tag: "offline",
    title: "Restore from seed",
    body: "Type the words you wrote down. Per-word validation, paste distribution, 12 or 24 words. No second device, no network at all.",
    cost: "The phrase is briefly on screen."
  },
  {
    icon: "phone",
    tag: "p2p",
    title: "Link a device",
    body: "Scan a one-time code on the device you already have, compare four words, approve. The seed is never retyped.",
    cost: "Each linked device is a full holder."
  }
] as const;

export const oldDeviceSteps = [
  { number: "01", text: "Show a one-time QR code — five minutes, carries no secrets." },
  { number: "02", text: "See the joining device's name and app, with the four words." },
  { number: "03", text: "Approve only after confirming the words match." }
] as const;

export const newDeviceSteps = [
  { number: "01", text: "Scan the code; open a direct encrypted channel." },
  { number: "02", text: "Read the same four words back to the other device." },
  { number: "03", text: "Receive the locked keystore; unlock with the original password." }
] as const;

export const sasWords = ["orbit", "pelican", "walnut", "gravity"].map((word, index) => ({
  number: `Word ${index + 1}`,
  word
}));

export const linkingFacts = [
  {
    icon: "route",
    title: "Untrusted introduction",
    body: "Signaling sees only scrambled bytes and connection details. Run it yourself if you like."
  },
  {
    icon: "lock",
    title: "Two encryption layers",
    body: "The keystore travels still locked by your password, wrapped again for transit."
  },
  {
    icon: "shield",
    title: "SAS stops impostors",
    body: "Four words, ~44 bits, from the pairing transcript. Approve stays disabled until affirmed."
  }
] as const;

export const cryptography = [
  {
    tag: "Identity",
    heading: "BIP-39 → BIP-32 → BIP-44",
    body: "English mnemonics, 12 or 24 words, derived through a BIP-44 path for Kaspa. The vault itself is chain-agnostic; Kaspa lives behind one adapter."
  },
  {
    tag: "At rest",
    heading: "Argon2id + AES-256-GCM",
    body: "A memory-hard KDF (64 MiB, 3 iterations by default, floors enforced) and an AEAD whose tag catches tampering. Header parameters are authenticated as AAD."
  },
  {
    tag: "Pairing",
    heading: "X25519 + 4-word SAS",
    body: "A commitment-based handshake, deliberately distinct from Kaspa's secp256k1 identity keys. No PIN: the words are the authenticator, compared by a human."
  },
  {
    tag: "Transport",
    heading: "WebRTC, device to device",
    body: "Peers exchange the transfer envelope over a data channel. The relay is a meeting point, never a custodian — it holds no seed, password or key."
  }
] as const;

export const cleartextFields = [
  { key: "id", value: "derived from the seed" },
  { key: "fingerprint", value: "BIP-32 root" },
  { key: "publicKey", value: "master, chain-neutral" },
  { key: "label", value: "“Main Identity”" },
  { key: "publicProfile", value: "specific addresses only" },
  { key: "createdAt / lastAccess", value: "ISO-8601" }
] as const;

export const secretFields = [
  { key: "BIP-39 entropy", value: "encrypted in keystore" },
  { key: "mnemonic", value: "memory only, on demand" },
  { key: "private keys", value: "derived, never persisted" },
  { key: "password", value: "never stored or sent" },
  { key: "pairing state", value: "cleared on every exit" }
] as const;

export const codeSamples = {
  vue: `<script setup lang="ts">
import { ref } from 'vue'
import {
  GhostIdProvider, GhostIdExperience
} from '@ghostdagger/ghostid-vue'
import { ghostTheme } from '@ghostdagger/ghostid-theme-ghost'
import { kaspaContent } from '@ghostdagger/ghostid-kaspa/presentation'
import '@ghostdagger/ghostid-theme-ghost/theme.css'
import { client } from './identity'

const open = ref(true)
</script>

<template>
  <GhostIdProvider
    :client="client" :theme="ghostTheme" :content="kaspaContent"
  >
    <GhostIdExperience
      v-if="open" intent="access"
      @complete="open = false" @cancel="open = false"
    />
  </GhostIdProvider>
</template>`,
  core: `import { createGhostId } from '@ghostdagger/ghostid-core'
import {
  KaspaAdapter, KASPA_MAINNET, initializeKaspa
} from '@ghostdagger/ghostid-kaspa'
import wasmUrl from '@ghostdagger/ghostid-kaspa/wasm?url'

await initializeKaspa({ wasmUrl })
export const client = createGhostId({
  appId: 'com.example.product',
  adapters: [new KaspaAdapter(KASPA_MAINNET)],
  defaultChainId: KASPA_MAINNET,
  wordCount: 24
})

// Save as identity.ts in a Vite application.
// Add linking configuration when your app supports device linking.
// Your application owns the client until it is disposed.`
} as const;

export type CodeSample = keyof typeof codeSamples;

export const developerPoints = [
  {
    icon: "puzzle",
    title: "Framework-agnostic core",
    body: "State machines, validation, crypto and protocol in plain TypeScript. Vue bindings first, React next, same core."
  },
  {
    icon: "accessibility",
    title: "Accessibility shipped",
    body: "Roles, focus management, keyboard paths and screen-reader wiring for the seed grid, SAS gate and password steps."
  },
  {
    icon: "zap",
    title: "Guardrails you can't style away",
    body: "No auto-advance past a SAS comparison, no seed reveal without a fresh password, no secret surviving a screen exit."
  },
  {
    icon: "radio",
    title: "Optional reference theme",
    body: "An opt-in stylesheet showing the intended polish. Ignore it entirely, or start from it."
  }
] as const;

export const stylingParts = [
  "identity-card",
  "identity-name",
  "identity-status",
  "last-used-badge",
  "seed-word",
  "reveal-toggle",
  "sas-word",
  "approve-button",
  "step-indicator",
  "password-input",
  "strength-meter",
  "auto-lock-select"
] as const;

export const tradeoffs = [
  {
    title: "No recovery service",
    body: "Your seed phrase is the only backup. Nobody — including us — can return an identity. The UI repeats this instead of hiding it in a tooltip."
  },
  {
    title: "Linking clones the identity",
    body: "Every linked device becomes a full, independent holder that can act as you alone. Convenient, sovereign, and one more place it could be stolen from."
  },
  {
    title: "Some introduction is unavoidable",
    body: "“No server you must trust” is achievable. “No server at all” between two browsers is not — so the meeting point holds nothing secret."
  }
] as const;

export const packages = [
  {
    name: "@ghostdagger/ghostid-core",
    description: "Vault, keystore v1, flows, pairing, transport"
  },
  { name: "@ghostdagger/ghostid-kaspa", description: "The Kaspa BlockchainAdapter" },
  { name: "@ghostdagger/ghostid-vue", description: "Headless composables and components" },
  { name: "@ghostdagger/ghostid-theme-ghost", description: "Ghost theme, content and local fonts" },
  { name: "@ghostdagger/ghostid-theme-orrery", description: "Orrery light and dark theme" },
  {
    name: "@ghostdagger/ghostid-ui-contract",
    description: "Framework-neutral content and theme contracts"
  },
  {
    name: "@ghostdagger/ghostid-signaling-protocol",
    description: "Pairing links and relay wire schemas"
  }
] as const;
