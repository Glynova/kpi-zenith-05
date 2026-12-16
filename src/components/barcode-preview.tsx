import { useMemo, useState } from "react";
import { Download, FileCode, Printer, QrCode, Sparkles } from "lucide-react";
import { toast } from "sonner";

import {
  BARCODE_FORMATS,
  buildBarcodeLabelsPrintHtml,
  buildBarcodeSpec,
  buildBarcodeSvgMarkup,
  buildSvgGeometry,
  detectBarcodeFormat,
  downloadBarcodePng,
  downloadBarcodeSvg,
  generateBarcodeValue,
  normalizeAndValidateBarcode,
  type BarcodeFormatId,
} from "@/lib/barcode";
import { printHtmlDocument } from "@/lib/print-frame";
import { cn } from "@/lib/utils";

export function BarcodeGraphic({
  format,
  value,
  compact = false,
  className,
}: {
  format: BarcodeFormatId;
  value: string;
  compact?: boolean;
  className?: string;
}) {
  const geom = useMemo(() => {
    const spec = buildBarcodeSpec(format, value);
    if (!spec) return null;
    return buildSvgGeometry(spec, { compact });
  }, [format, value, compact]);

  if (!geom) return null;

  if (geom.kind === "qr") {
    return (
      <svg
        viewBox={`0 0 ${geom.viewBoxSize} ${geom.viewBoxSize}`}
        shapeRendering="crispEdges"
        role="img"
        aria-label={`QR code for ${geom.spec.value}`}
        className={cn(compact ? "size-20" : "size-44", "rounded-lg bg-white", className)}
      >
        <rect width="100%" height="100%" fill="#FFFFFF" />
        <path d={geom.pathData} fill="#000000" />
      </svg>
    );
  }

  const topPad = compact ? 6 : 10;
  const totalH = geom.viewBoxHeight + topPad;
  const fontSize = compact ? 11 : 15;
  const yText = topPad + geom.barHeight + (compact ? 14 : 20);
  const spec = geom.spec;
  const m = geom.moduleWidth;
  const q = geom.quietPx;

  return (
    <svg
      viewBox={`0 0 ${geom.viewBoxWidth} ${totalH}`}
      role="img"
      aria-label={`${spec.format.toUpperCase()} barcode for ${spec.value}`}
      className={cn(
        compact ? "h-16 w-auto max-w-full" : "h-28 w-full max-w-[320px]",
        "rounded-lg bg-white",
        className,
      )}
    >
      <rect width="100%" height="100%" fill="#FFFFFF" />
      {geom.bars.map((bar, idx) => (
        <rect key={idx} x={bar.x} y={topPad} width={bar.w} height={bar.h} fill="#000000" />
      ))}

      {spec.textZones?.centered && (
        <text
          x={geom.viewBoxWidth / 2}
          y={yText}
          textAnchor="middle"
          fill="#000000"
          fontSize={fontSize}
          fontWeight={700}
          className="font-mono"
        >
          {spec.textZones.centered}
        </text>
      )}

      {spec.format === "ean13" && spec.textZones && (
        <>
          <text
            x={q - 6}
            y={yText}
            textAnchor="end"
            fill="#000000"
            fontSize={fontSize}
            fontWeight={700}
            className="font-mono"
          >
            {spec.textZones.leftSide}
          </text>
          <text
            x={q + (3 + 21) * m}
            y={yText}
            textAnchor="middle"
            fill="#000000"
            fontSize={fontSize}
            fontWeight={700}
            className="font-mono"
          >
            {spec.textZones.leftGroup}
          </text>
          <text
            x={q + (3 + 42 + 5 + 21) * m}
            y={yText}
            textAnchor="middle"
            fill="#000000"
            fontSize={fontSize}
            fontWeight={700}
            className="font-mono"
          >
            {spec.textZones.rightGroup}
          </text>
        </>
      )}

      {spec.format === "upca" && spec.textZones && (
        <>
          <text
            x={q - 6}
            y={yText}
            textAnchor="end"
            fill="#000000"
            fontSize={fontSize}
            fontWeight={700}
            className="font-mono"
          >
            {spec.textZones.leftSide}
          </text>
          <text
            x={q + (3 + 7 + 17.5) * m}
            y={yText}
            textAnchor="middle"
            fill="#000000"
            fontSize={fontSize}
            fontWeight={700}
            className="font-mono"
          >
            {spec.textZones.leftGroup}
          </text>
          <text
            x={q + (3 + 42 + 5 + 17.5) * m}
            y={yText}
            textAnchor="middle"
            fill="#000000"
            fontSize={fontSize}
            fontWeight={700}
            className="font-mono"
          >
            {spec.textZones.rightGroup}
          </text>
          <text
            x={q + 95 * m + 6}
            y={yText}
            textAnchor="start"
            fill="#000000"
            fontSize={fontSize}
            fontWeight={700}
            className="font-mono"
          >
            {spec.textZones.rightSide}
          </text>
        </>
      )}
    </svg>
  );
}

