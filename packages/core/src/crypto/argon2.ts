import { argon2id } from "hash-wasm";

import { GhostIdError } from "../errors.js";
import { copyBytes, zeroBytes } from "../utils.js";

export interface Argon2idParams {
  readonly memKiB: number;
  readonly iterations: number;
  readonly parallelism: number;
}

export const ARGON2ID_DEFAULTS: Readonly<Argon2idParams> = Object.freeze({
  memKiB: 65_536,
  iterations: 3,
  parallelism: 1
});

export const ARGON2ID_LIMITS = Object.freeze({
  minMemKiB: 19_456,
  maxMemKiB: 262_144,
  minIterations: 2,
  maxIterations: 10,
  minParallelism: 1,
  maxParallelism: 4
});

export interface Argon2idDeriver {
  deriveKey(
    password: Uint8Array,
    salt: Uint8Array,
    params: Argon2idParams,
    signal?: AbortSignal
  ): Promise<Uint8Array>;
}

function aborted(): GhostIdError {
  return new GhostIdError("OPERATION_FAILED", { message: "The operation was cancelled." });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw aborted();
}

export function resolveArgon2idParams(input: Partial<Argon2idParams> = {}): Argon2idParams {
  const params = {
    memKiB: input.memKiB ?? ARGON2ID_DEFAULTS.memKiB,
    iterations: input.iterations ?? ARGON2ID_DEFAULTS.iterations,
    parallelism: input.parallelism ?? ARGON2ID_DEFAULTS.parallelism
  };
  assertArgon2idParams(params);
  return Object.freeze(params);
}

export function assertArgon2idParams(params: Argon2idParams): void {
  const { memKiB, iterations, parallelism } = params;
  if (
    !Number.isSafeInteger(memKiB) ||
    !Number.isSafeInteger(iterations) ||
    !Number.isSafeInteger(parallelism) ||
    memKiB < ARGON2ID_LIMITS.minMemKiB ||
    memKiB > ARGON2ID_LIMITS.maxMemKiB ||
    iterations < ARGON2ID_LIMITS.minIterations ||
    iterations > ARGON2ID_LIMITS.maxIterations ||
    parallelism < ARGON2ID_LIMITS.minParallelism ||
    parallelism > ARGON2ID_LIMITS.maxParallelism
  ) {
    throw new GhostIdError("KEYSTORE_MALFORMED");
  }
}

export class HashWasmArgon2idDeriver implements Argon2idDeriver {
  async deriveKey(
    password: Uint8Array,
    salt: Uint8Array,
    params: Argon2idParams,
    signal?: AbortSignal
  ): Promise<Uint8Array> {
    assertArgon2idParams(params);
    throwIfAborted(signal);
    const result = await argon2id({
      password,
      salt,
      parallelism: params.parallelism,
      iterations: params.iterations,
      memorySize: params.memKiB,
      hashLength: 32,
      outputType: "binary"
    });
    const bytes = result instanceof Uint8Array ? result : new Uint8Array(result);
    if (signal?.aborted) {
      zeroBytes(bytes);
      throw aborted();
    }
    if (bytes.byteLength !== 32) {
      zeroBytes(bytes);
      throw new GhostIdError("OPERATION_FAILED");
    }
    return bytes;
  }
}

interface ArgonWorkerResponse {
  readonly ok: boolean;
  readonly key?: ArrayBuffer;
}

export type WorkerFactory = () => Worker;

/** A fresh worker is created for each derivation and is always terminated. */
export class WorkerArgon2idDeriver implements Argon2idDeriver {
  readonly #factory: WorkerFactory;

  constructor(
    factory: WorkerFactory = () =>
      new Worker(new URL("./argon2.worker.js", import.meta.url), {
        type: "module",
        name: "ghostid-argon2id"
      })
  ) {
    this.#factory = factory;
  }

  deriveKey(
    password: Uint8Array,
    salt: Uint8Array,
    params: Argon2idParams,
    signal?: AbortSignal
  ): Promise<Uint8Array> {
    assertArgon2idParams(params);
    throwIfAborted(signal);
    const passwordCopy = copyBytes(password);
    const saltCopy = copyBytes(salt);
    let worker: Worker;
    try {
      worker = this.#factory();
    } catch (error) {
      zeroBytes(passwordCopy);
      zeroBytes(saltCopy);
      throw error;
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = (): void => {
        signal?.removeEventListener("abort", onAbort);
        worker.onmessage = null;
        worker.onerror = null;
        try {
          worker.terminate();
        } catch {
          // A failed best-effort worker termination must never strand the
          // derivation promise after it has otherwise reached a terminal path.
        }
        zeroBytes(passwordCopy);
        zeroBytes(saltCopy);
      };
      const finish = (result: { readonly key: Uint8Array } | { readonly error: unknown }): void => {
        if (settled) {
          if ("key" in result) zeroBytes(result.key);
          return;
        }
        settled = true;
        cleanup();
        if ("key" in result) resolve(result.key);
        else reject(result.error);
      };
      const onAbort = (): void => {
        finish({ error: aborted() });
      };
      worker.onmessage = (event: MessageEvent<ArgonWorkerResponse>): void => {
        if (!event.data.ok || !event.data.key) {
          finish({ error: new GhostIdError("OPERATION_FAILED") });
          return;
        }
        const key = new Uint8Array(event.data.key);
        if (signal?.aborted) {
          zeroBytes(key);
          finish({ error: aborted() });
          return;
        }
        if (key.byteLength !== 32) {
          finish({ error: new GhostIdError("OPERATION_FAILED") });
          zeroBytes(key);
          return;
        }
        finish({ key });
      };
      worker.onerror = (event): void => {
        event.preventDefault();
        finish({ error: new GhostIdError("OPERATION_FAILED") });
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      if (signal?.aborted) {
        onAbort();
        return;
      }
      try {
        worker.postMessage(
          {
            password: passwordCopy.buffer,
            salt: saltCopy.buffer,
            params
          },
          [passwordCopy.buffer, saltCopy.buffer]
        );
      } catch (error) {
        finish({ error });
      }
    });
  }
}

export function createDefaultArgon2idDeriver(): Argon2idDeriver {
  return typeof Worker === "function" ? new WorkerArgon2idDeriver() : new HashWasmArgon2idDeriver();
}
