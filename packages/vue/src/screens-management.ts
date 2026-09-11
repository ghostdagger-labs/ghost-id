import {
  computed,
  defineComponent,
  h,
  onBeforeUnmount,
  ref,
  type Component,
  type PropType
} from "vue";
import { formatGhostIdCopy } from "./config.js";
import { useGhostId } from "./context.js";
import { GhostIdButton, PasswordField, ScreenFrame as TypedScreenFrame } from "./primitives.js";
import {
  defaultPasswordAssessor,
  usePasswordAssessment,
  type PasswordAssessor
} from "./password.js";
import { SeedRevealControl, SeedWords } from "./seed.js";
import type { AutoLockPolicyLike, IdentitySummaryLike } from "./types.js";

const ScreenFrame = TypedScreenFrame as Component;

const operationProps = {
  busy: Boolean,
  error: {
    type: [String, Object] as PropType<string | { message?: string } | undefined>,
    default: undefined
  }
};

export const IdentityHome = defineComponent({
  name: "GhostIdIdentityHome",
  props: {
    ...operationProps,
    identity: { type: Object as PropType<IdentitySummaryLike>, required: true }
  },
  emits: ["rename", "change-password", "reveal-seed", "auto-lock", "delete", "back"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    return () =>
      h(
        ScreenFrame,
        {
          part: "identity-home",
          title: props.identity.label,
          description: formatGhostIdCopy(
            config.copy.strings.identityHomeDescription,
            config.terminology
          ),
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () =>
            slots.default?.({ identity: props.identity }) ?? [
              h("dl", { "data-ghostid-part": "identity-overview" }, [
                h("dt", config.copy.strings.statusLabel),
                h(
                  "dd",
                  { "data-ghostid-part": "identity-status" },
                  config.copy.strings.encryptedOnDevice
                ),
                props.identity.fingerprint
                  ? [
                      h("dt", config.copy.strings.fingerprintLabel),
                      h(
                        "dd",
                        { "data-ghostid-part": "identity-fingerprint" },
                        props.identity.fingerprint
                      )
                    ]
                  : undefined,
                props.identity.createdAt
                  ? [
                      h("dt", config.copy.strings.createdLabel),
                      h(
                        "dd",
                        h("time", { datetime: props.identity.createdAt }, props.identity.createdAt)
                      )
                    ]
                  : undefined,
                props.identity.lastAccess
                  ? [
                      h("dt", config.copy.strings.lastUsedLabel),
                      h(
                        "dd",
                        h(
                          "time",
                          { datetime: props.identity.lastAccess },
                          props.identity.lastAccess
                        )
                      )
                    ]
                  : undefined
              ]),
              props.identity.publicProfile?.addresses.length
                ? h(
                    "ul",
                    { "data-ghostid-part": "address-list" },
                    props.identity.publicProfile.addresses.map((entry) =>
                      h(
                        "li",
                        {
                          key: `${entry.chainId}:${entry.address}`,
                          "data-ghostid-part": "address-item"
                        },
                        [
                          h("span", { "data-ghostid-part": "chain-name" }, entry.chainId),
                          h("code", { "data-ghostid-part": "address" }, entry.address)
                        ]
                      )
                    )
                  )
                : undefined,
              h(
                "nav",
                {
                  "aria-label": formatGhostIdCopy(
                    config.copy.strings.managementAriaLabel,
                    config.terminology
                  ),
                  "data-ghostid-part": "management-actions"
                },
                [
                  h(
                    GhostIdButton,
                    {
                      part: "rename-action",
                      disabled: props.busy,
                      onClick: () => emit("rename")
                    },
                    () => config.copy.strings.renameAction
                  ),
                  h(
                    GhostIdButton,
                    {
                      part: "change-password-action",
                      disabled: props.busy,
                      onClick: () => emit("change-password")
                    },
                    () => config.copy.strings.changePasswordAction
                  ),
                  h(
                    GhostIdButton,
                    {
                      part: "reveal-seed-action",
                      disabled: props.busy,
                      onClick: () => emit("reveal-seed")
                    },
                    () => config.copy.strings.revealSeedAction
                  ),
                  h(
                    GhostIdButton,
                    {
                      part: "auto-lock-action",
                      disabled: props.busy,
                      onClick: () => emit("auto-lock")
                    },
                    () => config.copy.strings.autoLockAction
                  ),
                  h(
                    GhostIdButton,
                    {
                      part: "delete-action",
                      disabled: props.busy,
                      onClick: () => emit("delete")
                    },
                    () =>
                      formatGhostIdCopy(
                        config.copy.strings.deleteIdentityAction,
                        config.terminology
                      )
                  )
                ]
              )
            ],
          actions: () =>
            slots.actions?.() ??
            h(
              GhostIdButton,
              { part: "back-button", disabled: props.busy, onClick: () => emit("back") },
              () => config.copy.actions.back
            )
        }
      );
  }
});

