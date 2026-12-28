import { LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert, AppDialog, Button, Field, Input } from "../../components/ui";
import { cn } from "../../lib/cn";
import { normalizeBarcode } from "./foodsLogic";

type DetectedBarcodeLike = { rawValue: string };
type BarcodeDetectorLike = { detect(source: CanvasImageSource): Promise<DetectedBarcodeLike[]> };
type BarcodeDetectorConstructor = {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
};

function getBarcodeDetectorConstructor(): BarcodeDetectorConstructor | null {
  if (typeof window === "undefined") {
    return null;
  }
  const candidate = (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
  return typeof candidate === "function" ? (candidate as BarcodeDetectorConstructor) : null;
}

function cameraErrorName(error: unknown): string {
  if (typeof error === "object" && error !== null && "name" in error) {
    return String((error as { name?: unknown }).name ?? "");
  }
  return "";
}

function describeCameraError(error: unknown): { message: string; unsupported: boolean } {
  const name = cameraErrorName(error);
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
    return {
      message:
        "Достъпът до камерата е отказан. Разреши я от настройките на браузъра или въведи баркода ръчно.",
      unsupported: false,
    };
  }
  if (
    name === "NotFoundError" ||
    name === "DevicesNotFoundError" ||
    name === "OverconstrainedError"
  ) {
    return {
      message: "Не е намерена камера на това устройство. Въведи баркода ръчно.",
      unsupported: false,
    };
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return {
      message:
        "Камерата е заета от друго приложение или раздел. Затвори го и опитай отново или въведи баркода ръчно.",
      unsupported: false,
    };
  }
  if (error instanceof Error && error.message === "unsupported") {
    return {
      message:
        "Този браузър не поддържа сканиране с камера. Въведи баркода ръчно — това винаги работи.",
      unsupported: true,
    };
  }
  return {
    message: "Камерата не можа да се стартира. Провери разрешенията или въведи баркода ръчно.",
    unsupported: false,
  };
}

type ScannerStatus = "starting" | "scanning" | "error" | "unsupported";

