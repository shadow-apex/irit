import { useEffect, useRef } from "react";
import "../styles/holo.css";

const NODE_COUNT = 46;
const CONNECT_DISTANCE = 155;

type Node3D = { x: number; y: number; z: number };

function buildNodes(): Node3D[] {
  const nodes: Node3D[] = [];
  for (let i = 0; i < NODE_COUNT; i++) {
    nodes.push({
      x: (Math.random() - 0.5) * 480,
      y: (Math.random() - 0.5) * 300,
      z: (Math.random() - 0.5) * 220,
    });
  }
  return nodes;
}

function readToken(name: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export default function HoloBackdrop({ running = true }: { running?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nodesRef = useRef<Node3D[] | null>(null);
  const angleRef = useRef({ y: 0, x: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!nodesRef.current) nodesRef.current = buildNodes();
    const nodes = nodesRef.current;
    const cyan = readToken("--cyan", "#22d3ee");
    const violet = readToken("--violet", "#8b5cf6");

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.floor(parent.clientWidth * dpr));
      canvas.height = Math.max(1, Math.floor(parent.clientHeight * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    let raf = 0;
    let lastTs = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      if (running) {
        angleRef.current.y += dt * 0.04;
        angleRef.current.x += dt * 0.012;
      }

      const w = canvas.parentElement?.clientWidth || canvas.width;
      const h = canvas.parentElement?.clientHeight || canvas.height;
      ctx.clearRect(0, 0, w, h);

      const cosY = Math.cos(angleRef.current.y);
      const sinY = Math.sin(angleRef.current.y);
      const cosX = Math.cos(angleRef.current.x);
      const sinX = Math.sin(angleRef.current.x);
      const fov = 420;
      const scale = Math.min(w, h) / 600;

      const projected = nodes.map((n) => {
        const rx = n.x * cosY - n.z * sinY;
        const rz1 = n.x * sinY + n.z * cosY;
        const ry = n.y * cosX - rz1 * sinX;
        const rz = n.y * sinX + rz1 * cosX + 320;
        const p = fov / Math.max(80, rz);
        return {
          sx: w * 0.5 + rx * p * scale,
          sy: h * 0.5 + ry * p * scale,
          rx,
          ry,
          rz,
          p,
        };
      });

      ctx.strokeStyle = cyan;
      ctx.lineWidth = 1;
      for (let i = 0; i < projected.length; i++) {
        const a = projected[i];
        for (let j = i + 1; j < projected.length; j++) {
          const b = projected[j];
          const dx = nodes[i].x - nodes[j].x;
          const dy = nodes[i].y - nodes[j].y;
          const dz = nodes[i].z - nodes[j].z;
          if (dx * dx + dy * dy + dz * dz < CONNECT_DISTANCE * CONNECT_DISTANCE) {
            ctx.globalAlpha = 0.16;
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.stroke();
          }
        }
      }

      ctx.fillStyle = violet;
      for (const pt of projected) {
        ctx.globalAlpha = 0.75;
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, Math.max(1.2, 2.4 * pt.p * scale), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (running) {
        raf = requestAnimationFrame(draw);
      }
    };

    raf = requestAnimationFrame(draw);

    return () => {
      window.removeEventListener("resize", resize);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [running]);

  return (
    <div className="holo-backdrop" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
