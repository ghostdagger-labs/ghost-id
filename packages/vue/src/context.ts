import {
  defineComponent,
  h,
  inject,
  onBeforeUnmount,
  onMounted,
  provide,
  shallowReactive,
  shallowReadonly,
  shallowRef,
  watchEffect,
  type InjectionKey,
  type PropType
} from "vue";
import type {
  GhostIdColorScheme,
  GhostIdContentPreset,
  GhostIdThemePreset
} from "@ghostid/ui-contract";
import { resolveGhostIdUiConfig } from "./config.js";
import type {
  GhostIdClientLike,
  GhostIdFlowFactories,
  GhostIdUiConfig,
  GhostIdVueContext
} from "./types.js";

const contextKey: InjectionKey<GhostIdVueContext> = Symbol("GhostIdVueContext");

function unsubscribe(subscription: (() => void) | { unsubscribe(): void } | undefined): void {
  if (typeof subscription === "function") subscription();
  else subscription?.unsubscribe();
}

export const GhostIdProvider = defineComponent({
  name: "GhostIdProvider",
  inheritAttrs: false,
  props: {
    client: { type: Object as PropType<GhostIdClientLike>, required: true },
    config: { type: Object as PropType<GhostIdUiConfig>, default: () => ({}) },
    theme: { type: Object as PropType<GhostIdThemePreset>, default: undefined },
    content: {
      type: [Object, Array] as PropType<GhostIdContentPreset | readonly GhostIdContentPreset[]>,
      default: undefined
    },
    colorScheme: { type: String as PropType<GhostIdColorScheme>, default: undefined },
    flowFactories: { type: Object as PropType<GhostIdFlowFactories>, default: () => ({}) },
    disposeOnUnmount: { type: Boolean, default: true }
  },
  setup(props, { attrs, slots }) {
    const contentLayers = () => {
      const presets = props.content
        ? Array.isArray(props.content)
          ? props.content
          : [props.content]
        : [];
      return [props.theme?.content, ...presets.map((preset) => preset.content)];
    };
    // Behavioral settings are intentionally captured once. Presentation is updated below
    // without replacing the client, active flows, subscriptions, timers, or secrets.
    const initialConfig = resolveGhostIdUiConfig(props.config, contentLayers());
    const mutableConfig = shallowReactive({ ...initialConfig });
    const config = shallowReadonly(mutableConfig);
    watchEffect(() => {
      const next = resolveGhostIdUiConfig(props.config, contentLayers());
      mutableConfig.terminology = next.terminology;
      mutableConfig.copyValues = next.copyValues;
      mutableConfig.copy = next.copy;
    });
    const snapshot = shallowRef(props.client.snapshot());
    const event = shallowRef<unknown>();
    const clientFactories: GhostIdFlowFactories = {
      ...(props.client.createIdentityFlow
        ? { create: () => props.client.createIdentityFlow!() }
        : {}),
      ...(props.client.createRestoreFlow
        ? { restore: () => props.client.createRestoreFlow!() }
        : {}),
      ...(props.client.createUnlockFlow ? { unlock: () => props.client.createUnlockFlow!() } : {}),
      ...(props.client.createShareFlow ? { share: () => props.client.createShareFlow!() } : {}),
      ...(props.client.createJoinFlow ? { join: () => props.client.createJoinFlow!() } : {}),
      ...(props.client.createManagementFlow
        ? { identity: () => props.client.createManagementFlow!() }
        : {})
    };
    const context: GhostIdVueContext = {
      client: props.client,
      config,
      snapshot,
      event,
      flowFactories: Object.freeze({ ...clientFactories, ...props.flowFactories })
    };
    provide(contextKey, context);

    let subscription: (() => void) | { unsubscribe(): void } | undefined;
    onMounted(() => {
      snapshot.value = props.client.snapshot();
      // Initialization failures are reflected by the client snapshot. Consume the
      // promise here so a host that relies on rendered error states never gets an
      // unrelated unhandled-rejection event from mounting the provider.
      void props.client.ready?.().catch(() => undefined);
      subscription = props.client.subscribe((next, nextEvent) => {
        snapshot.value = next;
        event.value = nextEvent;
      });
    });
    onBeforeUnmount(() => {
      unsubscribe(subscription);
      subscription = undefined;
      if (props.disposeOnUnmount) {
        try {
          void Promise.resolve(props.client.dispose()).catch(() => undefined);
        } catch {
          // Teardown is best-effort and must not leak through Vue's unmount boundary.
        }
      }
    });

    const activity = () => props.client.recordActivity();
    return () => {
      const presentationAttributes: Record<string, string> = {};
      if (props.theme) {
        presentationAttributes["data-ghostid-theme"] = props.theme.id;
        presentationAttributes["data-ghostid-color-scheme"] = props.colorScheme ?? "light";
      } else if (props.colorScheme) {
        presentationAttributes["data-ghostid-color-scheme"] = props.colorScheme;
      }
      return h(
        "div",
        {
          ...attrs,
          "data-ghostid-part": "provider",
          ...presentationAttributes,
          onKeydownCapture: activity,
          onPointerdownCapture: activity
        },
        slots.default?.({ client: props.client, snapshot: snapshot.value, config })
      );
    };
  }
});

export function useGhostId<ClientSnapshot = unknown>(): GhostIdVueContext<ClientSnapshot> {
  const context = inject(contextKey);
  if (!context) throw new Error("GhostID composables must be used inside <GhostIdProvider>.");
  return context as GhostIdVueContext<ClientSnapshot>;
}
