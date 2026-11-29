export const INSTALL_PACKAGES = [
  "@ghostdagger/ghostid-core@beta",
  "@ghostdagger/ghostid-kaspa@beta",
  "@ghostdagger/ghostid-vue@beta",
  "@ghostdagger/ghostid-theme-ghost@beta",
  "vue"
] as const;

export const INSTALL_COMMAND = `bun add ${INSTALL_PACKAGES.join(" ")}`;
export const SOURCE_URL = "https://github.com/ghostdagger-labs/ghost-id";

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

export const sasWords = ["orbit", "pelican", "walnut", "gravity"] as const;

export const steps = [
  { number: "1", title: "Install", body: "One command. Vue today, React next." },
  {
    number: "2",
    title: "Mount one component",
    body: "GhostIdExperience runs create, restore, unlock and linking."
  },
  {
    number: "3",
    title: "Style it your way",
    body: "Use the Ghost or Orrery theme, or bring your own."
  }
] as const;

export const packages = [
  "@ghostdagger/ghostid-core",
  "@ghostdagger/ghostid-kaspa",
  "@ghostdagger/ghostid-vue",
  "@ghostdagger/ghostid-theme-ghost",
  "@ghostdagger/ghostid-theme-orrery"
] as const;

export const componentExample = [
  [
    { kind: "punctuation", text: "<" },
    { kind: "component", text: "GhostIdProvider" },
    { kind: "attribute", text: " :client" },
    { kind: "punctuation", text: '="client" ' },
    { kind: "attribute", text: ":theme" },
    { kind: "punctuation", text: '="ghostTheme">' }
  ],
  [
    { kind: "punctuation", text: "<" },
    { kind: "component", text: "GhostIdExperience" },
    { kind: "attribute", text: " intent" },
    { kind: "punctuation", text: '="create" ' },
    { kind: "attribute", text: "@complete" },
    { kind: "punctuation", text: '="done" />' }
  ],
  [
    { kind: "punctuation", text: "</" },
    { kind: "component", text: "GhostIdProvider" },
    { kind: "punctuation", text: ">" }
  ]
] as const;

const componentExampleSource = componentExample
  .map((tokens, index) => `${index === 1 ? "  " : ""}${tokens.map((token) => token.text).join("")}`)
  .join("\n");

// Package-consumer checks compile the displayed example with its host setup.
export const codeSamples = {
  vue: `<script setup lang="ts">
import { GhostIdProvider, GhostIdExperience } from '@ghostdagger/ghostid-vue'
import { ghostTheme } from '@ghostdagger/ghostid-theme-ghost'
import '@ghostdagger/ghostid-theme-ghost/theme.css'
import { client } from './identity'
const done = () => undefined
</script>
<template>
${componentExampleSource}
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
