import type { ScannerAdapter } from "@ghostdagger/ghostid-vue";
import jsQR from "jsqr";

export class CameraScannerError extends Error {
  constructor(
    readonly code: "CAMERA_UNAVAILABLE" | "CAMERA_DENIED" | "DECODER_UNAVAILABLE" | "SCAN_ABORTED",
    message: string
  ) {
    super(message);
    this.name = "CameraScannerError";
  }
}

interface QrResult {
  readonly rawValue: string;
}

interface QrDetector {
  detect(source: CanvasImageSource): Promise<readonly QrResult[]>;
}

type BundledQrDecoder = (
  data: Uint8ClampedArray,
  width: number,
  height: number
) => { readonly data: string } | null;

function aborted(): CameraScannerError {
  return new CameraScannerError("SCAN_ABORTED", "Scanning was cancelled.");
}

function stopTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

function acquireMedia(
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>,
  constraints: MediaStreamConstraints,
  signal: AbortSignal
): Promise<MediaStream> {
  if (signal.aborted) return Promise.reject(aborted());
  return new Promise((resolve, reject) => {
    let cancelled = false;
    const onAbort = () => {
      cancelled = true;
      reject(aborted());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    void getUserMedia(constraints).then(
      (stream) => {
        signal.removeEventListener("abort", onAbort);
        if (cancelled || signal.aborted) {
          stopTracks(stream);
          return;
        }
        resolve(stream);
      },
      (reason: unknown) => {
        signal.removeEventListener("abort", onAbort);
        if (!cancelled) reject(reason);
      }
    );
  });
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(aborted());
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      settled = true;
      reject(aborted());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    void promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        if (!settled) resolve(value);
      },
      (reason: unknown) => {
        signal.removeEventListener("abort", onAbort);
        if (!settled) reject(reason);
      }
    );
  });
}

function animationFrame(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(aborted());
      return;
    }
    const abort = () => {
      cancelAnimationFrame(frame);
      reject(aborted());
    };
    const frame = requestAnimationFrame(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    });
    signal.addEventListener("abort", abort, { once: true });
  });
}

function nativeDetector(factory?: () => QrDetector): QrDetector | undefined {
  try {
    if (factory) return factory();
    const Detector = (
      globalThis as typeof globalThis & { readonly BarcodeDetector?: typeof BarcodeDetector }
    ).BarcodeDetector;
    if (typeof Detector !== "function") return undefined;
    return new Detector({ formats: ["qr_code"] });
  } catch {
    return undefined;
  }
}

function bundledDetector(canvas: HTMLCanvasElement, decoder: BundledQrDecoder): QrDetector {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    throw new CameraScannerError(
      "DECODER_UNAVAILABLE",
      "QR decoding is unavailable. Paste the device link instead."
    );
  }
  return {
    async detect(source) {
      if (!(source instanceof HTMLVideoElement)) return [];
      const width = source.videoWidth;
      const height = source.videoHeight;
      if (width <= 0 || height <= 0) return [];
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      context.drawImage(source, 0, 0, width, height);
      const frame = context.getImageData(0, 0, width, height);
      const decoded = decoder(frame.data, width, height);
      return decoded?.data ? [{ rawValue: decoded.data }] : [];
    }
  };
}

function cleanVideo(video: HTMLVideoElement, stream?: MediaStream): void {
  try {
    video.pause();
  } finally {
    video.srcObject = null;
    if (stream) stopTracks(stream);
  }
}

export interface CameraScannerPorts {
  readonly getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  readonly createVideo?: () => HTMLVideoElement;
  readonly createCanvas?: () => HTMLCanvasElement;
  readonly createBarcodeDetector?: () => QrDetector;
  readonly decodeQr?: BundledQrDecoder;
  readonly nextFrame?: (signal: AbortSignal) => Promise<void>;
}

export function createCameraScanner(ports: CameraScannerPorts = {}): ScannerAdapter {
  return {
    async scan(signal, scannerContext) {
      const getUserMedia =
        ports.getUserMedia ?? navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
      if (!getUserMedia) {
        throw new CameraScannerError(
          "CAMERA_UNAVAILABLE",
          "Camera access is unavailable. Paste the device link instead."
        );
      }

      const video =
        scannerContext?.video ?? ports.createVideo?.() ?? document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      let stream: MediaStream | undefined;
      try {
        // Audio is intentionally never requested.
        stream = await acquireMedia(
          getUserMedia,
          { audio: false, video: { facingMode: { ideal: "environment" } } },
          signal
        );
        video.srcObject = stream;
        await abortable(video.play(), signal);

        let preferred = nativeDetector(ports.createBarcodeDetector);
        let fallback: QrDetector | undefined;
        while (!signal.aborted) {
          let results: readonly QrResult[];
          try {
            if (!preferred) {
              fallback ??= bundledDetector(
                ports.createCanvas?.() ?? document.createElement("canvas"),
                ports.decodeQr ?? jsQR
              );
            }
            results = await abortable((preferred ?? fallback!).detect(video), signal);
          } catch (reason) {
            if (!preferred || reason instanceof CameraScannerError) throw reason;
            // A present-but-unusable native detector must not disable the bundled decoder.
            preferred = undefined;
            continue;
          }
          const result = results[0];
          if (result?.rawValue) return result.rawValue;
          await (ports.nextFrame ?? animationFrame)(signal);
        }
        throw aborted();
      } catch (reason) {
        if (reason instanceof CameraScannerError) throw reason;
        if (
          reason instanceof DOMException &&
          ["NotAllowedError", "SecurityError"].includes(reason.name)
        ) {
          throw new CameraScannerError(
            "CAMERA_DENIED",
            "Camera access was denied. Paste the device link instead."
          );
        }
        if (
          reason instanceof DOMException &&
          ["NotFoundError", "NotReadableError", "OverconstrainedError"].includes(reason.name)
        ) {
          throw new CameraScannerError(
            "CAMERA_UNAVAILABLE",
            "No usable camera is available. Paste the device link instead."
          );
        }
        throw reason;
      } finally {
        cleanVideo(video, stream);
      }
    }
  };
}
