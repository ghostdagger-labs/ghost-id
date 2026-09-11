import {
  defineComponent,
  h,
  inject,
  onBeforeUnmount,
  onMounted,
  provide,
  shallowRef,
  type InjectionKey,
  type PropType
} from "vue";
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
    flowFactories: { type: Object as PropType<GhostIdFlowFactories>, default: () => ({}) },
    disposeOnUnmount: { type: Boolean, default: true }
  },
  setup(props, { attrs, slots }) {
    // Resolve once. A developer changes behavior by remounting a provider, which also
    // guarantees that timers, subscriptions, pairing sessions, and secrets are torn down.
    const config = resolveGhostIdUiConfig(props.config);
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
    return () =>
      h(
        "div",
        {
          ...attrs,
          "data-ghostid-part": "provider",
          onKeydownCapture: activity,
          onPointerdownCapture: activity
        },
        slots.default?.({ client: props.client, snapshot: snapshot.value, config })
      );
  }
});

export function useGhostId<ClientSnapshot = unknown>(): GhostIdVueContext<ClientSnapshot> {
  const context = inject(contextKey);
  if (!context) throw new Error("GhostID composables must be used inside <GhostIdProvider>.");
  return context as GhostIdVueContext<ClientSnapshot>;
}
