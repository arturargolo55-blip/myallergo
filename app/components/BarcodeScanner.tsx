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
const VIDEO_READY_WATCHDOG_MS = 4000;

const DEV = process.env.NODE_ENV !== 'production';

type ScanError = 'insecure' | 'permission' | 'nocamera' | 'generic';

function getDetectorCtor(): BarcodeDetectorCtor | null {
  const ctor = (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return ctor ?? null;
}

// ─── Diagnostics (dev only) ────────────────────────────────────────────────────
// Surfaces exactly why the camera path did or didn't work, so a non-detecting scan
// stops being a silent black box. Every failure gets a distinct, named reason.
interface Diag {
  secureContext: boolean;
  hasMediaDevices: boolean;
  hasBarcodeDetector: boolean;
  path: 'native' | 'zxing' | 'none' | '—';
  gumResolved: boolean;
  streamAttached: boolean;
  videoW: number;
  videoH: number;
  readyState: number; // 0..4; 4 (HAVE_ENOUGH_DATA) is what decoders need
  paused: boolean;
  muted: boolean;
  attempts: number;
  attemptsPerSec: number;
  reason: string; // last status / failure reason
}

const INITIAL_DIAG: Diag = {
  secureContext: false,
  hasMediaDevices: false,
  hasBarcodeDetector: false,
  path: '—',
  gumResolved: false,
  streamAttached: false,
  videoW: 0,
  videoH: 0,
  readyState: 0,
  paused: true,
  muted: false,
  attempts: 0,
  attemptsPerSec: 0,
  reason: 'init',
};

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
  const diagTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const doneRef = useRef(false);

  // Diagnostics: a mutable mirror + a throttled state snapshot for the dev panel.
  const diagRef = useRef<Diag>({ ...INITIAL_DIAG });
  const attemptsRef = useRef(0);
  const lastRateAt = useRef({ t: 0, n: 0 });
  const videoReadyWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [diag, setDiag] = useState<Diag>(INITIAL_DIAG);

  const [error, setError] = useState<ScanError | null>(null);
  const [scanning, setScanning] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [manual, setManual] = useState('');
  const [manualError, setManualError] = useState(false);

  // Named, non-silent reason logging. Each distinct failure/status gets its own tag.
  const logReason = useCallback((reason: string, extra?: unknown) => {
    diagRef.current.reason = reason;
    if (DEV) console.warn(`[scan] ${reason}`, extra ?? '');
  }, []);

  const cleanup = useCallback(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    if (diagTimerRef.current) clearInterval(diagTimerRef.current);
    if (videoReadyWatchdogRef.current) clearTimeout(videoReadyWatchdogRef.current);
    pollRef.current = null;
    timeoutRef.current = null;
    diagTimerRef.current = null;
    videoReadyWatchdogRef.current = null;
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

    // Reset counters for this run (the effect can re-run; see parent-stability note).
    attemptsRef.current = 0;
    lastRateAt.current = { t: Date.now(), n: 0 };
    const hasBarcodeDetector = !!getDetectorCtor();
    diagRef.current = {
      ...INITIAL_DIAG,
      secureContext: typeof window !== 'undefined' && window.isSecureContext,
      hasMediaDevices: !!navigator.mediaDevices?.getUserMedia,
      hasBarcodeDetector,
      reason: 'starting',
    };

    // Throttled sampler: mirrors live video state + computes a real attempts/sec rate.
    diagTimerRef.current = setInterval(() => {
      const v = videoRef.current;
      const now = Date.now();
      const dt = (now - lastRateAt.current.t) / 1000 || 1;
      const rate = (attemptsRef.current - lastRateAt.current.n) / dt;
      lastRateAt.current = { t: now, n: attemptsRef.current };
      diagRef.current = {
        ...diagRef.current,
        gumResolved: !!streamRef.current,
        streamAttached: !!(v && v.srcObject),
        videoW: v?.videoWidth ?? 0,
        videoH: v?.videoHeight ?? 0,
        readyState: v?.readyState ?? 0,
        paused: v?.paused ?? true,
        muted: v?.muted ?? false,
        attempts: attemptsRef.current,
        attemptsPerSec: Math.round(rate * 10) / 10,
      };
      setDiag(diagRef.current);
    }, 500);

    async function start() {
      if (!window.isSecureContext) {
        logReason('insecure-context');
        setError('insecure');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        logReason('no-mediaDevices');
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
        // Distinct, named reasons — no more swallowing everything into "generic".
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          logReason('permission-denied', name);
          setError('permission');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
          logReason('no-camera', name);
          setError('nocamera');
        } else if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
          logReason('camera-in-use', name); // device busy / held by another app
          setError('generic');
        } else {
          logReason('getusermedia-failed-other', name || err);
          setError('generic');
        }
        return;
      }
      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        logReason('video-ref-missing');
        return;
      }
      // Safari/iOS require these as *properties*, not just JSX attributes.
      video.srcObject = stream;
      try {
        await video.play();
        logReason('playing');
      } catch (err) {
        logReason('play-rejected', err instanceof Error ? err.name : err);
      }
      setScanning(true);

      // Watchdog: if the video never reaches HAVE_ENOUGH_DATA, decoders only see blank frames.
      videoReadyWatchdogRef.current = setTimeout(() => {
        const v = videoRef.current;
        if (!cancelled && !doneRef.current && (v?.readyState ?? 0) < 4) {
          logReason('video-not-ready', { readyState: v?.readyState, w: v?.videoWidth, h: v?.videoHeight, paused: v?.paused, muted: v?.muted });
        }
      }, VIDEO_READY_WATCHDOG_MS);

      // "Nothing detected after N seconds" — surfaced without killing the camera.
      timeoutRef.current = setTimeout(() => {
        if (cancelled) return;
        setTimedOut(true);
        if (attemptsRef.current > 0) logReason('detector-running-no-result', { attempts: attemptsRef.current });
      }, NOTHING_DETECTED_AFTER_MS);

      const DetectorCtor = getDetectorCtor();
      if (DetectorCtor) {
        diagRef.current.path = 'native';
        logReason('path-native');
        const detector = new DetectorCtor({ formats: FORMATS });
        pollRef.current = setInterval(async () => {
          if (doneRef.current || !videoRef.current) return;
          attemptsRef.current += 1;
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
        diagRef.current.path = 'zxing';
        logReason('path-zxing');
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
        ]);
        const reader = new BrowserMultiFormatReader(hints);
        zxingRef.current = await reader.decodeFromStream(stream, videoRef.current ?? undefined, (result) => {
          // zxing fires per decode attempt (result on success, NotFoundException otherwise).
          attemptsRef.current += 1;
          if (result) finish(result.getText().replace(/\D/g, ''));
        });
      } catch (err) {
        diagRef.current.path = 'none';
        logReason('detector-unavailable', err instanceof Error ? err.message : err);
        if (!cancelled) setError('generic');
      }
    }

    void start();
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [cleanup, finish, logReason]);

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

      {/* Dev-only diagnostics overlay: makes a non-detecting scan non-silent. */}
      {DEV && (
        <div className="absolute top-14 left-2 right-2 z-10 mx-auto max-w-sm rounded-lg bg-black/75 text-[11px] leading-tight text-green-200 font-mono px-3 py-2 pointer-events-none">
          <div>secure={String(diag.secureContext)} mediaDevices={String(diag.hasMediaDevices)} BarcodeDetector={String(diag.hasBarcodeDetector)}</div>
          <div>path={diag.path} gumResolved={String(diag.gumResolved)} streamAttached={String(diag.streamAttached)}</div>
          <div>video={diag.videoW}×{diag.videoH} readyState={diag.readyState} paused={String(diag.paused)} muted={String(diag.muted)}</div>
          <div>attempts={diag.attempts} (~{diag.attemptsPerSec}/s)</div>
          <div className="text-amber-300">reason={diag.reason}</div>
        </div>
      )}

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
