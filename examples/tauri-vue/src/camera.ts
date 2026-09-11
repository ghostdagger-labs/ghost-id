import type { ScannerAdapter } from "@ghostid/vue";

export class CameraScannerError extends Error {
  constructor(
    readonly code: "CAMERA_UNAVAILABLE" | "CAMERA_DENIED" | "DECODER_UNAVAILABLE" | "SCAN_ABORTED",
    message: string
  ) {
    super(message);
    this.name = "CameraScannerError";
  }
}

function animationFrame(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new CameraScannerError("SCAN_ABORTED", "Scanning was cancelled."));
      return;
    }
    const frame = requestAnimationFrame(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    });
    const abort = () => {
      cancelAnimationFrame(frame);
      reject(new CameraScannerError("SCAN_ABORTED", "Scanning was cancelled."));
    };
    signal.addEventListener("abort", abort, { once: true });
  });
}

export interface CameraScannerPorts {
  readonly getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  readonly createVideo?: () => HTMLVideoElement;
  readonly createBarcodeDetector?: () => Pick<BarcodeDetector, "detect">;
  readonly nextFrame?: (signal: AbortSignal) => Promise<void>;
}

export function createCameraScanner(ports: CameraScannerPorts = {}): ScannerAdapter {
  return {
    async scan(signal) {
      const getUserMedia =
        ports.getUserMedia ?? navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
      if (!getUserMedia) {
        throw new CameraScannerError(
          "CAMERA_UNAVAILABLE",
          "Camera access is unavailable. Paste the device link instead."
        );
      }
      if (!ports.createBarcodeDetector && !("BarcodeDetector" in globalThis)) {
        throw new CameraScannerError(
          "DECODER_UNAVAILABLE",
          "This webview cannot decode QR codes. Paste the device link instead."
        );
      }

      let stream: MediaStream | undefined;
      const video = ports.createVideo?.() ?? document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      try {
        // Audio is intentionally never requested.
        stream = await getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" } }
        });
        if (signal.aborted) throw new CameraScannerError("SCAN_ABORTED", "Scanning was cancelled.");
        video.srcObject = stream;
        await video.play();
        const detector =
          ports.createBarcodeDetector?.() ?? new BarcodeDetector({ formats: ["qr_code"] });
        while (!signal.aborted) {
          const [result] = await detector.detect(video);
          if (result?.rawValue) return result.rawValue;
          await (ports.nextFrame ?? animationFrame)(signal);
        }
        throw new CameraScannerError("SCAN_ABORTED", "Scanning was cancelled.");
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
        throw reason;
      } finally {
        video.pause();
        video.srcObject = null;
        for (const track of stream?.getTracks() ?? []) track.stop();
      }
    }
  };
}
