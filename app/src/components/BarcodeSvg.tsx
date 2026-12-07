import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import type { BarcodeSymbology } from '../domain/labels';

const FORMAT_MAP: Record<BarcodeSymbology, string> = {
  code128: 'CODE128',
  ean13: 'EAN13',
};

export function BarcodeSvg({ value, symbology }: { value: string; symbology: BarcodeSymbology }) {
  const ref = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    try {
      JsBarcode(ref.current, value, { format: FORMAT_MAP[symbology], displayValue: false, height: 36, margin: 0 });
    } catch {
      // EAN-13 requires a valid checksum digit; fall back to Code128 if the value doesn't qualify.
      try {
        JsBarcode(ref.current, value, { format: 'CODE128', displayValue: false, height: 36, margin: 0 });
      } catch {
        // give up silently — the printed numeric code below the barcode still works
      }
    }
  }, [value, symbology]);

  return <svg ref={ref} className="barcode-svg" />;
}