export function InlineBarcodeAssistant({
  value,
  onChange,
  existingCodes,
  itemName,
  priceLabel,
  shopName = "Daraven",
}: {
  value: string;
  onChange: (nextValue: string) => void;
  existingCodes: string[];
  itemName?: string;
  priceLabel?: string;
  shopName?: string;
}) {
  const [format, setFormat] = useState<BarcodeFormatId>(() =>
    value.trim() ? detectBarcodeFormat(value) : "code128",
  );
  const [expanded, setExpanded] = useState(false);

  const trimmed = value.trim();
  const validation = useMemo(
    () => (trimmed ? normalizeAndValidateBarcode(format, trimmed) : null),
    [format, trimmed],
  );
  const activeCode = validation?.valid ? validation.value : "";

  function handleGenerate() {
    const nextCode = generateBarcodeValue(format, existingCodes);
    onChange(nextCode);
    setExpanded(true);
    toast.success(`Generated ${nextCode}`);
  }

  function handleFormatSwitch(nextFormat: BarcodeFormatId) {
    setFormat(nextFormat);
    if (!trimmed) return;
    const check = normalizeAndValidateBarcode(nextFormat, trimmed);
    if (check.valid && check.value !== trimmed) {
      onChange(check.value);
    }
  }

  async function handleDownloadPng() {
    if (!activeCode) return;
    const rendered = buildBarcodeSvgMarkup({ format, value: activeCode });
    if (!rendered) return;
    try {
      await downloadBarcodePng(rendered.svg, itemName || activeCode);
      toast.success("PNG downloaded");
    } catch {
      toast.error("Could not export PNG");
    }
  }

  function handleDownloadSvg() {
    if (!activeCode) return;
    const rendered = buildBarcodeSvgMarkup({ format, value: activeCode });
    if (!rendered) return;
    downloadBarcodeSvg(rendered.svg, itemName || activeCode);
    toast.success("SVG downloaded");
  }

  async function handlePrintLabel() {
    if (!activeCode) return;
    const html = buildBarcodeLabelsPrintHtml({
      shopName,
      size: "medium",
      entries: [
        {
          name: itemName?.trim() || activeCode,
          priceLabel,
          barcodeValue: activeCode,
          format,
          qty: 1,
        },
      ],
    });
    const ok = await printHtmlDocument(html);
    if (!ok) {
      toast.error("Could not open print preview");
    }
  }

  return (
    <div className="mt-2.5 space-y-2.5 rounded-xl border border-border/80 bg-muted/35 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {BARCODE_FORMATS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => handleFormatSwitch(f.id)}
              className={cn(
                "inline-flex h-7 cursor-pointer items-center rounded-lg px-2.5 text-[11px] font-bold transition",
                format === f.id
                  ? "bg-pill-active text-pill-active-foreground"
                  : "border border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {trimmed && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-[11px] font-bold text-foreground transition hover:bg-muted"
            >
              <QrCode className="size-3.5 text-primary" />
              {expanded ? "Hide" : "Preview"}
            </button>
          )}
          <button
            type="button"
            onClick={handleGenerate}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-primary px-2.5 text-[11px] font-bold text-primary-foreground transition hover:bg-primary/90"
          >
            <Sparkles className="size-3.5" />
            Generate
          </button>
        </div>
      </div>

      {validation && !validation.valid && (
        <span className="block text-xs font-semibold text-destructive">{validation.error}</span>
      )}
      {validation?.valid && validation.note && (
        <span className="block text-xs font-semibold text-success">{validation.note}</span>
      )}

      {(expanded || (trimmed && !validation?.valid)) && activeCode && (
        <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border bg-card p-3 sm:flex-row sm:justify-between">
          <div className="flex items-center justify-center rounded-lg bg-white p-2 ring-1 ring-border/50">
            <BarcodeGraphic format={format} value={activeCode} compact />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-bold text-foreground transition hover:bg-muted"
            >
              <FileCode className="size-3.5 text-primary" />
              SVG
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPng()}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-bold text-foreground transition hover:bg-muted"
            >
              <Download className="size-3.5 text-primary" />
              PNG
            </button>
            <button
              type="button"
              onClick={() => void handlePrintLabel()}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-bold text-foreground transition hover:bg-muted"
            >
              <Printer className="size-3.5 text-primary" />
              Print
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
