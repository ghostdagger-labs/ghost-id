import { defineGhostIdTheme } from "@ghostdagger/ghostid-ui-contract";

/** Orrery's visual identity and calm, device-local voice for the stock flows. */
export const orreryTheme = defineGhostIdTheme({
  id: "orrery",
  content: {
    terminology: { identity: "wallet", identities: "wallets" },
    copy: {
      actions: {
        create: "Create GhostID",
        restore: "Import",
        continue: "Continue",
        reveal: "Reveal recovery phrase"
      },
      strings: {
        welcomeTitle: "Set up your GhostID.",
        welcomeDescription:
          "Your keys are made and kept on this device. Nothing is sent until you choose to.",
        welcomeWarningTitle: "Keep your recovery phrase safe.",
        welcomeWarningDescription:
          "Your recovery phrase restores this {identity}. Keep it private. We can’t recover it for you.",
        welcomeContinue: "Get started",
        seedWarning:
          "Anyone with these words can use this {identity}. Keep them private and offline.",
        mismatchPrompt:
          "If any word differs, stop linking. Create a new link on a network you trust.",
        originalPassword:
          "Use the password you set for “{label}” on your other device. The file arrived encrypted. Your password was not sent.",
        createSeedStep: "Step {step} of {total} · Recovery phrase",
        actionFailed: "That didn’t work. Try again.",
        seedWordsLabel: "Recovery phrase words",
        seedSheetLabel: "Recovery phrase transcription sheet",
        seedSheetOrderNote:
          "Write each word beside its number. The order is part of your recovery phrase.",
        seedPlacementLegend: "Reconstruct your recovery phrase",
        seedPositionsLabel: "Recovery phrase positions",
        seedPhraseLabel: "Recovery phrase",
        seedWordLabel: "Word {position}",
        revealWords: "Reveal recovery phrase",
        verificationFailure: "Those words don’t match. Check your written copy and their order.",
        chooseActionTitle: "Add your GhostID.",
        chooseActionDescription:
          "Create a new {identity}, import a recovery phrase, or link a device you already use.",
        chooseCreateTitle: "Create a new GhostID",
        chooseCreateDescription: "Generates a recovery phrase on this device.",
        chooseRestoreTitle: "Import an existing one",
        chooseRestoreDescription: "Use a recovery phrase you already have.",
        chooseLinkDescription: "Copy your encrypted {identity} from a device you already use.",
        generateSeedTitle: "Write down your recovery phrase",
        generateSeedDescription:
          "Write these {count} words down, in order. They’re the way back into this {identity} if you lose access. We can’t recover them for you.",
        seedCoverMessage: "Reveal the words when your screen is private.",
        generateSeedReveal: "Reveal recovery phrase",
        generateSeedRevealRequired: "Reveal the words first",
        oneAtATimeNote: "Only one word is shown at a time. Write each word beside its number.",
        backupPromptTitle: "Keep your written copy safe.",
        backupLossTitle: "Your recovery phrase restores your {identity}.",
        backupLossDescription:
          "If you lose access to your devices, you’ll need these words. We can’t recover them for you.",
        backupExposureTitle: "Keep these words private.",
        backupExposureDescription:
          "Anyone with them can use your {identity}. Keep your copy offline, away from shared photos, notes, and printers.",
        backupPasswordTitle: "Your password protects this device.",
        backupPasswordDescription:
          "It unlocks the encrypted file here. It does not replace your recovery phrase.",
        verifySeedTitle: "Confirm your recovery phrase",
        verifySeedPlaceDescription:
          "Use your written copy to place every word in order. We’ll check the complete phrase when you submit it.",
        verifySeedTypeDescription:
          "Type every word from your written copy. Spelling is checked as you type; word order is checked after you submit the complete phrase.",
        restoreSeedTitle: "Enter your recovery phrase",
        restoreSeedDescription:
          "Enter the words in order. You can paste the complete phrase into the first field. Keep your screen private while you do this.",
        restoreSeedMalformed:
          "Those words don’t make a valid phrase. Check the spelling and order.",
        nameIdentityDescription:
          "Choose a name to tell your {identities} apart. The name stays on this device and can be read while the {identity} is locked.",
        identityNamePlaceholder: "Personal",
        identityNameSuggestionMain: "Personal",
        createPasswordDescription:
          "This password encrypts your {identity} on this device. It is not sent when you link another device. Choose a long password you can remember.",
        passwordNoResetTitle: "Keep your recovery phrase.",
        passwordNoResetDescription:
          "If you forget this password, use your recovery phrase to restore access. We can’t reset the password for you.",
        unlockAssurance:
          "Your password is checked on this device. Nothing is sent to unlock your {identity}.",
        setupCompleteTitle: "Your GhostID is ready.",
        setupCompleteReminder:
          "Keep your written recovery phrase somewhere private and check that you can read every word.",
        shareStartTitle: "Link another device",
        shareStartDescription:
          "The other device will receive a full copy of “{label}”. It can use this {identity} independently, without approval from this device.",
        shareControlDescription:
          "Each linked device holds a copy of your {identity}. Keep every device secure.",
        shareEncryptionDescription:
          "The encrypted file travels between your devices. The introduction service cannot read your recovery phrase or password.",
        shareVerificationDescription:
          "Check all four words on both screens before approving the transfer. This confirms you’re linking the intended device.",
        beginSharing: "Start linking",
        joinSasInstruction:
          "Compare all four words in order on both devices. Approve only when they match.",
        joinMismatchWarning: "If any word differs, stop. Create a new link on a network you trust.",
        joinTransferGate:
          "The transfer starts only after the other device approves. You can cancel before then.",
        transferringTitle: "Sending your encrypted {identity}",
        transferringDescription:
          "Your {identity} is encrypted during transfer. Your password is not sent. Use the original password to unlock it on the other device.",
        shareResultDescription:
          "The other device has saved and checked the encrypted {identity}. Unlock it there with your original password. This linking session has closed.",
        shareResultWarning:
          "Both devices can now use this {identity}. If a device is lost, protect any assets controlled by its keys from a device you trust.",
        joinEnterTitle: "Link from your other device",
        joinCompareTitle: "Compare these four words",
        joinDeniedTitle: "The words didn’t match.",
        joinDeniedDescription:
          "Nothing was transferred. A different code or an interrupted connection can cause this. The session has closed.",
        joinDeniedGuidance:
          "Close the code on the other device and create a fresh link on a network you trust. Compare all four words before approving.",
        typeSeedInstead: "Use a recovery phrase instead",
        renameActionDescription: "Change the name shown on this device. No password is needed.",
        revealSeedAction: "Reveal recovery phrase",
        revealSeedActionDescription: "Enter your password to view your recovery phrase.",
        deleteIdentityAction: "Remove {identity}",
        renameIdentityDescription:
          "This changes only the name on this device. Your keys, recovery phrase, and address stay the same.",
        changePasswordDescription:
          "Choose a new password for this device. Your recovery phrase stays the same.",
        changePasswordSubmit: "Save password",
        revealSeedEyebrow: "Recovery phrase",
        revealSeedTitle: "Enter your password to continue",
        revealSeedDescription:
          "Your password is required each time you reveal the recovery phrase, even when this {identity} is unlocked.",
        revealSeedWarning:
          "Make sure your screen is private. Your recovery phrase will be readable until you hide it or the timer ends.",
        showSeedPhrase: "Reveal recovery phrase",
        revealShownTitle: "Recovery phrase for “{label}”",
        revealShownNote:
          "Write the words down in order. They are cleared from this view when you leave it.",
        autoLockDescription:
          "Your {identity} locks after this period of inactivity and sensitive data is cleared from memory. Enter your password to unlock it again.",
        preparingFlow: "Getting ready…"
      }
    }
  }
});
