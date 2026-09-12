import { afterEach, describe, expect, it, vi } from "vitest";
import { createCameraScanner } from "../src/camera.js";
import type { CameraScannerError } from "../src/camera.js";
import { probeCapabilities } from "../src/capabilities.js";

function fakeStream() {
  const stop = vi.fn();
  const stream = new MediaStream();
  Object.defineProperty(stream, "getTracks", {
    configurable: true,
    value: () => [{ stop } as unknown as MediaStreamTrack]
  });
  return { stop, stream };
}

function fakeVideo(width = 2, height = 2) {
  const video = document.createElement("video");
  const play = vi.fn(async () => undefined);
  const pause = vi.fn();
  Object.defineProperties(video, {
    videoWidth: { configurable: true, value: width },
    videoHeight: { configurable: true, value: height },
    play: { configurable: true, value: play },
    pause: { configurable: true, value: pause }
  });
  return { pause, play, video };
}

function fakeCanvas() {
  const canvas = document.createElement("canvas");
  const pixels = new Uint8ClampedArray(2 * 2 * 4);
  const drawImage = vi.fn();
  const getImageData = vi.fn(() => ({ data: pixels }));
  const context = { drawImage, getImageData } as unknown as CanvasRenderingContext2D;
  const getContext = vi.fn(() => context);
  Object.defineProperty(canvas, "getContext", { configurable: true, value: getContext });
  return { canvas, drawImage, getContext, getImageData, pixels };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("camera QR scanner", () => {
  it("uses the supplied visible video, prefers the native detector, and never requests audio", async () => {
    const { stop, stream } = fakeStream();
    const { pause, play, video } = fakeVideo();
    const getUserMedia = vi.fn(async () => stream);
    const detect = vi.fn(async (source: CanvasImageSource) => {
      expect(source).toBe(video);
      expect(video.srcObject).toBe(stream);
      return [{ rawValue: "ghostid://link/v1/native" }];
    });
    const createVideo = vi.fn(() => document.createElement("video"));
    const createCanvas = vi.fn(() => document.createElement("canvas"));
    const decodeQr = vi.fn(() => ({ data: "ghostid://link/v1/fallback" }));

    await expect(
      createCameraScanner({
        getUserMedia,
        createVideo,
        createCanvas,
        createBarcodeDetector: () => ({ detect }),
        decodeQr
      }).scan(new AbortController().signal, { video })
    ).resolves.toBe("ghostid://link/v1/native");

    expect(getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: { facingMode: { ideal: "environment" } }
    });
    expect(createVideo).not.toHaveBeenCalled();
    expect(createCanvas).not.toHaveBeenCalled();
    expect(decodeQr).not.toHaveBeenCalled();
    expect(video.muted).toBe(true);
    expect(video.playsInline).toBe(true);
    expect(play).toHaveBeenCalledTimes(1);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(video.srcObject).toBeNull();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("decodes video frames with the bundled canvas fallback when no native API exists", async () => {
    vi.stubGlobal("BarcodeDetector", undefined);
    const { stop, stream } = fakeStream();
    const { video } = fakeVideo();
    const { canvas, drawImage, getImageData, pixels } = fakeCanvas();
    const decodeQr = vi.fn(() => ({ data: "ghostid://link/v1/bundled" }));

    await expect(
      createCameraScanner({
        getUserMedia: async () => stream,
        createCanvas: () => canvas,
        decodeQr
      }).scan(new AbortController().signal, { video })
    ).resolves.toBe("ghostid://link/v1/bundled");

    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 2, 2);
    expect(getImageData).toHaveBeenCalledWith(0, 0, 2, 2);
    expect(decodeQr).toHaveBeenCalledWith(pixels, 2, 2);
    expect(video.srcObject).toBeNull();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("falls back when a present native detector cannot decode in the webview", async () => {
    const { stream } = fakeStream();
    const { video } = fakeVideo();
    const { canvas } = fakeCanvas();
    const nativeDetect = vi.fn(async () => {
      throw new DOMException("Unsupported source", "NotSupportedError");
    });
    const decodeQr = vi.fn(() => ({ data: "ghostid://link/v1/recovered" }));

    await expect(
      createCameraScanner({
        getUserMedia: async () => stream,
        createBarcodeDetector: () => ({ detect: nativeDetect }),
        createCanvas: () => canvas,
        decodeQr
      }).scan(new AbortController().signal, { video })
    ).resolves.toBe("ghostid://link/v1/recovered");

    expect(nativeDetect).toHaveBeenCalledTimes(1);
    expect(decodeQr).toHaveBeenCalledTimes(1);
  });

  it("falls back when constructing the native detector fails", async () => {
    const { stream } = fakeStream();
    const { video } = fakeVideo();
    const { canvas } = fakeCanvas();
    const decodeQr = vi.fn(() => ({ data: "ghostid://link/v1/recovered" }));

    await expect(
      createCameraScanner({
        getUserMedia: async () => stream,
        createBarcodeDetector: () => {
          throw new DOMException("Unavailable", "NotSupportedError");
        },
        createCanvas: () => canvas,
        decodeQr
      }).scan(new AbortController().signal, { video })
    ).resolves.toBe("ghostid://link/v1/recovered");

    expect(decodeQr).toHaveBeenCalledTimes(1);
  });

  it("rejects promptly on abort and stops a camera stream that arrives late", async () => {
    const { stop, stream } = fakeStream();
    const { play, video } = fakeVideo();
    let resolveMedia: ((stream: MediaStream) => void) | undefined;
    const media = new Promise<MediaStream>((resolve) => {
      resolveMedia = resolve;
    });
    const controller = new AbortController();
    const scan = createCameraScanner({ getUserMedia: () => media }).scan(controller.signal, {
      video
    });

    controller.abort();
    await expect(scan).rejects.toMatchObject({
      code: "SCAN_ABORTED"
    } satisfies Partial<CameraScannerError>);
    resolveMedia?.(stream);
    await Promise.resolve();
    await Promise.resolve();

    expect(play).not.toHaveBeenCalled();
    expect(video.srcObject).toBeNull();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("cleans an active stream when scanning is aborted during detection", async () => {
    const { stop, stream } = fakeStream();
    const { pause, video } = fakeVideo();
    const controller = new AbortController();
    let beginDetection: (() => void) | undefined;
    const detectionStarted = new Promise<void>((resolve) => {
      beginDetection = resolve;
    });
    let finishDetection: ((results: readonly { rawValue: string }[]) => void) | undefined;
    const detection = new Promise<readonly { rawValue: string }[]>((resolve) => {
      finishDetection = resolve;
    });
    const scan = createCameraScanner({
      getUserMedia: async () => stream,
      createBarcodeDetector: () => ({
        detect: async () => {
          beginDetection?.();
          return detection;
        }
      })
    }).scan(controller.signal, { video });

    await detectionStarted;
    controller.abort();
    await expect(scan).rejects.toMatchObject({ code: "SCAN_ABORTED" });
    expect(pause).toHaveBeenCalledTimes(1);
    expect(video.srcObject).toBeNull();
    expect(stop).toHaveBeenCalledTimes(1);
    finishDetection?.([]);
  });

  it("maps permission denial and still cleans the supplied preview", async () => {
    const { pause, video } = fakeVideo();
    const getUserMedia = vi.fn(async () => {
      throw new DOMException("Denied", "NotAllowedError");
    });

    await expect(
      createCameraScanner({ getUserMedia }).scan(new AbortController().signal, { video })
    ).rejects.toMatchObject({ code: "CAMERA_DENIED" });
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
    expect(pause).toHaveBeenCalledTimes(1);
    expect(video.srcObject).toBeNull();
  });

  it("reports QR decoding as bundled even without BarcodeDetector", () => {
    vi.stubGlobal("BarcodeDetector", undefined);
    const capability = probeCapabilities().find(({ name }) => name === "QR decoder");

    expect(capability).toMatchObject({ supported: true });
    expect(capability?.detail).toContain("Bundled jsQR decoder");
  });
});
