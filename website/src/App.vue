<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import GhostIcon from "./components/GhostIcon.vue";
import SeedLattice from "./components/SeedLattice.vue";
import {
  INSTALL_COMMAND,
  cleartextFields,
  codeSamples,
  cryptography,
  developerPoints,
  heroStats,
  linkingFacts,
  newDeviceSteps,
  oldDeviceSteps,
  packages,
  routes,
  sasWords,
  secretFields,
  seedChips,
  stylingParts,
  tradeoffs,
  type CodeSample
} from "./content.js";
import { useScrollReveals } from "./composables/reveal.js";

const copied = ref(false);
const copyStatus = ref("");
const activeCodeSample = ref<CodeSample>("vue");
const headerElement = ref<HTMLElement>();
const prototypeUrl = `${import.meta.env.BASE_URL}prototype/`;
const displayedCode = computed(() => codeSamples[activeCodeSample.value]);
let copyTimer: ReturnType<typeof setTimeout> | undefined;
let headerObserver: ResizeObserver | undefined;
let headerResizeListener: (() => void) | undefined;

useScrollReveals();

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

function selectCodeSample(sample: CodeSample): void {
  activeCodeSample.value = sample;
  void nextTick(() => document.getElementById(`code-tab-${sample}`)?.focus());
}

function onCodeTabKeydown(event: KeyboardEvent): void {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  selectCodeSample(activeCodeSample.value === "vue" ? "core" : "vue");
}

