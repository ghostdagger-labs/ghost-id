import { sha256 } from "@noble/hashes/sha2.js";
import { expect } from "bun:test";

import type {
  Argon2idDeriver,
  Argon2idParams,
  BlockchainAdapter,
  BroadcastChannelLike,
  Clock,
  DerivedPublicData,
  GhostIdConfig,
  GhostIdErrorCode,
  LifecycleEventSource,
  RandomSource,
  Scheduler,
  SecretInput
} from "../src/index.js";
import { MemoryIdentityStore } from "../src/index.js";
import { GhostIdError } from "../src/errors.js";
import { toHex } from "../src/utils.js";

export const VECTOR_MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
export const SECOND_MNEMONIC =
  "legal winner thank year wave sausage worth useful legal winner thank yellow";
export const STRONG_PASSWORD = "correct horse battery staple! 2026";
export const NEXT_PASSWORD = "marble orchard galaxy lantern! 2048";

function concat(...parts: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

export class FastArgon2idDeriver implements Argon2idDeriver {
  calls = 0;

  deriveKey(password: Uint8Array, salt: Uint8Array, params: Argon2idParams): Promise<Uint8Array> {
    this.calls += 1;
    const encodedParams = new TextEncoder().encode(
      `${params.memKiB}:${params.iterations}:${params.parallelism}`
    );
    return Promise.resolve(sha256(concat(password, salt, encodedParams)));
  }
}

/** A deliberately non-cooperative deriver used to prove callers check cancellation after awaits. */
export class DeferredArgon2idDeriver implements Argon2idDeriver {
  readonly signals: Array<AbortSignal | undefined> = [];
  readonly #pending: Array<{
    readonly key: Uint8Array;
    readonly resolve: (key: Uint8Array) => void;
  }> = [];
  readonly #waiters: Array<{ readonly count: number; readonly resolve: () => void }> = [];

  deriveKey(
    password: Uint8Array,
    salt: Uint8Array,
    params: Argon2idParams,
    signal?: AbortSignal
  ): Promise<Uint8Array> {
    const encodedParams = new TextEncoder().encode(
      `${params.memKiB}:${params.iterations}:${params.parallelism}`
    );
    const key = sha256(concat(password, salt, encodedParams));
    this.signals.push(signal);
    return new Promise((resolve) => {
      this.#pending.push({ key, resolve });
      for (let index = this.#waiters.length - 1; index >= 0; index -= 1) {
        const waiter = this.#waiters[index]!;
        if (this.#pending.length >= waiter.count) {
          this.#waiters.splice(index, 1);
          waiter.resolve();
        }
      }
    });
  }

  waitForPending(count = 1): Promise<void> {
    if (this.#pending.length >= count) return Promise.resolve();
    return new Promise((resolve) => this.#waiters.push({ count, resolve }));
  }

  resolveNext(): void {
    const pending = this.#pending.shift();
    if (!pending) throw new Error("No deferred Argon2id derivation is pending.");
    pending.resolve(pending.key);
  }

  get pending(): number {
    return this.#pending.length;
  }
}

/** Simulates an identity insert which has started but has not become durable yet. */
export class DeferredAddIdentityStore extends MemoryIdentityStore {
  #pending?: {
    readonly identity: Parameters<MemoryIdentityStore["commitIdentityAndSetting"]>[0];
    readonly setting: Parameters<MemoryIdentityStore["commitIdentityAndSetting"]>[1];
    readonly mode: Parameters<MemoryIdentityStore["commitIdentityAndSetting"]>[2];
    readonly signal?: AbortSignal;
    readonly onAbort: () => void;
    readonly resolve: () => void;
    readonly reject: (error: unknown) => void;
  };
  #pendingWaiter?: () => void;

  override commitIdentityAndSetting(
    identity: Parameters<MemoryIdentityStore["commitIdentityAndSetting"]>[0],
    setting: Parameters<MemoryIdentityStore["commitIdentityAndSetting"]>[1],
    mode: Parameters<MemoryIdentityStore["commitIdentityAndSetting"]>[2],
    signal?: AbortSignal
  ): Promise<void> {
    if (this.#pending) return Promise.reject(new Error("An insert is already pending."));
    return new Promise((resolve, reject) => {
      const onAbort = (): void => {
        if (!this.#pending) return;
        this.#pending = undefined;
        reject(new GhostIdError("OPERATION_FAILED", { message: "The operation was cancelled." }));
      };
      this.#pending = { identity, setting, mode, signal, onAbort, resolve, reject };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.#pendingWaiter?.();
      this.#pendingWaiter = undefined;
      if (signal?.aborted) onAbort();
    });
  }

  waitForPendingAdd(): Promise<void> {
    if (this.#pending) return Promise.resolve();
    return new Promise((resolve) => {
      this.#pendingWaiter = resolve;
    });
  }

  async commitPendingAdd(): Promise<void> {
    const pending = this.#pending;
    if (!pending) throw new Error("No identity insert is pending.");
    this.#pending = undefined;
    pending.signal?.removeEventListener("abort", pending.onAbort);
    try {
      await super.commitIdentityAndSetting(
        pending.identity,
        pending.setting,
        pending.mode,
        pending.signal
      );
      pending.resolve();
    } catch (error) {
      pending.reject(error);
    }
  }
}

export class DeterministicRandomSource implements RandomSource {
  static #instances = 0;
  #counter = 1;
  readonly #offset = ++DeterministicRandomSource.#instances * 17;

  bytes(length: number): Uint8Array {
    const output = new Uint8Array(length);
    for (let index = 0; index < length; index += 1) {
      output[index] = (this.#offset + this.#counter + index * 29) & 0xff;
    }
    this.#counter += 1;
    return output;
  }
}

function publicData(
  secret: SecretInput,
  options?: { account?: number; index?: number }
): DerivedPublicData {
  const digest = sha256(secret.bytes);
  const publicKey = new Uint8Array(33);
  publicKey[0] = 2;
  publicKey.set(digest, 1);
  const account = options?.account ?? 0;
  const index = options?.index ?? 0;
  return {
    publicKey,
    address: `test:${toHex(digest).toLowerCase()}:${account}:${index}`,
    path: `m/44'/1'/${account}'/0/${index}`
  };
}

export class TestAdapter implements BlockchainAdapter {
  readonly chainId = "test:chain";
  lastSecretView?: Uint8Array;
  lastPublicKey?: Uint8Array;
  deriveCalls = 0;
  signCalls = 0;

  derivePublic(
    secret: SecretInput,
    options?: { account?: number; index?: number }
  ): Promise<DerivedPublicData> {
    this.deriveCalls += 1;
    this.lastSecretView = secret.bytes;
    const result = publicData(secret, options);
    this.lastPublicKey = new Uint8Array(result.publicKey);
    return Promise.resolve(result);
  }

  signMessage(
    secret: SecretInput,
    message: Uint8Array,
    options?: { account?: number; index?: number }
  ): Promise<string> {
    this.signCalls += 1;
    this.lastSecretView = secret.bytes;
    const derived = publicData(secret, options);
    this.lastPublicKey = new Uint8Array(derived.publicKey);
    return Promise.resolve(toHex(sha256(concat(derived.publicKey, message))));
  }

  verifyMessage(publicKey: Uint8Array, message: Uint8Array, signature: string): Promise<boolean> {
    return Promise.resolve(toHex(sha256(concat(publicKey, message))) === signature);
  }
}

export class ManualTime implements Clock, Scheduler {
  nowMs = Date.parse("2026-09-11T12:00:00.000Z");
  #nextId = 1;
  readonly #tasks = new Map<number, { readonly due: number; readonly callback: () => void }>();

  now(): number {
    return this.nowMs;
  }

  setTimeout(callback: () => void, delayMs: number): unknown {
    const id = this.#nextId++;
    this.#tasks.set(id, { due: this.nowMs + delayMs, callback });
    return id;
  }

  clearTimeout(handle: unknown): void {
    if (typeof handle === "number") this.#tasks.delete(handle);
  }

  advance(milliseconds: number): void {
    this.nowMs += milliseconds;
    const due = [...this.#tasks.entries()]
      .filter(([, task]) => task.due <= this.nowMs)
      .sort((left, right) => left[1].due - right[1].due);
    for (const [id, task] of due) {
      this.#tasks.delete(id);
      task.callback();
    }
  }

  get pending(): number {
    return this.#tasks.size;
  }
}

export class TestLifecycleSource implements LifecycleEventSource {
  visibilityState = "visible";
  readonly #listeners = new Map<string, Set<EventListener>>();

  addEventListener(type: string, listener: EventListener): void {
    const listeners = this.#listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.#listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.#listeners.get(type)?.delete(listener);
  }

  dispatch(type: string): void {
    for (const listener of this.#listeners.get(type) ?? []) listener(new Event(type));
  }

  listenerCount(type: string): number {
    return this.#listeners.get(type)?.size ?? 0;
  }
}

class TestBroadcastChannel implements BroadcastChannelLike {
  static readonly channels = new Map<string, Set<TestBroadcastChannel>>();
  readonly #name: string;
  readonly #listeners = new Set<EventListener>();

  constructor(name: string) {
    this.#name = name;
    const peers = TestBroadcastChannel.channels.get(name) ?? new Set();
    peers.add(this);
    TestBroadcastChannel.channels.set(name, peers);
  }

  postMessage(message: unknown): void {
    for (const peer of TestBroadcastChannel.channels.get(this.#name) ?? []) {
      if (peer === this) continue;
      queueMicrotask(() => {
        const event = { data: structuredClone(message) } as MessageEvent<unknown>;
        for (const listener of peer.#listeners) listener(event);
      });
    }
  }

  addEventListener(_type: "message", listener: EventListener): void {
    this.#listeners.add(listener);
  }

  removeEventListener(_type: "message", listener: EventListener): void {
    this.#listeners.delete(listener);
  }

  close(): void {
    TestBroadcastChannel.channels.get(this.#name)?.delete(this);
    this.#listeners.clear();
  }

  static reset(): void {
    TestBroadcastChannel.channels.clear();
  }
}

export function baseConfig(overrides: Partial<GhostIdConfig> = {}): GhostIdConfig & {
  readonly adapter: TestAdapter;
  readonly store: MemoryIdentityStore;
  readonly time: ManualTime;
  readonly deriver: FastArgon2idDeriver;
} {
  const adapter = new TestAdapter();
  const store = new MemoryIdentityStore();
  const time = new ManualTime();
  const deriver = new FastArgon2idDeriver();
  return {
    appId: "com.example.ghostid",
    adapters: [adapter],
    defaultChainId: adapter.chainId,
    store,
    clock: time,
    scheduler: time,
    keystore: { deriver, random: new DeterministicRandomSource() },
    broadcastChannelFactory: (name) => new TestBroadcastChannel(name),
    ...overrides,
    adapter,
    time,
    deriver
  } as GhostIdConfig & {
    readonly adapter: TestAdapter;
    readonly store: MemoryIdentityStore;
    readonly time: ManualTime;
    readonly deriver: FastArgon2idDeriver;
  };
}

export async function flushAsync(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

export async function expectGhostError(
  promise: Promise<unknown>,
  code: GhostIdErrorCode
): Promise<GhostIdError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GhostIdError);
    expect(error).toMatchObject({ code });
    return error as GhostIdError;
  }
  throw new Error(`Expected ${code}`);
}

export function resetBroadcastChannels(): void {
  TestBroadcastChannel.reset();
}
