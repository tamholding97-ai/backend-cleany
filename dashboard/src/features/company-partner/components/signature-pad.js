"use client";

import { useEffect, useRef, useState } from "react";
import { Eraser } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

/**
 * Sign with a finger or a mouse. `onChange(dataUrl)`: the signature as a PNG data URL after each stroke, null once
 * cleared. The box keeps a white background and dark ink in both themes, like paper.
 */
export function SignaturePad({ onChange, label, hint, clearLabel, invalid }) {
  const canvasRef = useRef(null);
  const drawing = useRef(null);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ratio = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    const ctx = canvas.getContext("2d");
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#1b2430";
  }, []);

  const point = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const down = (e) => {
    e.preventDefault();
    canvasRef.current.setPointerCapture(e.pointerId);
    const ctx = canvasRef.current.getContext("2d");
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    // A dot for a tap
    ctx.lineTo(p.x + 0.1, p.y + 0.1);
    ctx.stroke();
    drawing.current = p;
  };
  const move = (e) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current.getContext("2d");
    const p = point(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    drawing.current = p;
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = null;
    setEmpty(false);
    onChange(canvasRef.current.toDataURL("image/png"));
  };
  const clear = () => {
    const canvas = canvasRef.current;
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
    setEmpty(true);
    onChange(null);
  };

  return (
    <div>
      <div className="mb-1.5 flex items-end justify-between gap-3">
        <p className="text-ink text-sm font-medium">{label}</p>
        <Button variant="ghost" size="sm" onClick={clear} disabled={empty}>
          <Eraser className="size-4" aria-hidden />
          {clearLabel}
        </Button>
      </div>
      <div className={cn("relative overflow-hidden rounded-xl border-2 border-dashed bg-white", invalid ? "border-danger" : "border-line")}>
        <canvas
          ref={canvasRef}
          className="block h-44 w-full cursor-crosshair touch-none"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          aria-label={label}
          role="img"
        />
        <span className="pointer-events-none absolute inset-x-6 bottom-9 border-b border-[#1b2430]/20" aria-hidden />
        {empty && <span className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-[#1b2430]/40">{hint}</span>}
      </div>
    </div>
  );
}