onMounted(() => {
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
        <div class="brand">
          <div class="brand__mark">G</div>
          <span class="brand__name">GhostID</span>
          <span class="brand__version">v0.1 · beta</span>
        </div>
        <nav class="site-nav" aria-label="Primary navigation">
          <a class="site-nav__link" href="#how">How it works</a>
          <a class="site-nav__link" href="#linking">Linking</a>
          <a class="site-nav__link" href="#security">Security</a>
          <a class="site-nav__link" href="#headless">For developers</a>
          <a class="site-nav__prototype" :href="prototypeUrl">See the UI</a>
        </nav>
      </div>
    </header>

    <main>
      <section class="content-section hero-section" aria-labelledby="hero-title">
        <div class="hero-layout">
          <div class="hero-copy">
            <div class="eyebrow hero-eyebrow">
              <span class="hero-eyebrow__signal"></span>
              Self-sovereign identity on Kaspa
            </div>
            <h1 id="hero-title" class="hero-title">
              Your keys. Your device.<br />No one in the middle.
            </h1>
            <p class="hero-description">
              GhostID is a protocol and headless UI package for owning a cryptographic identity
              outright. A BIP-39 seed phrase, an encrypted keystore on your own machine, and
              peer-to-peer device linking — with no account, no server you have to trust, and no
              password reset, because there is nobody to ask.
            </p>
            <div class="hero-actions">
              <div class="install-command">
                <code><span>$</span> {{ INSTALL_COMMAND }}</code>
                <button type="button" data-copy-install @click="copyInstallCommand">
                  {{ copied ? "Copied" : "Copy" }}
                </button>
              </div>
              <a class="protocol-link" href="#how">Read the protocol</a>
            </div>
            <div class="hero-stats">
              <div v-for="stat in heroStats" :key="stat.label" class="hero-stat">
                <div class="hero-stat__value">{{ stat.value }}</div>
                <div class="hero-stat__label">{{ stat.label }}</div>
              </div>
            </div>
          </div>

          <div class="hero-visual">
            <SeedLattice />
            <div class="seed-card">
              <div class="seed-card__label">12 words · 128 bits of entropy</div>
              <div class="seed-grid">
                <div v-for="chip in seedChips" :key="chip.number" class="seed-chip">
                  <span>{{ chip.number }}</span>
                  <strong>{{ chip.word }}</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="how" class="content-section standard-section" aria-labelledby="how-title">
        <div data-reveal class="section-heading">
          <div class="eyebrow">Three ways in · one end state</div>
          <h2 id="how-title">Getting an identity onto a device</h2>
          <p>
            One route makes a brand-new identity; two bring an existing one to a new device. They
            differ only in trust and convenience — all three end with the same thing: your identity,
            encrypted, stored locally.
          </p>
        </div>
        <div data-reveal class="route-grid">
          <article v-for="route in routes" :key="route.title" class="route-card">
            <div class="route-card__header">
              <span class="route-card__icon"><GhostIcon :name="route.icon" :size="19" /></span>
              <span class="route-card__tag">{{ route.tag }}</span>
            </div>
            <h3>{{ route.title }}</h3>
            <p>{{ route.body }}</p>
            <div class="route-card__cost"><span>Cost:</span> {{ route.cost }}</div>
          </article>
        </div>
        <div data-reveal class="identity-warning">
          <span class="identity-warning__icon"><GhostIcon name="key" :size="19" /></span>
          <p>
            <strong
              >The password protects the file on one device; the seed phrase is the
              identity.</strong
            >
            Lose the password and you restore from the seed. Lose the seed and the identity is gone
            for good — no recovery service exists, by design. GhostID says this out loud at every
            step instead of burying it.
          </p>
        </div>
      </section>

      <section
        id="linking"
        class="content-section standard-section"
        aria-labelledby="linking-title"
      >
        <div data-reveal class="section-heading">
          <div class="eyebrow">Device linking</div>
          <h2 id="linking-title">Two devices, four words, no trusted middle</h2>
          <p>
            Browsers can't find each other unaided, so a minimal signaling step introduces the peers
            — then they talk directly over WebRTC. The introduction point only ever sees scrambled
            bytes, and you prove nobody is impersonating your device by comparing four words with
            your own eyes.
          </p>
        </div>

        <div data-reveal class="linking-panel">
          <div class="linking-diagram">
            <div class="device-card">
              <div class="device-card__label">Device you have</div>
              <div class="device-card__steps">
                <div v-for="step in oldDeviceSteps" :key="step.number" class="device-step">
                  <span>{{ step.number }}</span>
                  <p>{{ step.text }}</p>
                </div>
              </div>
            </div>

            <div class="sas-transfer">
              <div class="sas-transfer__label">Same four words, both screens</div>
              <div class="sas-grid">
                <div v-for="word in sasWords" :key="word.number" class="sas-word">
                  <div>{{ word.number }}</div>
                  <div>{{ word.word }}</div>
                </div>
              </div>
              <div class="transfer-track">
                <div class="transfer-track__line"></div>
                <div class="transfer-track__dot"></div>
              </div>
              <div class="sas-transfer__status">encrypted · peer-to-peer</div>
            </div>

            <div class="device-card">
              <div class="device-card__label">Device you're adding</div>
              <div class="device-card__steps">
                <div v-for="step in newDeviceSteps" :key="step.number" class="device-step">
                  <span>{{ step.number }}</span>
                  <p>{{ step.text }}</p>
                </div>
              </div>
            </div>
          </div>

          <div class="linking-facts">
            <div v-for="fact in linkingFacts" :key="fact.title" class="linking-fact">
              <span><GhostIcon :name="fact.icon" :size="17" /></span>
              <div>
                <strong>{{ fact.title }}</strong>
                <p>{{ fact.body }}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        id="security"
        class="content-section standard-section"
        aria-labelledby="security-title"
      >
        <div data-reveal class="section-heading section-heading--compact">
          <div class="eyebrow">The cryptography, plainly</div>
          <h2 id="security-title">Standards where they exist, no invention where they don't</h2>
        </div>
        <div data-reveal class="crypto-grid">
          <article v-for="item in cryptography" :key="item.tag" class="crypto-card">
            <div>{{ item.tag }}</div>
            <strong>{{ item.heading }}</strong>
            <p>{{ item.body }}</p>
          </article>
        </div>

        <div data-reveal class="record-grid">
          <article class="record-card">
            <div class="record-card__header record-card__header--clear">
              <GhostIcon name="shield" :size="14" />Cleartext in the record
            </div>
            <div class="record-card__rows">
              <div v-for="field in cleartextFields" :key="field.key" class="record-row">
                <code>{{ field.key }}</code
                ><span>{{ field.value }}</span>
              </div>
            </div>
            <p class="record-card__footer">
              So the identity picker, unlock screen and overview all work without decrypting
              anything.
            </p>
          </article>

          <article class="record-card">
            <div class="record-card__header record-card__header--secret">
              <GhostIcon name="lock" :size="14" />Encrypted, or never stored
            </div>
            <div class="record-card__rows">
              <div v-for="field in secretFields" :key="field.key" class="record-row">
                <code>{{ field.key }}</code
                ><span>{{ field.value }}</span>
              </div>
            </div>
            <p class="record-card__footer">
              The keystore encrypts raw BIP-39 entropy; the mnemonic is rebuilt on demand and
              cleared on lock.
            </p>
          </article>
        </div>
      </section>

      <section
        id="headless"
        class="content-section standard-section"
        aria-labelledby="headless-title"
      >
        <div data-reveal class="section-heading section-heading--wide">
          <div class="eyebrow">For developers</div>
          <h2 id="headless-title">Headless UI. The flows are ours, the pixels are yours.</h2>
          <p>
            The package owns state machines, validation, security gates and accessibility. You own
            every colour, font and pixel — through named parts, state attributes and slots, never by
            forking logic. Seed entry, verification and the SAS gate are the hard parts; they ship
            done.
          </p>
        </div>

        <div data-reveal class="developer-grid">
          <div class="code-panel">
            <div class="code-tabs" role="tablist" aria-label="Code sample">
              <button
                id="code-tab-vue"
                type="button"
                role="tab"
                :aria-selected="activeCodeSample === 'vue'"
                :tabindex="activeCodeSample === 'vue' ? 0 : -1"
                :class="{ 'is-active': activeCodeSample === 'vue' }"
                aria-controls="code-panel"
                @click="selectCodeSample('vue')"
                @keydown="onCodeTabKeydown"
              >
                @ghostdagger/ghostid-vue
              </button>
              <button
                id="code-tab-core"
                type="button"
                role="tab"
                :aria-selected="activeCodeSample === 'core'"
                :tabindex="activeCodeSample === 'core' ? 0 : -1"
                :class="{ 'is-active': activeCodeSample === 'core' }"
                aria-controls="code-panel"
                @click="selectCodeSample('core')"
                @keydown="onCodeTabKeydown"
              >
                @ghostdagger/ghostid-core
              </button>
            </div>
            <pre
              id="code-panel"
              role="tabpanel"
              tabindex="0"
              :aria-labelledby="`code-tab-${activeCodeSample}`"
              >{{ displayedCode }}</pre>
          </div>

          <div class="developer-points">
            <article v-for="point in developerPoints" :key="point.title">
              <div>
                <span><GhostIcon :name="point.icon" :size="17" /></span>{{ point.title }}
              </div>
              <p>{{ point.body }}</p>
            </article>
          </div>
        </div>

        <div data-reveal class="styling-surface">
          <div>Styling surface · data-ghostid-part</div>
          <div class="part-list">
            <code v-for="part in stylingParts" :key="part">{{ part }}</code>
          </div>
        </div>
      </section>

      <section class="content-section standard-section responsibility-section">
        <div data-reveal class="responsibility-grid">
          <div class="responsibility-intro">
            <div class="eyebrow eyebrow--signal">The honest trade-offs</div>
            <h2>Full ownership means full responsibility</h2>
            <p>
              Every sovereignty claim has a price. These are GhostID's, stated where a user can read
              them before they matter rather than after.
            </p>
          </div>
          <article v-for="tradeoff in tradeoffs" :key="tradeoff.title" class="tradeoff-card">
            <strong>{{ tradeoff.title }}</strong>
            <p>{{ tradeoff.body }}</p>
          </article>
        </div>
      </section>

      <section class="content-section cta-section">
        <div data-reveal class="cta-panel">
          <h2>Install it, style it, ship an identity nobody can revoke.</h2>
          <div class="package-grid">
            <article v-for="item in packages" :key="item.name">
              <code>{{ item.name }}</code>
              <p>{{ item.description }}</p>
            </article>
          </div>
          <div class="cta-actions">
            <a :href="prototypeUrl">Explore the UI flows</a>
            <button type="button" data-copy-install @click="copyInstallCommand">
              {{ copied ? "Copied" : "Copy" }} install command
            </button>
          </div>
        </div>
      </section>
    </main>

    <footer class="site-footer">
      <div class="site-footer__brand">
        <div>G</div>
        <span>GhostID — browser and client only. No backend to trust.</span>
      </div>
      <nav aria-label="Footer navigation">
        <a href="#how">Protocol</a><a href="#headless">Packages</a
        ><a :href="prototypeUrl">UI prototype</a>
      </nav>
    </footer>

    <p class="visually-hidden" aria-live="polite">{{ copyStatus }}</p>
  </div>
</template>
