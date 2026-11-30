<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import GhostIcon from "./components/GhostIcon.vue";
import GhostMark from "./components/GhostMark.vue";
import SeedLattice from "./components/SeedLattice.vue";
import {
  componentExample,
  INSTALL_COMMAND,
  INSTALL_PACKAGES,
  SOURCE_URL,
  packages,
  sasWords,
  seedChips,
  steps
} from "./content.js";
import { applyColorScheme, initialColorScheme } from "./appearance.js";
import { useScrollReveals } from "./composables/reveal.js";

const copied = ref(false);
const copyStatus = ref("");
const theme = ref(initialColorScheme());
const themeLabel = computed(() => `Switch to ${theme.value === "dark" ? "light" : "dark"} mode`);
const demoRevealed = ref(false);
const activeSeedNode = ref<number | null>(null);
const demoWords = ref<HTMLElement>();
const headerElement = ref<HTMLElement>();
const prototypeUrl = `${import.meta.env.BASE_URL}prototype/`;
const brandUrl = `${import.meta.env.BASE_URL}brand/`;
let copyTimer: ReturnType<typeof setTimeout> | undefined;
let headerObserver: ResizeObserver | undefined;
let headerResizeListener: (() => void) | undefined;

useScrollReveals();

function toggleTheme(): void {
  theme.value = theme.value === "dark" ? "light" : "dark";
  applyColorScheme(theme.value, true);
}

async function revealDemo(): Promise<void> {
  demoRevealed.value = true;
  await nextTick();
  demoWords.value?.focus({ preventScroll: true });
}

async function copyInstallCommand(): Promise<void> {
  if (copyTimer) clearTimeout(copyTimer);
  copied.value = false;
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
    await navigator.clipboard.writeText(INSTALL_COMMAND);
    copied.value = true;
    copyStatus.value = "Install command copied.";
    copyTimer = setTimeout(() => {
      copied.value = false;
      copyStatus.value = "";
    }, 1600);
  } catch {
    copyStatus.value =
      "Unable to copy the install command. Select the command and copy it manually.";
  }
}

onMounted(() => {
  applyColorScheme(theme.value);
  const updateHeaderOffset = () => {
    const height = headerElement.value?.getBoundingClientRect().height ?? 0;
    document.documentElement.style.setProperty(
      "--gid-header-offset",
      `${Math.ceil(height + 12)}px`
    );
  };
  updateHeaderOffset();
  if (typeof ResizeObserver === "function" && headerElement.value) {
    headerObserver = new ResizeObserver(updateHeaderOffset);
    headerObserver.observe(headerElement.value);
  } else {
    headerResizeListener = updateHeaderOffset;
    window.addEventListener("resize", updateHeaderOffset, { passive: true });
  }
});

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer);
  headerObserver?.disconnect();
  if (headerResizeListener) window.removeEventListener("resize", headerResizeListener);
  document.documentElement.style.removeProperty("--gid-header-offset");
});
</script>

