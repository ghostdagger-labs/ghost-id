import { GhostIdError } from "./errors.js";
import type { JsonValue, PublicMetadata } from "./types.js";

export const MAX_METADATA_BYTES = 16 * 1024;
export const MAX_TRANSFER_BYTES = 256 * 1024;
export const IDENTITY_ID_PATTERN = /^identity_[A-F0-9]{64}$/u;
export const FINGERPRINT_PATTERN = /^[A-F0-9]{8}$/u;
export const MASTER_PUBLIC_KEY_PATTERN = /^(02|03)[A-F0-9]{64}$/u;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function utf8(value: string): Uint8Array {
  return encoder.encode(value);
}

export function decodeUtf8(value: Uint8Array): string {
  return decoder.decode(value);
}

export function toHex(value: Uint8Array): string {
  let result = "";
  for (const byte of value) result += byte.toString(16).padStart(2, "0");
  return result.toUpperCase();
}

export function fromHex(value: string): Uint8Array {
  if (value.length % 2 !== 0 || !/^[A-Fa-f0-9]*$/u.test(value)) {
    throw new GhostIdError("KEYSTORE_MALFORMED");
  }
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

export function base64UrlEncode(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

export function base64UrlDecode(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/u.test(value) || value.includes("=")) {
    throw new GhostIdError("KEYSTORE_MALFORMED");
  }
  const remainder = value.length % 4;
  if (remainder === 1) throw new GhostIdError("KEYSTORE_MALFORMED");
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - remainder) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    if (base64UrlEncode(bytes) !== value) throw new Error("non-canonical base64url");
    return bytes;
  } catch (error) {
    throw new GhostIdError("KEYSTORE_MALFORMED", { cause: error });
  }
}

