/// <reference lib="webworker" />

import { argon2id } from "hash-wasm";

import type { Argon2idParams } from "./argon2.js";

interface ArgonWorkerRequest {
  readonly password: ArrayBuffer;
  readonly salt: ArrayBuffer;
  readonly params: Argon2idParams;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<ArgonWorkerRequest>): void => {
  const password = new Uint8Array(event.data.password);
  const salt = new Uint8Array(event.data.salt);
  void argon2id({
    password,
    salt,
    parallelism: event.data.params.parallelism,
    iterations: event.data.params.iterations,
    memorySize: event.data.params.memKiB,
    hashLength: 32,
    outputType: "binary"
  })
    .then((result) => {
      const key = result instanceof Uint8Array ? result : new Uint8Array(result);
      scope.postMessage({ ok: true, key: key.buffer }, [key.buffer]);
    })
    .catch(() => {
      scope.postMessage({ ok: false });
    })
    .finally(() => {
      password.fill(0);
      salt.fill(0);
    });
};

export {};
