import {
  AutoLockSettings,
  BackupPrompt,
  ChangePassword,
  ChooseAction,
  CreatePassword,
  EnterPassword,
  GenerateSeed,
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
  Transferring,
  VerifySeed,
  Welcome,
  type GhostIdClientLike,
  type IdentitySummaryLike
} from "@ghostid/vue";
import { deriveIdentityMaterial } from "@ghostid/core";
import type { Component } from "vue";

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

const identityMaterial = deriveIdentityMaterial(VALID_MNEMONIC);
const secondIdentityMaterial = deriveIdentityMaterial(SECOND_VALID_MNEMONIC);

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
  label: "Main identity",
  fingerprint: identityMaterial.fingerprint,
  publicKey: identityMaterial.publicKey,
  metadata: {},
  createdAt: "2026-01-15T12:00:00.000Z",
  lastAccess: "2026-09-11T12:00:00.000Z",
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
  label: "Trips",
  fingerprint: secondIdentityMaterial.fingerprint,
  publicKey: secondIdentityMaterial.publicKey,
  metadata: {},
  createdAt: "2026-02-20T12:00:00.000Z",
  lastAccess: "2026-08-01T12:00:00.000Z",
  locked: true
});

export const galleryScreens: Readonly<Record<string, Component>> = Object.freeze({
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
  RevealSeed,
  AutoLockSettings
});

export function createGalleryClient(): GhostIdClientLike<{ readonly status: "gallery" }> {
  return {
    vault: {
      listIdentities: async () => [identityFixture],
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