export function canonicalizeJson(value: JsonValue): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    if (typeof value === "string" && !isWellFormedUnicode(value)) {
      throw new TypeError("RFC 8785 requires well-formed Unicode strings");
    }
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("RFC 8785 only permits finite numbers");
    return JSON.stringify(value);
  }
  if (isJsonArray(value)) return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  const record = value as Readonly<Record<string, JsonValue>>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => {
      if (!isWellFormedUnicode(key))
        throw new TypeError("RFC 8785 requires well-formed Unicode keys");
      return `${JSON.stringify(key)}:${canonicalizeJson(record[key]!)}`;
    })
    .join(",")}}`;
}

function isJsonArray(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function cloneAndValidateJson(
  value: unknown,
  seen: Set<object>,
  path: string,
  depth = 0
): JsonValue {
  // Enforce a structural ceiling before descending. The 16 KiB serialized cap
  // alone is not sufficient protection against stack-exhausting nested input.
  if (depth > 64) {
    throw new GhostIdError("METADATA_INVALID", {
      message: "Metadata nesting exceeds 64 levels."
    });
  }
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (!isWellFormedUnicode(value)) {
      throw new GhostIdError("METADATA_INVALID", {
        message: `Metadata contains invalid Unicode at ${path}.`
      });
    }
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new GhostIdError("METADATA_INVALID", {
        message: `Metadata contains a non-finite number at ${path}.`
      });
    return value;
  }
  if (typeof value !== "object") {
    throw new GhostIdError("METADATA_INVALID", {
      message: `Metadata contains an unsupported value at ${path}.`
    });
  }
  if (seen.has(value))
    throw new GhostIdError("METADATA_INVALID", { message: "Metadata must not contain cycles." });
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const ownKeys = Reflect.ownKeys(value);
      if (
        ownKeys.some(
          (key) => typeof key === "symbol" || (key !== "length" && !/^(0|[1-9][0-9]*)$/u.test(key))
        ) ||
        ownKeys.length !== value.length + 1
      ) {
        throw new GhostIdError("METADATA_INVALID", {
          message: `Metadata contains an unsupported array at ${path}.`
        });
      }
      const output: JsonValue[] = [];
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
          throw new GhostIdError("METADATA_INVALID", {
            message: `Metadata contains an accessor or sparse item at ${path}[${index}].`
          });
        }
        output.push(cloneAndValidateJson(descriptor.value, seen, `${path}[${index}]`, depth + 1));
      }
      return output;
    }
    const prototype = Object.getPrototypeOf(value) as object | null;
    if (prototype !== Object.prototype && prototype !== null) {
      throw new GhostIdError("METADATA_INVALID", {
        message: `Metadata must contain plain objects at ${path}.`
      });
    }
    const output: Record<string, JsonValue> = Object.create(null) as Record<string, JsonValue>;
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key === "symbol") {
        throw new GhostIdError("METADATA_INVALID", {
          message: `Metadata contains a symbol key at ${path}.`
        });
      }
      if (!isWellFormedUnicode(key)) {
        throw new GhostIdError("METADATA_INVALID", {
          message: `Metadata contains an invalid Unicode key at ${path}.`
        });
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
        throw new GhostIdError("METADATA_INVALID", {
          message: `Metadata contains an accessor or hidden property at ${path}.${key}.`
        });
      }
      output[key] = cloneAndValidateJson(descriptor.value, seen, `${path}.${key}`, depth + 1);
    }
    return output;
  } finally {
    seen.delete(value);
  }
}

export function validateMetadata(value: Readonly<Record<string, unknown>> = {}): PublicMetadata {
  const cloned = cloneAndValidateJson(value, new Set(), "metadata");
  if (Array.isArray(cloned) || cloned === null || typeof cloned !== "object") {
    throw new GhostIdError("METADATA_INVALID");
  }
  if (utf8(canonicalizeJson(cloned)).byteLength > MAX_METADATA_BYTES) {
    throw new GhostIdError("METADATA_INVALID", { message: "Metadata exceeds 16 KiB." });
  }
  return deepFreeze(cloned) as PublicMetadata;
}

export function deepClone<T>(value: T): T {
  return cloneValue(value, new Map<object, unknown>());
}

function cloneValue<T>(value: T, seen: Map<object, unknown>): T {
  if (value instanceof GhostIdError) {
    return new GhostIdError(value.code, {
      message: value.message,
      retryable: value.retryable,
      context: value.context ? { ...value.context } : undefined
    }) as T;
  }
  if (value instanceof Uint8Array) return new Uint8Array(value) as T;
  if (value === null || typeof value !== "object") return value;
  const existing = seen.get(value);
  if (existing !== undefined) return existing as T;
  if (Array.isArray(value)) {
    const output: unknown[] = [];
    seen.set(value, output);
    for (const item of value) output.push(cloneValue(item, seen));
    return output as T;
  }
  const objectValue = value as object;
  const output: Record<string, unknown> =
    Object.getPrototypeOf(objectValue) === null
      ? (Object.create(null) as Record<string, unknown>)
      : {};
  seen.set(objectValue, output);
  for (const [key, item] of Object.entries(objectValue)) output[key] = cloneValue(item, seen);
  return output as T;
}

export function isWellFormedUnicode(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

export function deepFreeze<T>(value: T): Readonly<T> {
  if (value instanceof Uint8Array) return value;
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value as Record<string, unknown>)) deepFreeze(item);
  }
  return value;
}

export function normalizeLabel(value: string): string {
  const label = value.trim();
  if (
    label.length === 0 ||
    !isWellFormedUnicode(label) ||
    [...label].length > 128 ||
    utf8(label).byteLength > 512
  ) {
    throw new GhostIdError("LABEL_INVALID");
  }
  return label;
}

export function assertIsoTimestamp(value: string): void {
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString() !== value) {
    throw new GhostIdError("TRANSFER_INVALID");
  }
}

export function copyBytes(value: Uint8Array): Uint8Array {
  return new Uint8Array(value);
}

export function zeroBytes(value: Uint8Array | undefined): void {
  // A transferred ArrayBuffer detaches the sender's view. Its byteLength is
  // then zero and TypedArray#fill may throw in some runtimes. Ownership has
  // already moved to the receiver, which is responsible for clearing it.
  if (!value || value.byteLength === 0) return;
  value.fill(0);
}

export function messageBytes(value: string | Uint8Array): Uint8Array {
  return typeof value === "string" ? utf8(value) : copyBytes(value);
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}
