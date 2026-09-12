export interface Capability {
  readonly name: string;
  readonly supported: boolean;
  readonly detail: string;
}

export function probeCapabilities(): readonly Capability[] {
  const checks: readonly [string, boolean, string][] = [
    ["IndexedDB", "indexedDB" in globalThis, "Persistent identity records"],
    ["Web Crypto", Boolean(globalThis.crypto?.subtle), "AES-GCM and digest operations"],
    ["WebRTC", "RTCPeerConnection" in globalThis, "Peer-to-peer identity transfer"],
    ["WebSocket", "WebSocket" in globalThis, "Signaling relay connection"],
    ["Web Worker", "Worker" in globalThis, "Terminating password-derivation worker"],
    ["WebAssembly", "WebAssembly" in globalThis, "Argon2 and Kaspa modules"],
    [
      "Camera",
      Boolean(navigator.mediaDevices?.getUserMedia),
      "Optional QR scanning; paste always remains available"
    ],
    ["QR decoder", true, "Bundled jsQR decoder; native BarcodeDetector is preferred when available"]
  ];
  return checks.map(([name, supported, detail]) => ({ name, supported, detail }));
}
