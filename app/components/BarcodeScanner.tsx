'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { IScannerControls } from '@zxing/browser';
import { TFunction } from '../i18n/translations';

// Native BarcodeDetector is not in the TS DOM lib yet — declare the slice we use.
interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
interface BarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?(): Promise<string[]>;
}

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
const NOTHING_DETECTED_AFTER_MS = 20000;
const POLL_MS = 250;

type ScanError = 'insecure' | 'permission' | 'nocamera' | 'generic';

function getDetectorCtor(): BarcodeDetectorCtor | null {
  const ctor = (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return ctor ?? null;
}

/**
 * Camera barcode scanner. Uses the native BarcodeDetector API when available and falls
 * back to @zxing/browser otherwise (both constrained to EAN-13/8 + UPC-A/E). Handles
 * insecure context, permission denied, no camera, and a "nothing detected" timeout —
 * each with its own message and a way to type the digits, photograph the label, or
 * enter the details as text instead.
 */
export function BarcodeScanner({
  t,
  onDetected,
  onClose,
  onUsePhoto,
  onUseText,
}: {
  t: TFunction;
  onDetected: (barcode: string) => void;
  onClose: () => void;
  onUsePhoto: () => void;
  onUseText: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const zxingRef = useRef<IScannerControls | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const doneRef = useRef(false);

  const [error, setError] = useState<ScanError | null>(null);
  const [scanning, setScanning] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [manual, setManual] = useState('');
  const [manualError, setManualError] = useState(false);

  const cleanup = useCallback(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    pollRef.current = null;
    timeoutRef.current = null;
    try {
      zxingRef.current?.stop();
    } catch {
      /* already stopped */
    }
    zxingRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const finish = useCallback(
    (code: string) => {
      if (doneRef.current) return;
      doneRef.current = true;
      cleanup();
      onDetected(code);
    },
    [cleanup, onDetected]
  );

  useEffect(() => {
    let cancelled = false;

    async function start() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError('insecure');
        return;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'SecurityError') setError('permission');
        else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') setError('nocamera');
        else setError('generic');
        return;
      }
      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        /* autoplay can reject silently; the stream still renders */
      }
      setScanning(true);

      // "Nothing detected after N seconds" — surfaced without killing the camera.
      timeoutRef.current = setTimeout(() => !cancelled && setTimedOut(true), NOTHING_DETECTED_AFTER_MS);

      const DetectorCtor = getDetectorCtor();
      if (DetectorCtor) {
        const detector = new DetectorCtor({ formats: FORMATS });
        pollRef.current = setInterval(async () => {
          if (doneRef.current || !videoRef.current) return;
          try {
            const results = await detector.detect(videoRef.current);
            const hit = results.find((r) => r.rawValue);
            if (hit) finish(hit.rawValue.replace(/\D/g, ''));
          } catch {
            /* transient decode frame error — keep polling */
          }
        }, POLL_MS);
        return;
      }

      // Fallback: @zxing/browser (dynamically imported so it's off the main bundle).
      try {
        const [{ BrowserMultiFormatReader }, { DecodeHintType, BarcodeFormat }] = await Promise.all([
          import('@zxing/browser'),
          import('@zxing/library'),
        ]);
        if (cancelled || doneRef.current) return;
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
        ]);
        const reader = new BrowserMultiFormatReader(hints);
        zxingRef.current = await reader.decodeFromStream(stream, videoRef.current ?? undefined, (result) => {
          if (result) finish(result.getText().replace(/\D/g, ''));
        });
      } catch {
        if (!cancelled) setError('generic');
      }
    }

    void start();
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [cleanup, finish]);

  const submitManual = () => {
    const code = manual.replace(/\D/g, '');
    if (/^\d{8,14}$/.test(code)) {
      finish(code);
    } else {
      setManualError(true);
    }
  };

  const close = () => {
    cleanup();
    onClose();
  };

  const errorMessage = (e: ScanError): string => t('scan.error.' + e);

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3.5 text-white">
        <h2 className="text-base font-bold">{t('scan.title')}</h2>
        <button
          onClick={close}
          className="press w-10 h-10 flex items-center justify-center rounded-2xl bg-white/15 hover:bg-white/25 text-xl"
          aria-label={t('scan.close')}
        >
          ×
        </button>
      </div>

      {/* Camera viewport (hidden when a hard error prevents the camera) */}
      <div className="relative flex-1 flex items-center justify-center overflow-hidden">
        {!error && (
          <>
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
            {/* Aiming frame */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-64 max-w-[80%] h-36 border-2 border-white/80 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
            </div>
            <p className="absolute bottom-4 left-0 right-0 text-center text-white/90 text-sm px-6">
              {scanning ? t('scan.hint') : t('scan.starting')}
            </p>
          </>
        )}

        {error && (
          <div className="max-w-sm mx-auto px-6 text-center text-white">
            <div className="text-5xl mb-4">{error === 'permission' ? '🚫' : '📷'}</div>
            <p className="text-sm text-white/90">{errorMessage(error)}</p>
          </div>
        )}
      </div>

      {/* Bottom sheet: timeout note, manual entry, and fallbacks */}
      <div className="bg-white dark:bg-gray-900 rounded-t-3xl px-5 pt-5 pb-6 space-y-4">
        {timedOut && !error && (
          <p className="text-sm text-amber-600 dark:text-amber-500 text-center">{t('scan.nothingDetected')}</p>
        )}

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
            {t('scan.manualLabel')}
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              value={manual}
              onChange={(e) => {
                setManual(e.target.value);
                if (manualError) setManualError(false);
              }}
              onKeyDown={(e) => e.key === 'Enter' && submitManual()}
              placeholder={t('scan.manualPlaceholder')}
              className="flex-1 px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-green-500"
            />
            <button
              onClick={submitManual}
              className="cta-green press px-5 rounded-xl text-white font-semibold text-sm"
            >
              {t('scan.manualSubmit')}
            </button>
          </div>
          {manualError && <p className="mt-1.5 text-xs text-red-500">{t('scan.manualError')}</p>}
        </div>

        <div className="flex gap-3">
          <button
            onClick={() => {
              cleanup();
              onUsePhoto();
            }}
            className="press flex-1 py-3 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800"
          >
            📷 {t('scan.usePhoto')}
          </button>
          <button
            onClick={() => {
              cleanup();
              onUseText();
            }}
            className="press flex-1 py-3 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800"
          >
            ✏️ {t('scan.useText')}
          </button>
        </div>
      </div>
    </div>
  );
}