export const RenameIdentity = defineComponent({
  name: "GhostIdRenameIdentity",
  props: { ...operationProps, modelValue: { type: String, required: true } },
  emits: ["update:modelValue", "save", "cancel"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const valid = computed(() => props.modelValue.trim().length > 0);
    return () =>
      h(
        ScreenFrame,
        {
          part: "rename-identity",
          title: formatGhostIdCopy(config.copy.strings.renameIdentityTitle, config.terminology),
          description: config.copy.strings.renameIdentityDescription,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () =>
            h("label", { "data-ghostid-part": "field-label" }, [
              formatGhostIdCopy(config.copy.strings.identityNameLabel, config.terminology),
              h("input", {
                value: props.modelValue,
                required: true,
                autocomplete: "off",
                "data-ghostid-part": "identity-name-input",
                onInput: (event: Event) =>
                  emit("update:modelValue", (event.target as HTMLInputElement).value)
              })
            ]),
          actions: () =>
            slots.actions?.({ valid: valid.value }) ?? [
              h(
                GhostIdButton,
                {
                  part: "cancel-button",
                  disabled: props.busy,
                  onClick: () => emit("cancel")
                },
                () => config.copy.actions.cancel
              ),
              h(
                GhostIdButton,
                {
                  part: "save-button",
                  disabled: !valid.value || props.busy,
                  onClick: () => {
                    if (valid.value) emit("save", props.modelValue.trim());
                  }
                },
                () => config.copy.actions.save
              )
            ]
        }
      );
  }
});

export const ChangePassword = defineComponent({
  name: "GhostIdChangePassword",
  props: {
    ...operationProps,
    currentPassword: { type: String, required: true },
    nextPassword: { type: String, required: true },
    confirmation: { type: String, required: true },
    assess: {
      type: Function as PropType<PasswordAssessor>,
      default: defaultPasswordAssessor
    }
  },
  emits: [
    "update:currentPassword",
    "update:nextPassword",
    "update:confirmation",
    "save",
    "cancel",
    "clear-sensitive"
  ],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const reveal = ref(false);
    const { assessment, pending: assessmentPending } = usePasswordAssessment(
      () => props.nextPassword,
      () => props.assess
    );
    const matches = computed(
      () =>
        props.nextPassword.normalize("NFC") === props.confirmation.normalize("NFC") &&
        props.confirmation.length > 0
    );
    const ready = computed(
      () =>
        props.currentPassword.length > 0 &&
        assessment.value.valid &&
        matches.value &&
        !assessmentPending.value &&
        !props.busy
    );
    const clear = () => {
      reveal.value = false;
      emit("update:currentPassword", "");
      emit("update:nextPassword", "");
      emit("update:confirmation", "");
      emit("clear-sensitive");
    };
    onBeforeUnmount(clear);
    return () =>
      h(
        ScreenFrame,
        {
          part: "change-password",
          title: config.copy.strings.changePasswordTitle,
          description: config.copy.strings.changePasswordDescription,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () => [
            h(PasswordField, {
              modelValue: props.currentPassword,
              label: config.copy.strings.currentPasswordLabel,
              revealed: reveal.value,
              "onUpdate:modelValue": (value: string) => emit("update:currentPassword", value),
              "onUpdate:revealed": (value: boolean) => {
                reveal.value = value;
              }
            }),
            h(PasswordField, {
              modelValue: props.nextPassword,
              label: config.copy.strings.newPasswordLabel,
              revealed: reveal.value,
              autocomplete: "off",
              "onUpdate:modelValue": (value: string) => emit("update:nextPassword", value),
              "onUpdate:revealed": (value: boolean) => {
                reveal.value = value;
              }
            }),
            h(PasswordField, {
              modelValue: props.confirmation,
              label: config.copy.strings.confirmNewPasswordLabel,
              revealed: reveal.value,
              invalid: props.confirmation.length > 0 && !matches.value,
              autocomplete: "off",
              "onUpdate:modelValue": (value: string) => emit("update:confirmation", value),
              "onUpdate:revealed": (value: boolean) => {
                reveal.value = value;
              }
            }),
            h(
              "meter",
              {
                min: 0,
                max: 4,
                value: assessment.value.score ?? 0,
                "data-ghostid-part": "strength-meter",
                "aria-label": config.copy.strings.newPasswordStrengthLabel
              },
              String(assessment.value.score ?? 0)
            ),
            assessment.value.message
              ? h(
                  "p",
                  { role: "status", "data-ghostid-part": "password-guidance" },
                  assessment.value.message
                )
              : undefined
          ],
          actions: () =>
            slots.actions?.({ ready: ready.value }) ?? [
              h(
                GhostIdButton,
                {
                  part: "cancel-button",
                  disabled: props.busy,
                  onClick: () => {
                    clear();
                    emit("cancel");
                  }
                },
                () => config.copy.actions.cancel
              ),
              h(
                GhostIdButton,
                {
                  part: "save-button",
                  disabled: !ready.value,
                  onClick: () => {
                    if (ready.value)
                      emit("save", { current: props.currentPassword, next: props.nextPassword });
                  }
                },
                () => config.copy.actions.save
              )
            ]
        }
      );
  }
});