<template>
  <div class="landing-shell">
    <header ref="headerElement" class="site-header">
      <div class="site-header__inner">
        <a class="brand" href="#top"><GhostMark /><span>GhostID</span></a>
        <nav class="site-nav" aria-label="Primary navigation">
          <a class="site-nav__link" href="#features">Features</a>
          <a class="site-nav__link" href="#how">How it works</a>
          <a class="site-nav__link" href="#developers">Packages</a>
          <a class="site-nav__link" :href="prototypeUrl">Example</a>
          <button
            type="button"
            class="site-nav__icon"
            :aria-label="themeLabel"
            :title="themeLabel"
            @click="toggleTheme"
          >
            <GhostIcon :name="theme === 'dark' ? 'sun' : 'moon'" />
          </button>
          <a
            class="site-nav__icon"
            :href="SOURCE_URL"
            target="_blank"
            rel="noopener"
            aria-label="GhostID on GitHub"
            title="GhostID on GitHub"
            ><GhostIcon name="github"
          /></a>
          <a class="site-nav__install" href="#developers">Install</a>
        </nav>
      </div>
    </header>

    <main>
      <section id="top" class="content-section hero-section" aria-labelledby="hero-title">
        <div class="hero-layout">
          <div class="hero-copy">
            <div class="hero-eyebrow">
              <span aria-hidden="true"></span>Open-source identity for Kaspa · v0.1 beta
            </div>
            <h1 id="hero-title" class="hero-title">
              <span>Self-sovereign identity,</span><span>ready to ship.</span>
            </h1>
            <p class="hero-description">
              Drop-in packages for seed phrases, encrypted keystores and device linking. Your users
              own their keys. You skip the hard parts.
            </p>
            <div class="hero-actions">
              <a class="button button--primary" href="#developers"
                >Install GhostID<span class="button__sheen" aria-hidden="true"></span
              ></a>
              <a class="button button--example" :href="prototypeUrl"
                ><svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path
                    d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z"
                  /></svg
                >Try the example</a
              >
            </div>
          </div>
          <div class="hero-visual">
            <SeedLattice :node-count="seedChips.length" @active-node="activeSeedNode = $event" />
            <div class="seed-card" aria-label="Example seed phrase">
              <div class="seed-card__header">
                <span>Seed phrase</span
                ><span class="seed-card__status"><i aria-hidden="true"></i>On this device</span>
              </div>
              <div class="seed-grid">
                <div
                  v-for="(chip, index) in seedChips"
                  :key="chip.number"
                  class="seed-chip"
                  :class="{ 'seed-chip--active': activeSeedNode === index }"
                >
                  <span>{{ chip.number }}</span
                  ><strong>{{ chip.word }}</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="benefits" data-reveal>
          <div><GhostIcon name="userOff" :size="20" /><span>No user accounts to manage</span></div>
          <div><GhostIcon name="shield" :size="20" /><span>No keys on your servers</span></div>
          <div><GhostIcon name="lock" :size="20" /><span>Headless and accessible</span></div>
        </div>
      </section>

      <section id="features" class="content-section" aria-labelledby="features-title">
        <div class="section-heading" data-reveal>
          <div class="eyebrow">What you get</div>
          <h2 id="features-title">The hard parts, already built.</h2>
        </div>
        <div class="feature-grid" data-reveal>
          <article class="feature-card">
            <div class="feature-visual">
              <div class="seed-demo" :data-revealed="demoRevealed">
                <div
                  id="seed-demo-words"
                  ref="demoWords"
                  class="seed-demo__words"
                  tabindex="-1"
                  :aria-hidden="!demoRevealed"
                  aria-label="Example seed phrase"
                >
                  <span v-for="chip in seedChips" :key="chip.number">{{ chip.word }}</span>
                </div>
                <div v-if="!demoRevealed" class="seed-demo__cover">
                  <button type="button" aria-controls="seed-demo-words" @click="revealDemo">
                    <GhostIcon name="eye" :size="16" />Tap to reveal
                  </button>
                </div>
              </div>
            </div>
            <div class="feature-copy">
              <h3>Seed phrase onboarding</h3>
              <p>Generate, reveal and verify — a flow users actually finish.</p>
            </div>
          </article>
          <article id="linking" class="feature-card">
            <div class="feature-visual feature-visual--linking" aria-hidden="true">
              <div class="device-link">
                <div class="device-link__device"><GhostIcon name="desktop" :size="20" /></div>
                <div class="transfer-track">
                  <span class="transfer-track__line"></span
                  ><span class="transfer-track__dot"></span>
                </div>
                <div class="device-link__device"><GhostIcon name="phone" :size="20" /></div>
              </div>
              <div class="sas-words">
                <span v-for="word in sasWords" :key="word">{{ word }}</span>
              </div>
            </div>
            <div class="feature-copy">
              <h3>Device linking</h3>
              <p>QR pairing with a four-word check. Peer-to-peer, nothing to retype.</p>
            </div>
          </article>
          <article id="security" class="feature-card">
            <div class="feature-visual feature-visual--lock" aria-hidden="true">
              <span class="lock-ping"></span><span class="lock-ping lock-ping--delayed"></span>
              <div class="lock-symbol"><GhostIcon name="lock" :size="34" /></div>
            </div>
            <div class="feature-copy">
              <h3>Encrypted keystore</h3>
              <p>Argon2id + AES-256-GCM, stored on the user's device. You never hold their keys.</p>
            </div>
          </article>
        </div>
      </section>

      <section id="how" class="content-section" aria-labelledby="how-title">
        <div class="section-heading" data-reveal>
          <div class="eyebrow">How it works</div>
          <h2 id="how-title">From install to identity in an afternoon.</h2>
        </div>
        <div class="steps" data-reveal>
          <div class="steps__line" aria-hidden="true"></div>
          <div class="steps__line steps__line--fill" data-fill aria-hidden="true"></div>
          <ol class="steps__list">
            <li v-for="step in steps" :key="step.number">
              <span class="step-number" aria-hidden="true">{{ step.number }}</span>
              <h3>{{ step.title }}</h3>
              <p>{{ step.body }}</p>
            </li>
          </ol>
        </div>
      </section>

      <section id="developers" class="content-section" aria-labelledby="developers-title">
        <span id="headless" class="section-alias" aria-hidden="true"></span>
        <div class="developer-panel" data-reveal>
          <div class="developer-copy">
            <div class="eyebrow">Packages</div>
            <h2 id="developers-title">One core. Pick your bindings.</h2>
            <p>
              A framework-agnostic core, headless Vue bindings and two ready-made themes.
              MIT-licensed.
            </p>
            <div class="package-tags">
              <span v-for="name in packages" :key="name">{{ name }}</span>
            </div>
            <a class="source-link" :href="SOURCE_URL" target="_blank" rel="noopener"
              ><GhostIcon name="github" />View the source on GitHub</a
            >
          </div>
          <div class="developer-code">
            <div class="install-command">
              <code role="region" tabindex="0" aria-label="Install GhostID packages"
                ><span class="install-command__line"
                  ><span class="code-punctuation">$</span> bun add
                  <span class="code-punctuation">\</span></span
                ><span
                  v-for="(name, index) in INSTALL_PACKAGES"
                  :key="name"
                  class="install-command__package"
                  >{{ name
                  }}<span v-if="index < INSTALL_PACKAGES.length - 1" class="code-punctuation">
                    \</span
                  ></span
                ></code
              >
              <button type="button" data-copy-install @click="copyInstallCommand">
                <GhostIcon name="copy" :size="14" />{{ copied ? "Copied" : "Copy" }}
              </button>
            </div>
            <pre
              class="code-example"
              role="region"
              tabindex="0"
              aria-label="Vue component example"
            ><code><span v-for="(tokens, index) in componentExample" :key="index" class="code-line" :class="{ 'code-line--indent': index === 1 }"><span v-for="(token, tokenIndex) in tokens" :key="tokenIndex" :class="`code-${token.kind}`">{{ token.text }}</span></span></code></pre>
          </div>
        </div>
      </section>

      <section id="start" class="content-section" aria-labelledby="start-title">
        <div class="closing-card" data-reveal>
          <span class="closing-card__ring closing-card__ring--top" aria-hidden="true"></span
          ><span class="closing-card__ring closing-card__ring--bottom" aria-hidden="true"></span>
          <h2 id="start-title">Give your users keys,<br />not accounts.</h2>
          <p>MIT-licensed. Nothing to custody.</p>
          <div class="closing-actions">
            <button
              type="button"
              class="button button--inverse"
              data-copy-install
              @click="copyInstallCommand"
            >
              {{ copied ? "Copied to clipboard" : "Copy install command" }}</button
            ><a class="button button--outline" :href="SOURCE_URL" target="_blank" rel="noopener"
              ><GhostIcon name="github" :size="18" />Star on GitHub</a
            >
          </div>
        </div>
      </section>
    </main>

    <footer class="site-footer">
      <div class="brand brand--footer"><GhostMark :height="25" /><span>GhostID</span></div>
      <nav aria-label="Footer navigation">
        <a href="#features">Features</a><a href="#how">How it works</a
        ><a href="#developers">Packages</a><a :href="brandUrl">Brand</a
        ><a :href="SOURCE_URL" target="_blank" rel="noopener">GitHub</a>
      </nav>
    </footer>
    <p class="sr-only" role="status" aria-live="polite">{{ copyStatus }}</p>
  </div>
</template>
