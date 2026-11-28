import {
  useGhostId,
  AutoLockSettings,
  AwaitingDevice,
  BackupPrompt,
  ChangePassword,
  ChooseAction,
  CreatePassword,
  EnterPassword,
  GenerateSeed,
  GhostIdButton,
  IdentityHome,
  JoinCompareWords,
  JoinConnecting,
  JoinEnterKey,
  JoinReceiving,
  JoinResult,
  JoinUnlock,
  NameIdentity,
  RenameIdentity,
  RestoreSeed,
  RevealSeed,
  ReviewDevice,
  SelectIdentity,
  SetupComplete,
  ShareCode,
  ShareResult,
  ShareStart,
  ScreenFrame,
  Transferring,
  VerifySeed,
  Welcome,
  type GhostIdClientLike,
  type IdentitySummaryLike
} from "@ghostdagger/ghostid-vue";
import { deriveIdentityMaterial } from "@ghostdagger/ghostid-core";
import { defineComponent, h, inject, type Component } from "vue";

import { OrreryMark, orreryIconsKey } from "./orrery-icons.js";

export const GalleryBoot = defineComponent({
  name: "GhostIdGalleryBoot",
  setup() {
    const orrery = inject(orreryIconsKey);
    const { config } = useGhostId();
    return () =>
      h(
        "section",
        {
          "data-ghostid-screen": "boot",
          "data-ghostid-part": "boot",
          "data-state": "active",
          "aria-live": "polite"
        },
        [
          h(
            "div",
            { "data-ghostid-part": "boot-mark", "aria-hidden": "true" },
            orrery?.value ? h(OrreryMark) : "G"
          ),
          h(
            "p",
            { role: "status" },
            orrery?.value
              ? `Reading ${config.terminology.identities} stored on this device…`
              : "Reading identities stored on this device…"
          )
        ]
      );
  }
});

export const GalleryCorruptKeystore = defineComponent({
  name: "GhostIdGalleryCorruptKeystore",
  emits: ["restore", "all-identities"],
  setup(_props, { emit, slots }) {
    const orrery = inject(orreryIconsKey);
    const { config } = useGhostId();
    return () =>
      h(
        ScreenFrame,
        {
          part: "keystore-malformed",
          title: orrery?.value
            ? `This ${config.terminology.identity} file could not be read.`
            : "This identity file couldn't be read.",
          description: orrery?.value
            ? "The saved file is damaged or incomplete. Use your recovery phrase to restore access."
            : "The stored header is structurally malformed, so GhostID rejected it before trying your password. Browser storage for this app may have been damaged or partially cleared. Nothing here can repair the file.",
          state: "error"
        },
        {
          before: () =>
            h(
              "div",
              {
                "data-ghostid-part": "result-indicator",
                "data-state": "error",
                "data-terminal-state": "error",
                "aria-hidden": "true"
              },
              h(
                "span",
                { "data-ghostid-part": "result-symbol" },
                h(
                  "span",
                  { "data-ghostid-part": "result-icon" },
                  slots.resultIcon?.({ success: false, state: "error" })
                )
              )
            ),
          default: () => [
            h("p", { role: "note", "data-ghostid-part": "keystore-recovery" }, [
              h(
                "strong",
                orrery?.value ? "Use your recovery phrase." : "Your identity is not lost"
              ),
              orrery?.value
                ? " Import the words from your written copy. Keep your screen private while you do this."
                : " — it lives in your seed phrase, not in this file. Restore it here and you'll be back exactly where you were."
            ]),
            h(
              "code",
              { "data-ghostid-part": "keystore-error-code" },
              "KEYSTORE_MALFORMED · identity_B690…B511 · v1"
            )
          ],
          actions: () => [
            h(
              GhostIdButton,
              {
                part: "restore-button",
                intent: "primary",
                onClick: () => emit("restore")
              },
              () =>
                orrery?.value ? config.copy.strings.typeSeedInstead : "Restore from my seed phrase"
            ),
            h(
              GhostIdButton,
              {
                part: "all-identities-button",
                intent: "secondary",
                onClick: () => emit("all-identities")
              },
              () => (orrery?.value ? config.copy.actions.allIdentities : "All identities")
            )
          ]
        }
      );
  }
});

export const GalleryLinkTimeout = defineComponent({
  name: "GhostIdGalleryLinkTimeout",
  inheritAttrs: false,
  emits: ["retry", "back"],
  setup(_props, { emit, slots }) {
    return () =>
      h(
        ShareResult,
        { success: false, state: "timeout" },
        {
          resultIcon: (scope: unknown) => slots.resultIcon?.(scope as never),
          default: () =>
            h("p", { role: "note", "data-ghostid-part": "timeout-guidance" }, [
              h("strong", "Most common cause:"),
              " both devices weren't online at once. Have the other device ready on the “Link a device” screen, then generate a new code."
            ]),
          actions: () => [
            h(
              GhostIdButton,
              { part: "retry-button", intent: "primary", onClick: () => emit("retry") },
              () => "New code"
            ),
            h(
              GhostIdButton,
              { part: "back-button", intent: "secondary", onClick: () => emit("back") },
              () => "Back"
            )
          ]
        }
      );
  }
});

// Published BIP-39 vector #1; unlike the old prototype fixture, this has a valid checksum.
export const VALID_MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
export const VALID_WORDS = Object.freeze(VALID_MNEMONIC.split(" "));
// Published BIP-39 256-bit zero-entropy vector.
export const VALID_24_MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art";
export const VALID_24_WORDS = Object.freeze(VALID_24_MNEMONIC.split(" "));
const SECOND_VALID_MNEMONIC =
  "legal winner thank year wave sausage worth useful legal winner thank yellow";