export const RevealSeed = defineComponent({
  name: "GhostIdRevealSeed",
  props: {
    ...operationProps,
    password: { type: String, required: true },
    words: { type: Array as PropType<readonly string[]>, default: () => [] }
  },
  emits: ["update:password", "request", "hide", "done", "clear-sensitive"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const passwordRevealed = ref(false);
    const seedRevealed = ref(false);
    const clear = () => {
      passwordRevealed.value = false;
      seedRevealed.value = false;
      emit("update:password", "");
      emit("hide");
      emit("clear-sensitive");
    };
    onBeforeUnmount(clear);
    return () =>
      h(
        ScreenFrame,
        {
          part: "reveal-seed",
          title: config.copy.strings.revealSeedTitle,
          description: config.copy.seedWarning,
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () =>
            props.words.length
              ? [
                  h(
                    "p",
                    { role: "note", "data-ghostid-part": "seed-warning" },
                    config.copy.seedWarning
                  ),
                  h(SeedWords, { words: props.words, revealed: seedRevealed.value }),
                  h(SeedRevealControl, {
                    modelValue: seedRevealed.value,
                    "onUpdate:modelValue": (value: boolean) => {
                      seedRevealed.value = value;
                      if (!value) emit("hide");
                    }
                  })
                ]
              : [
                  h(
                    "p",
                    { "data-ghostid-part": "fresh-password-requirement" },
                    formatGhostIdCopy(
                      config.copy.strings.freshPasswordRequirement,
                      config.terminology
                    )
                  ),
                  h(PasswordField, {
                    modelValue: props.password,
                    label: config.copy.strings.passwordLabel,
                    revealed: passwordRevealed.value,
                    "onUpdate:modelValue": (value: string) => emit("update:password", value),
                    "onUpdate:revealed": (value: boolean) => {
                      passwordRevealed.value = value;
                    }
                  })
                ],
          actions: () =>
            slots.actions?.({ hasSeed: props.words.length > 0, revealed: seedRevealed.value }) ??
            (props.words.length
              ? h(
                  GhostIdButton,
                  {
                    part: "done-button",
                    onClick: () => {
                      clear();
                      emit("done");
                    }
                  },
                  () => config.copy.strings.done
                )
              : h(
                  GhostIdButton,
                  {
                    part: "reveal-button",
                    disabled: !props.password || props.busy,
                    onClick: () => emit("request", props.password)
                  },
                  () => config.copy.actions.reveal
                ))
        }
      );
  }
});

export const AutoLockSettings = defineComponent({
  name: "GhostIdAutoLockSettings",
  props: {
    ...operationProps,
    modelValue: { type: Object as PropType<AutoLockPolicyLike | null>, default: null }
  },
  emits: ["update:modelValue", "save", "cancel"],
  setup(props, { emit, slots }) {
    const { config } = useGhostId();
    const selectedIndex = computed(() => {
      const encoded = JSON.stringify(props.modelValue);
      const index = config.autoLockOptions.findIndex(
        (option) => JSON.stringify(option.policy) === encoded
      );
      return index < 0 ? 0 : index;
    });
    const update = (index: number) =>
      emit("update:modelValue", config.autoLockOptions[index]?.policy ?? null);
    return () =>
      h(
        ScreenFrame,
        {
          part: "auto-lock-settings",
          title: config.copy.strings.autoLockTitle,
          description: formatGhostIdCopy(
            config.copy.strings.autoLockDescription,
            config.terminology
          ),
          error: props.error,
          busy: props.busy
        },
        {
          ...slots,
          default: () =>
            h("label", { "data-ghostid-part": "field-label" }, [
              config.copy.strings.lockAfterLabel,
              h(
                "select",
                {
                  value: String(selectedIndex.value),
                  disabled: props.busy,
                  "data-ghostid-part": "auto-lock-select",
                  onChange: (event: Event) =>
                    update(Number((event.target as HTMLSelectElement).value))
                },
                config.autoLockOptions.map((option, index) =>
                  h(
                    "option",
                    { value: String(index), key: index },
                    slots.option?.({ option, index }) ?? option.label
                  )
                )
              )
            ]),
          actions: () =>
            slots.actions?.() ?? [
              h(
                GhostIdButton,
                {
                  part: "cancel-button",
                  disabled: props.busy,
                  onClick: () => emit("cancel")
                },
                () => config.copy.actions.cancel
              ),
              h(
                GhostIdButton,
                {
                  part: "save-button",
                  disabled: props.busy,
                  onClick: () => emit("save", props.modelValue)
                },
                () => config.copy.actions.save
              )
            ]
        }
      );
  }
});
