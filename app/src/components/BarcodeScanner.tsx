import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface BarcodeScannerProps {
  onDetected: (code: string) => void;
  label: string;
  autoFocus?: boolean;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => {
      detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>>;
    };
  }
}

/**
 * Three ways to get a barcode in, in order of what actually works on a
 * low-end Android phone in the field:
 * 1. A USB/Bluetooth scanner, which just types into the text input below —
 *    always available, zero setup, most reliable.
 * 2. Manual typing — always available, the fallback of last resort.
 * 3. The phone camera, using the browser's native BarcodeDetector API where
 *    supported (fast, no extra download) and falling back to the ZXing
 *    WASM scanner where it isn't.
 */
export function BarcodeScanner({ onDetected, label, autoFocus }: BarcodeScannerProps) {
  const { t } = useTranslation();
  const [manualValue, setManualValue] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function submitManual(e: React.FormEvent) {
    e.preventDefault();
    if (manualValue.trim()) {
      onDetected(manualValue.trim());
      setManualValue('');
    }
  }

  return (
    <div className="stack">
      <form onSubmit={submitManual} className="row">
        <input
          ref={inputRef}
          autoFocus={autoFocus}
          aria-label={label}
          placeholder={label}
          value={manualValue}
          onChange={(e) => setManualValue(e.target.value)}
          inputMode="text"
        />
        <button type="submit" className="secondary">
          {t('common.confirm')}
        </button>
        <button type="button" className="ghost" onClick={() => setCameraOpen((v) => !v)} aria-pressed={cameraOpen}>
          📷 {t('common.scan')}
        </button>
      </form>
      {cameraOpen && <CameraScanner onDetected={(code) => { onDetected(code); setCameraOpen(false); }} />}
    </div>
  );
}

function CameraScanner({ onDetected }: { onDetected: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [engine, setEngine] = useState<'native' | 'zxing' | 'loading'>('loading');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let rafId: number;
    let zxingControls: { stop: () => void } | null = null;

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped) return;
        if (videoRef.current) videoRef.current.srcObject = stream;

        if (typeof window.BarcodeDetector !== 'undefined') {
          setEngine('native');
          const detector = new window.BarcodeDetector({ formats: ['ean_13', 'code_128', 'qr_code', 'upc_a'] });
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          const tick = async () => {
            if (stopped || !videoRef.current || !ctx) return;
            canvas.width = videoRef.current.videoWidth || 640;
            canvas.height = videoRef.current.videoHeight || 480;
            ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
            try {
              const codes = await detector.detect(canvas);
              if (codes.length > 0) {
                onDetected(codes[0].rawValue);
                return;
              }
            } catch {
              // transient decode error — keep trying
            }
            rafId = requestAnimationFrame(tick);
          };
          rafId = requestAnimationFrame(tick);
        } else {
          setEngine('zxing');
          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          const reader = new BrowserMultiFormatReader();
          if (stopped || !videoRef.current) return;
          zxingControls = await reader.decodeFromVideoElement(videoRef.current, (result, err) => {
            if (result) onDetected(result.getText());
            void err;
          });
        }
      } catch {
        setError('Could not access the camera. Check permissions, or use manual entry / a USB scanner instead.');
      }
    }

    start();

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      zxingControls?.stop();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onDetected]);

  return (
    <div className="card">
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <>
          <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', maxWidth: 360, borderRadius: 8 }} />
          <p style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>
            {engine === 'native' ? 'Using your phone’s built-in scanner.' : engine === 'zxing' ? 'Using the built-in scanning fallback.' : 'Starting camera…'}
          </p>
        </>
      )}
    </div>
  );
}
