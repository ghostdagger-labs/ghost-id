const BASE64URL_PATTERN = /^[A-Za-z0-9_-]*$/u;

export class CanonicalJsonError extends TypeError {
  public constructor(message: string) {
    super(message);
    this.name = "CanonicalJsonError";
  }
}

function assertUnicodeScalarString(value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!Number.isFinite(next) || next < 0xdc00 || next > 0xdfff) {
        throw new CanonicalJsonError("JSON strings must not contain lone UTF-16 surrogates.");
      }
      index += 1;
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      throw new CanonicalJsonError("JSON strings must not contain lone UTF-16 surrogates.");
    }
  }
}

function serializeCanonical(value: unknown, ancestors: Set<object>): string {
  if (value === null) return "null";

  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "string": {
      assertUnicodeScalarString(value);
      return JSON.stringify(value) as string;
    }
    case "number": {
      if (!Number.isFinite(value)) {
        throw new CanonicalJsonError("Canonical JSON only supports finite numbers.");
      }
      return JSON.stringify(value) as string;
    }
    case "object":
      break;
    default:
      throw new CanonicalJsonError(`Unsupported JSON value type: ${typeof value}.`);
  }

  const object = value as object;
  if (ancestors.has(object)) {
    throw new CanonicalJsonError("Canonical JSON does not support cyclic values.");
  }

  ancestors.add(object);
  try {
    if (Array.isArray(object)) {
      const items: string[] = [];
      for (let index = 0; index < object.length; index += 1) {
        if (!Object.hasOwn(object, index)) {
          throw new CanonicalJsonError("Canonical JSON arrays must not contain holes.");
        }
        items.push(serializeCanonical(object[index], ancestors));
      }
      return `[${items.join(",")}]`;
    }

    const prototype = Object.getPrototypeOf(object) as object | null;
    if (prototype !== Object.prototype && prototype !== null) {
      throw new CanonicalJsonError("Canonical JSON objects must be plain objects.");
    }

    if (Object.getOwnPropertySymbols(object).length > 0) {
      throw new CanonicalJsonError("Canonical JSON objects must not contain symbol keys.");
    }

    const record = object as Record<string, unknown>;
    const entries: string[] = [];
    for (const key of Object.keys(record).sort()) {
      assertUnicodeScalarString(key);
      const descriptor = Object.getOwnPropertyDescriptor(record, key);
      if (descriptor?.get !== undefined || descriptor?.set !== undefined) {
        throw new CanonicalJsonError("Canonical JSON objects must not contain accessors.");
      }
      entries.push(
        `${JSON.stringify(key) as string}:${serializeCanonical(record[key], ancestors)}`
      );
    }
    return `{${entries.join(",")}}`;
  } finally {
    ancestors.delete(object);
  }
}

/** RFC 8785 JSON Canonicalization Scheme serialization for already JSON-safe values. */
export function canonicalizeJson(value: unknown): string {
  return serializeCanonical(value, new Set());
}

export function canonicalJsonBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(canonicalizeJson(value));
}

export function canonicalJsonByteLength(value: unknown): number {
  return canonicalJsonBytes(value).byteLength;
}

export function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

export function decodeBase64Url(value: string): Uint8Array {
  if (!BASE64URL_PATTERN.test(value)) {
    throw new TypeError("Value is not unpadded base64url.");
  }
  if (value.length % 4 === 1) {
    throw new TypeError("Value has an invalid base64url length.");
  }

  const paddingLength = (4 - (value.length % 4)) % 4;
  const standard = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat(paddingLength);
  let binary: string;
  try {
    binary = atob(standard);
  } catch {
    throw new TypeError("Value is not valid base64url.");
  }

  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (encodeBase64Url(bytes) !== value) {
    throw new TypeError("Value is not canonical unpadded base64url.");
  }
  return bytes;
}

export function encodeCanonicalJson(value: unknown): string {
  return encodeBase64Url(canonicalJsonBytes(value));
}

export function decodeCanonicalJson(value: string, maximumBytes: number): unknown {
  const bytes = decodeBase64Url(value);
  if (bytes.byteLength > maximumBytes) {
    throw new TypeError("Encoded JSON exceeds the maximum size.");
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new TypeError("Encoded JSON is not valid UTF-8.");
  }

  try {
    const parsed = JSON.parse(text) as unknown;
    if (canonicalizeJson(parsed) !== text) {
      throw new TypeError("Encoded JSON does not use its canonical representation.");
    }
    return parsed;
  } catch {
    throw new TypeError("Encoded JSON is malformed or non-canonical.");
  }
}