export function BarcodeScannerDialog({
  onDetected,
  onClose,
}: {
  onDetected: (barcode: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onDetectedRef = useRef(onDetected);
  const [status, setStatus] = useState<ScannerStatus>("starting");
  const [cameraMessage, setCameraMessage] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => {
    let cancelled = false;
    let finished = false;
    let stream: MediaStream | null = null;
    let controls: { stop: () => void } | null = null;
    let timer: number | null = null;
    const video = videoRef.current;

    const stopAll = () => {
      if (timer != null) {
        window.clearInterval(timer);
        timer = null;
      }
      if (controls) {
        try {
          controls.stop();
        } catch {
          // Скенерът вече е спрян.
        }
        controls = null;
      }
      if (stream) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        stream = null;
      }
      if (video) {
        video.pause();
        video.srcObject = null;
      }
    };

    const finish = (raw: string) => {
      if (finished || cancelled) {
        return;
      }
      finished = true;
      stopAll();
      onDetectedRef.current(raw);
    };

    const fail = (error: unknown) => {
      if (cancelled) {
        return;
      }
      stopAll();
      const described = describeCameraError(error);
      setStatus(described.unsupported ? "unsupported" : "error");
      setCameraMessage(described.message);
    };

    async function startNative(detectorConstructor: BarcodeDetectorConstructor) {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("unsupported");
      }
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      if (cancelled || finished) {
        for (const track of media.getTracks()) {
          track.stop();
        }
        return;
      }
      stream = media;
      if (!video) {
        throw new Error("video element missing");
      }
      video.srcObject = media;
      video.muted = true;
      await video.play().catch(() => undefined);
      if (cancelled || finished) {
        return;
      }

      const preferredFormats = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39"];
      let detector: BarcodeDetectorLike;
      try {
        const supported = detectorConstructor.getSupportedFormats
          ? await detectorConstructor.getSupportedFormats()
          : preferredFormats;
        const formats = preferredFormats.filter((format) => supported.includes(format));
        detector = new detectorConstructor(formats.length > 0 ? { formats } : undefined);
      } catch {
        detector = new detectorConstructor();
      }
      if (cancelled || finished) {
        return;
      }
      setCameraMessage(null);
      setStatus("scanning");

      let busy = false;
      timer = window.setInterval(() => {
        if (cancelled || finished || busy || !video) {
          return;
        }
        if (video.readyState < 2) {
          return;
        }
        busy = true;
        detector
          .detect(video)
          .then((codes) => {
            busy = false;
            const raw = codes.find((code) => code.rawValue.trim() !== "")?.rawValue;
            if (raw) {
              finish(raw);
            }
          })
          .catch(() => {
            busy = false;
          });
      }, 300);
    }

    async function startZxing() {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("unsupported");
      }
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      if (cancelled || finished) {
        return;
      }
      if (!video) {
        throw new Error("video element missing");
      }
      const reader = new BrowserMultiFormatReader();
      const scannerControls = await reader.decodeFromConstraints(
        { audio: false, video: { facingMode: { ideal: "environment" } } },
        video,
        (detected, _error, activeControls) => {
          if (!detected || cancelled || finished) {
            return;
          }
          const raw = detected.getText();
          activeControls.stop();
          if (raw.trim() !== "") {
            finish(raw);
          }
        },
      );
      if (cancelled || finished) {
        scannerControls.stop();
        return;
      }
      controls = scannerControls;
      setCameraMessage(null);
      setStatus("scanning");
    }

    const detectorConstructor = getBarcodeDetectorConstructor();
    const startPromise = detectorConstructor ? startNative(detectorConstructor) : startZxing();
    void startPromise.catch(fail);

    return () => {
      cancelled = true;
      stopAll();
    };
  }, []);

  function submitManual() {
    const normalized = normalizeBarcode(manualCode);
    if (normalized === "") {
      setManualError("Въведи баркод.");
      return;
    }
    setManualError(null);
    onDetected(normalized);
  }

  return (
    <AppDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      title="Сканирай баркод"
      description="Насочи камерата към баркода. Кадрите не се запазват и не напускат устройството. Ръчното въвеждане винаги е налично."
    >
      <div className="space-y-4">
        <div className="overflow-hidden rounded-2xl border border-ink/10 bg-ink">
          <video
            ref={videoRef}
            className={cn(
              "aspect-[4/3] w-full object-cover",
              status === "error" || status === "unsupported" ? "hidden" : "",
            )}
            muted
            playsInline
            autoPlay
            aria-label="Преглед от камерата"
          />
          {status === "starting" ? (
            <div className="flex aspect-[4/3] items-center justify-center gap-2 text-sm text-paper">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              Стартирам камерата…
            </div>
          ) : null}
        </div>
        {status === "scanning" ? (
          <Alert tone="info">Търся баркод… Дръж камерата срещу баркода за секунда.</Alert>
        ) : null}
        {status === "error" || status === "unsupported" ? (
          <Alert tone="danger">
            <span className="font-semibold">Сканирането с камера не е налично. </span>
            {cameraMessage ?? "Въведи баркода ръчно."}
          </Alert>
        ) : null}

        <div className="rounded-2xl border border-ink/10 bg-canvas/60 p-4">
          <Field label="Или въведи баркода ръчно" error={manualError ?? undefined}>
            <Input
              value={manualCode}
              onChange={(event) => setManualCode(event.target.value)}
              inputMode="numeric"
              placeholder="Например 3800123456789"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  submitManual();
                }
              }}
            />
          </Field>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button onClick={submitManual}>Използвай този баркод</Button>
            <Button variant="secondary" onClick={onClose}>
              Затвори
            </Button>
          </div>
        </div>
      </div>
    </AppDialog>
  );
}