const THIRD_VALID_MNEMONIC =
  "letter advice cage absurd amount doctor acoustic avoid letter advice cage above";

const identityMaterial = deriveIdentityMaterial(VALID_MNEMONIC);
const secondIdentityMaterial = deriveIdentityMaterial(SECOND_VALID_MNEMONIC);
const thirdIdentityMaterial = deriveIdentityMaterial(THIRD_VALID_MNEMONIC);
const galleryNow = Date.parse("2026-09-13T18:00:00.000Z");

if (
  identityMaterial.id !==
    "identity_B690735F6FA658805D17567D9BF43F6F9EB73EFB52D4B3A87492AA05C08DB511" ||
  identityMaterial.fingerprint !== "73C5DA0A" ||
  identityMaterial.publicKey !==
    "03D902F35F560E0470C63313C7369168D9D7DF2D49BF295FD9FB7CB109CCEE0494"
) {
  throw new Error(
    "The published BIP-39 gallery vector no longer derives its expected identity material."
  );
}

export const identityFixture: IdentitySummaryLike = Object.freeze({
  id: identityMaterial.id,
  label: "Main Identity",
  fingerprint: identityMaterial.fingerprint,
  publicKey: identityMaterial.publicKey,
  metadata: {},
  createdAt: "2026-01-15T12:00:00.000Z",
  lastAccess: new Date(galleryNow - 4 * 60_000).toISOString(),
  locked: true,
  publicProfile: {
    addresses: [
      {
        chainId: "kaspa:mainnet",
        address: "kaspa:qqd6e65yefepe9wk0m9vuxdufxd80sphy67gwwd0vdaumzdt4tc9s3qt0lqeh"
      },
      {
        chainId: "kaspa:testnet-10",
        address: "kaspatest:qqd6e65yefepe9wk0m9vuxdufxd80sphy67gwwd0vdaumzdt4tc9ssxd5s7gn"
      }
    ]
  }
});

export const secondIdentityFixture: IdentitySummaryLike = Object.freeze({
  id: secondIdentityMaterial.id,
  label: "Cold Storage",
  fingerprint: secondIdentityMaterial.fingerprint,
  publicKey: secondIdentityMaterial.publicKey,
  metadata: {},
  createdAt: "2026-02-20T12:00:00.000Z",
  lastAccess: new Date(galleryNow - 12 * 86_400_000).toISOString(),
  locked: true,
  publicProfile: {
    addresses: [
      {
        chainId: "kaspa:mainnet",
        address: "kaspa:qzyppkvjrluc4cdfy4md8pssacw4yfz75usesqzzmcsym8ueyrm22qe2ete6x"
      },
      {
        chainId: "kaspa:testnet-10",
        address: "kaspatest:qzyppkvjrluc4cdfy4md8pssacw4yfz75usesqzzmcsym8ueyrm22plvzy8tz"
      }
    ]
  }
});

export const thirdIdentityFixture: IdentitySummaryLike = Object.freeze({
  id: thirdIdentityMaterial.id,
  label: "Studio Treasury",
  fingerprint: thirdIdentityMaterial.fingerprint,
  publicKey: thirdIdentityMaterial.publicKey,
  metadata: {},
  createdAt: "2026-03-18T12:00:00.000Z",
  lastAccess: "2026-08-03T12:00:00.000Z",
  locked: true,
  publicProfile: {
    addresses: [
      {
        chainId: "kaspa:mainnet",
        address: "kaspa:qr9ssytsv8gsw5wrmp4lhnxdhprlg5g9ct9m37ngq9x9nhr7wm3ycxcrzs5e7"
      },
      {
        chainId: "kaspa:testnet-10",
        address: "kaspatest:qr9ssytsv8gsw5wrmp4lhnxdhprlg5g9ct9m37ngq9x9nhr7wm3yc879el2g6"
      }
    ]
  }
});

export const galleryScreens: Readonly<Record<string, Component>> = Object.freeze({
  Boot: GalleryBoot,
  Welcome,
  ChooseAction,
  GenerateSeed,
  BackupPrompt,
  VerifySeed,
  RestoreSeed,
  NameIdentity,
  CreatePassword,
  SelectIdentity,
  EnterPassword,
  SetupComplete,
  ShareStart,
  ShareCode,
  AwaitingDevice,
  ReviewDevice,
  Transferring,
  ShareResult,
  JoinEnterKey,
  JoinConnecting,
  JoinCompareWords,
  JoinReceiving,
  JoinUnlock,
  JoinResult,
  IdentityHome,
  RenameIdentity,
  ChangePassword,
  RevealSeedGate: RevealSeed,
  RevealSeedShown: RevealSeed,
  AutoLockSettings,
  CorruptKeystore: GalleryCorruptKeystore,
  LinkTimeout: GalleryLinkTimeout
});

export function createGalleryClient(): GhostIdClientLike<{ readonly status: "gallery" }> {
  return {
    vault: {
      listIdentities: async () => [identityFixture, secondIdentityFixture, thirdIdentityFixture],
      getIdentity: async () => identityFixture,
      selectIdentity: async () => undefined,
      renameIdentity: async () => undefined,
      changePassword: async () => undefined,
      revealMnemonic: async () => VALID_MNEMONIC,
      deleteIdentity: async () => undefined,
      setAutoLockPolicy: async () => undefined,
      clearAutoLockOverride: async () => undefined,
      lock: async () => undefined
    },
    snapshot: () => ({ status: "gallery" }),
    subscribe: () => () => undefined,
    recordActivity: () => undefined,
    dispose: () => undefined
  };
}
