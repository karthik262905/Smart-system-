"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/*
 * Water Ripple Carousel — an image carousel where tapping the picture (or
 * switching slides via arrows, swipe, keyboard, or controlled `activeIndex`)
 * drops a ripple: a ring of bending water spreads from that point, refracting
 * the previous image at its edge while revealing the next inside it.
 * Uses a single WebGL fragment shader and falls back to a fade without WebGL.
 */

export type LandPalette = "dawn" | "alpine" | "dusk" | "mist";

export type Slide = {
  image?: string;
  title?: string;
  caption?: string;
  alt?: string;
  /** Palette and seed of the painted landscape used when `image` is empty. */
  palette?: LandPalette;
  seed?: number;
  /** Image framing: "cover" fills edge-to-edge; "contain" shows the full uncropped image over a soft blurred backdrop. */
  fit?: "cover" | "contain";
};

export type WaterRippleCarouselProps = {
  slides?: Slide[];
  /** Optional controlled slide index; changing it triggers a ripple transition. */
  activeIndex?: number;
  /** Any CSS length. Default 100svh. */
  height?: number | string;
  /** ms the transition takes. */
  duration?: number;
  /** How strongly the ring bends the picture (0–2). */
  strength?: number;
  /** ms per slide; 0 turns autoplay off. */
  autoplay?: number;
  /** Colour of text, buttons and the progress line. */
  ink?: string;
  /** Tighter typography and padding for banner-height containers. */
  compact?: boolean;
  /** Render only the WebGL water-ripple image surface (no text, shade, controls, or pointer capture). */
  backgroundOnly?: boolean;
  /** Called when the user (or autoplay) selects a slide. */
  onChange?: (index: number) => void;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
};

// #region logic
export function wrap(i: number, n: number): number {
  return n ? ((i % n) + n) % n : 0;
}

export function pad2(n: number): string {
  return n < 10 ? "0" + n : String(n);
}

/** Where an untargeted transition starts: right of centre going forward, left going back. */
export function defaultOrigin(dir: number, w: number, h: number, r: number): [number, number] {
  return [w * (dir >= 0 ? 0.62 + r * 0.25 : 0.13 + r * 0.25), h * (0.3 + r * 0.4)];
}

/** UV scale that covers a w×h box with an iw×ih image (centre crop). */
export function coverScale(w: number, h: number, iw: number, ih: number): [number, number] {
  const box = w / h;
  const img = iw / ih;
  return box > img ? [1, img / box] : [box / img, 1];
}

/** Ring radius, in stage heights, at progress t — ends past every corner from (x, y). */
export function ringRadius(t: number, x: number, y: number, w: number, h: number): number {
  const far = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) / h;
  return Math.min(1, Math.max(0, t)) * (far + 0.18);
}
// #endregion logic

/* ------------------------------------------------------- painted images */

const PALETTES = {
  dawn: { top: "#e7b7a5", bottom: "#f8e8d6", sun: "#fff4df", far: "#d2b2bb", near: "#3a2a3b", mist: "255,240,232" },
  alpine: { top: "#7ea5c8", bottom: "#e3ecf2", sun: "#ffffff", far: "#a9bfd0", near: "#1c3044", mist: "236,244,250" },
  dusk: { top: "#2a2450", bottom: "#ef8d60", sun: "#ffd9a6", far: "#93607c", near: "#18121f", mist: "255,196,160" },
  mist: { top: "#c4d0cb", bottom: "#eef1ec", sun: "#ffffff", far: "#aebcb5", near: "#2c3a33", mist: "246,248,245" },
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hexRgb(h: string): [number, number, number] {
  const v = parseInt(h.replace("#", ""), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
function mixRgb(a: string, b: string, t: number): string {
  const A = hexRgb(a);
  const B = hexRgb(b);
  return "rgb(" + A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(",") + ")";
}

// Layered-ridge landscape fallback painted to a data URL once per slide seed.
function paintLandscape(seed: number, palette: LandPalette, w = 1600, h = 1000): string {
  if (typeof document === "undefined") return "";
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (!g) return "";
  const P = PALETTES[palette] ?? PALETTES.dawn;
  const r = mulberry32(seed * 104729 + 7);

  const sky = g.createLinearGradient(0, 0, 0, h * 0.72);
  sky.addColorStop(0, P.top);
  sky.addColorStop(1, P.bottom);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  const sx = w * (0.22 + r() * 0.56);
  const sy = h * (0.26 + r() * 0.16);
  const halo = g.createRadialGradient(sx, sy, 0, sx, sy, w * 0.45);
  halo.addColorStop(0, "rgba(" + hexRgb(P.sun).join(",") + ",.85)");
  halo.addColorStop(0.08, "rgba(" + hexRgb(P.sun).join(",") + ",.55)");
  halo.addColorStop(1, "rgba(" + hexRgb(P.sun).join(",") + ",0)");
  g.fillStyle = halo;
  g.fillRect(0, 0, w, h);
  g.fillStyle = P.sun;
  g.beginPath();
  g.arc(sx, sy, h * 0.045, 0, Math.PI * 2);
  g.fill();

  const layers = 5;
  for (let L = 0; L < layers; L++) {
    const k = L / (layers - 1);
    const base = h * (0.42 + k * 0.4);
    const amp = h * (0.07 + k * 0.1);
    const ph = [r(), r(), r(), r()].map((v) => v * Math.PI * 2);
    const fr = [1.3 + r(), 3.1 + r() * 2, 7 + r() * 4, 17 + r() * 8];
    const ridge = (x: number) => {
      const u = x / w;
      return (
        base -
        amp *
          (0.55 * Math.sin(u * fr[0] + ph[0]) +
            0.28 * Math.sin(u * fr[1] + ph[1]) +
            0.12 * Math.abs(Math.sin(u * fr[2] + ph[2])) +
            0.05 * Math.sin(u * fr[3] + ph[3]))
      );
    };
    const mist = g.createLinearGradient(0, base - amp * 1.4, 0, base + amp * 0.4);
    mist.addColorStop(0, "rgba(" + P.mist + ",0)");
    mist.addColorStop(1, "rgba(" + P.mist + "," + (0.55 - k * 0.35).toFixed(2) + ")");
    g.fillStyle = mist;
    g.fillRect(0, base - amp * 1.4, w, amp * 1.8);
    const body = g.createLinearGradient(0, base - amp, 0, h);
    body.addColorStop(0, mixRgb(P.far, P.near, Math.pow(k, 1.3)));
    body.addColorStop(1, mixRgb(P.far, P.near, Math.min(1, Math.pow(k, 1.3) + 0.18)));
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w; x += 6) g.lineTo(x, ridge(x));
    g.lineTo(w, h);
    g.closePath();
    g.fill();
    if (L >= layers - 2) {
      g.fillStyle = mixRgb(P.far, P.near, Math.min(1, Math.pow(k, 1.3) + 0.08));
      for (let x = 0; x < w; x += 7 + r() * 9) {
        if (r() < 0.35) continue;
        const y = ridge(x) + 2;
        const th = h * (0.025 + r() * 0.035) * (0.6 + k);
        const tw = th * 0.32;
        g.beginPath();
        g.moveTo(x, y - th);
        g.lineTo(x + tw, y);
        g.lineTo(x - tw, y);
        g.closePath();
        g.fill();
      }
    }
  }

  const vig = g.createRadialGradient(w / 2, h * 0.45, h * 0.3, w / 2, h / 2, w * 0.78);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(0,0,0,.32)");
  g.fillStyle = vig;
  g.fillRect(0, 0, w, h);
  const grain = g.getImageData(0, 0, w, h);
  const d = grain.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = (r() - 0.5) * 14;
    d[i] += v;
    d[i + 1] += v;
    d[i + 2] += v;
  }
  g.putImageData(grain, 0, 0);
  return c.toDataURL("image/jpeg", 0.88);
}

const DEFAULT_SLIDES: Slide[] = [
  { title: "First Light", caption: "Haze lifting off the eastern ridges.", palette: "dawn", seed: 3 },
  { title: "High Pass", caption: "Cold air, clear to the far range.", palette: "alpine", seed: 8 },
  { title: "Ember Hour", caption: "The last of the sun on the valley floor.", palette: "dusk", seed: 14 },
  { title: "Still Valley", caption: "Morning mist that never quite lifts.", palette: "mist", seed: 21 },
  { title: "Rose Ridge", caption: "Five ridges, one long exhale.", palette: "dawn", seed: 34 },
  { title: "Blue Hour", caption: "Pines going dark against the snow.", palette: "alpine", seed: 55 },
];

// Every slide as an image URL; slides without one are painted after mount.
function useSlideImages(slides: Slide[]): string[] {
  const key = slides.map((s) => s.image || (s.palette || "dawn") + ":" + (s.seed ?? 1)).join("|");
  const [painted, setPainted] = React.useState<string[]>(() => slides.map(() => ""));
  React.useEffect(() => {
    setPainted(slides.map((s, i) => (s.image ? "" : paintLandscape(s.seed ?? i + 1, s.palette || "dawn"))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return slides.map((s, i) => s.image || painted[i] || "");
}

type LayerProps = {
  from: string;
  to: string;
  fromFit?: "cover" | "contain";
  toFit?: "cover" | "contain";
  x: number;
  y: number;
  w: number;
  h: number;
  duration: number;
  strength: number;
  onDone: () => void;
};

function composeContainCanvas(im: HTMLImageElement, w: number, h: number): HTMLCanvasElement {
  const maxDim = 1440;
  const scale = Math.min(1, maxDim / Math.max(w, h, 1));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext("2d");
  if (!ctx) return c;

  const iw = im.naturalWidth || 1;
  const ih = im.naturalHeight || 1;
  const box = cw / ch;
  const img = iw / ih;

  // Soft blurred full-bleed copy fills the side margins with matching hues.
  const bw = box > img ? cw : ch * img;
  const bh = box > img ? cw / img : ch;
  const pad = 1.12;
  ctx.save();
  ctx.filter = "blur(26px) saturate(1.12) brightness(0.88)";
  ctx.drawImage(im, (cw - bw * pad) / 2, (ch - bh * pad) / 2, bw * pad, bh * pad);
  ctx.restore();

  // Crisp full uncropped image centered inside the viewport.
  const fw = box > img ? ch * img : cw;
  const fh = box > img ? ch : cw / img;
  ctx.drawImage(im, (cw - fw) / 2, (ch - fh) / 2, fw, fh);
  return c;
}

const RIPPLE_VERT = "attribute vec2 p;varying vec2 uv;void main(){uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}";
const RIPPLE_FRAG = [
  "precision highp float;",
  "varying vec2 uv;",
  "uniform sampler2D A,B;",
  "uniform vec2 c,ca,cb;",
  "uniform float r,asp,str;",
  "vec2 cov(vec2 u,vec2 s){return (u-.5)*s+.5;}",
  "void main(){",
  "  vec2 q=(uv-c)*vec2(asp,1.);",
  "  float d=length(q);",
  "  float w=exp(-pow((d-r)*7.,2.));",
  "  vec2 off=normalize(q+1e-5)*sin((d-r)*70.)*.014*str*w/vec2(asp,1.);",
  "  vec2 u2=clamp(uv+off,0.,1.);",
  "  vec3 a=texture2D(A,cov(u2,ca)).rgb;",
  "  vec3 b=texture2D(B,cov(u2,cb)).rgb;",
  "  float m=smoothstep(r+.03,r-.03,d);",
  "  gl_FragColor=vec4(mix(a,b,m)+w*.07*str,1.);",
  "}",
].join("\n");

// The ripple: both pictures as textures, one ring per transition. Anything
// that goes wrong (no WebGL, no CORS) cleanly ends the transition.
function Layer({ from, to, fromFit = "cover", toFit = "cover", x, y, w, h, duration, strength, onDone }: LayerProps) {
  const ref = React.useRef<HTMLCanvasElement | null>(null);
  const done = React.useRef(onDone);
  done.current = onDone;
  const reduce =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  React.useEffect(() => {
    if (reduce) return;
    const cv = ref.current;
    const gl = cv ? cv.getContext("webgl", { premultipliedAlpha: false }) : null;
    if (!cv || !gl) {
      done.current();
      return;
    }
    let dead = false;
    let raf = 0;
    const textures: WebGLTexture[] = [];
    const shaders: WebGLShader[] = [];
    let buffer: WebGLBuffer | null = null;
    let prog: WebGLProgram | null = null;

    const cleanup = () => {
      dead = true;
      cancelAnimationFrame(raf);
      textures.forEach((t) => gl.deleteTexture(t));
      if (buffer) gl.deleteBuffer(buffer);
      if (prog) gl.deleteProgram(prog);
      shaders.forEach((s) => gl.deleteShader(s));
    };

    const sh = (type: number, code: string) => {
      const o = gl.createShader(type)!;
      shaders.push(o);
      gl.shaderSource(o, code);
      gl.compileShader(o);
      return o;
    };
    prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, RIPPLE_VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, RIPPLE_FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      cleanup();
      done.current();
      return;
    }
    gl.useProgram(prog);
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const U = (k: string) => gl.getUniformLocation(prog!, k);

    const load = (src: string) =>
      new Promise<HTMLImageElement>((res, rej) => {
        const im = new Image();
        im.crossOrigin = "anonymous";
        im.onload = () => im.decode().catch(() => undefined).then(() => res(im));
        im.onerror = rej;
        im.src = src;
      });

    Promise.all([load(from), load(to)])
      .then(([a, b]) => {
        if (dead) return;
        const sources = [
          fromFit === "contain" ? composeContainCanvas(a, w, h) : a,
          toFit === "contain" ? composeContainCanvas(b, w, h) : b,
        ];
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        sources.forEach((src, i) => {
          const tex = gl.createTexture()!;
          textures.push(tex);
          gl.activeTexture(i ? gl.TEXTURE1 : gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        cv.width = Math.max(1, Math.round(w * dpr));
        cv.height = Math.max(1, Math.round(h * dpr));
        gl.viewport(0, 0, cv.width, cv.height);
        gl.uniform1i(U("A"), 0);
        gl.uniform1i(U("B"), 1);
        gl.uniform2f(U("c"), x / Math.max(1, w), 1 - y / Math.max(1, h));
        gl.uniform2fv(
          U("ca"),
          fromFit === "contain" ? [1, 1] : coverScale(w, h, a.naturalWidth || 1, a.naturalHeight || 1)
        );
        gl.uniform2fv(
          U("cb"),
          toFit === "contain" ? [1, 1] : coverScale(w, h, b.naturalWidth || 1, b.naturalHeight || 1)
        );
        gl.uniform1f(U("asp"), w / Math.max(1, h));
        gl.uniform1f(U("str"), strength);
        const t0 = performance.now();
        const frame = (now: number) => {
          if (dead) return;
          const t = Math.min(1, (now - t0) / duration);
          gl.uniform1f(U("r"), ringRadius(Math.pow(t, 0.85), x, y, w, h));
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          if (t < 1) raf = requestAnimationFrame(frame);
          else done.current();
        };
        raf = requestAnimationFrame(frame);
      })
      .catch(() => {
        if (!dead) done.current();
      });

    return cleanup;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (reduce) {
    return (
      <img
        className={`wr-in wr-fade${toFit === "contain" ? " wr-img-contain" : ""}`}
        src={to}
        alt=""
        aria-hidden="true"
        onAnimationEnd={onDone}
      />
    );
  }
  return <canvas ref={ref} className="wr-in" aria-hidden="true" />;
}

export function WaterRippleCarousel({
  slides = DEFAULT_SLIDES,
  activeIndex,
  height = "100svh",
  duration = 1900,
  strength = 1,
  autoplay = 6000,
  ink = "#ffffff",
  compact = false,
  backgroundOnly = false,
  onChange,
  className,
  style,
  ariaLabel = "Image carousel",
}: WaterRippleCarouselProps) {
  const n = slides.length;
  const srcs = useSlideImages(slides);
  const [index, setIndex] = React.useState(() => (activeIndex !== undefined ? wrap(activeIndex, n) : 0));
  const [incoming, setIncoming] = React.useState<null | {
    from: number;
    to: number;
    x: number;
    y: number;
    w: number;
    h: number;
    id: number;
  }>(null);
  const [paused, setPaused] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const down = React.useRef<null | { x: number; y: number }>(null);
  const seq = React.useRef(0);
  const isControlled = activeIndex !== undefined;

  const startTransition = React.useCallback(
    (targetIdx: number, px?: number, py?: number, notify = false) => {
      const root = rootRef.current;
      const next = wrap(targetIdx, n);
      if (n < 2) return;
      const currentVisible = incoming ? incoming.to : index;
      if (next === currentVisible) return;
      if (!root) {
        setIndex(next);
        setIncoming(null);
        if (notify) onChange?.(next);
        return;
      }
      const w = root.clientWidth;
      const h = root.clientHeight;
      if (w <= 0 || h <= 0) {
        setIndex(next);
        setIncoming(null);
        if (notify) onChange?.(next);
        return;
      }
      seq.current += 1;
      const dir = next > currentVisible ? 1 : -1;
      const [dx, dy] = defaultOrigin(dir, w, h, (seq.current * 0.618) % 1);
      setIncoming({
        from: currentVisible,
        to: next,
        x: px ?? dx,
        y: py ?? dy,
        w,
        h,
        id: Date.now() + seq.current,
      });
      if (notify) onChange?.(next);
    },
    [incoming, index, n, onChange]
  );

  const go = (dir: number, px?: number, py?: number) => {
    const base = incoming ? incoming.to : index;
    if (incoming && !isControlled) return;
    startTransition(base + dir, px, py, true);
  };

  // Sync controlled `activeIndex` changes with a fresh water-ripple transition.
  const prevControlledRef = React.useRef<number | undefined>(activeIndex);
  React.useEffect(() => {
    if (!isControlled) return;
    const clamped = wrap(activeIndex!, n);
    if (prevControlledRef.current === clamped) return;
    prevControlledRef.current = clamped;
    startTransition(clamped, undefined, undefined, false);
  }, [activeIndex, isControlled, n, startTransition]);

  const commit = React.useCallback(() => {
    setIncoming((curr) => {
      if (!curr) return null;
      setIndex(curr.to);
      return null;
    });
  }, []);

  // Warm the image cache so switching starts its ripple immediately.
  const srcKey = srcs.join("|");
  React.useEffect(() => {
    srcs.forEach((src) => {
      if (src) {
        const im = new Image();
        im.crossOrigin = "anonymous";
        im.src = src;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcKey]);

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let seen = true;
    const sync = () => setPaused(!seen || document.hidden);
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      sync();
    });
    io.observe(root);
    document.addEventListener("visibilitychange", sync);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") go(1);
    else if (e.key === "ArrowLeft") go(-1);
    else return;
    e.preventDefault();
  };
  const onDown = (e: React.PointerEvent) => {
    down.current = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: React.PointerEvent) => {
    const s = down.current;
    down.current = null;
    if (!s || !rootRef.current) return;
    const dx = e.clientX - s.x;
    const b = rootRef.current.getBoundingClientRect();
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(e.clientY - s.y)) go(dx < 0 ? 1 : -1);
    else if (Math.abs(dx) < 8) go(1, e.clientX - b.left, e.clientY - b.top);
  };
  const stop = (e: React.PointerEvent) => e.stopPropagation();

  const shown = incoming ? incoming.to : index;
  const baseIdx = incoming ? incoming.from : index;
  const s = slides[shown] || {};

  return (
    <div
      ref={rootRef}
      className={[
        "wr-root",
        compact ? "wr-compact" : "",
        backgroundOnly ? "pointer-events-none cursor-default" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        height,
        ["--wr-ink" as string]: ink,
        ["--wr-auto" as string]: autoplay + "ms",
        ...style,
      }}
      data-paused={paused ? "1" : "0"}
      role={backgroundOnly ? undefined : "region"}
      aria-roledescription={backgroundOnly ? undefined : "carousel"}
      aria-label={backgroundOnly ? undefined : ariaLabel}
      aria-hidden={backgroundOnly || undefined}
      tabIndex={backgroundOnly ? -1 : 0}
      onKeyDown={backgroundOnly ? undefined : onKey}
      onPointerDown={backgroundOnly ? undefined : onDown}
      onPointerUp={backgroundOnly ? undefined : onUp}
    >
      <div className="wr-base">
        {srcs[baseIdx] ? (
          slides[baseIdx]?.fit === "contain" ? (
            <>
              <img
                className="wr-img scale-110 blur-2xl brightness-[0.88] saturate-[1.12]"
                src={srcs[baseIdx]}
                alt=""
                aria-hidden="true"
                draggable={false}
              />
              <img
                className="wr-img wr-img-contain"
                src={srcs[baseIdx]}
                alt={backgroundOnly ? "" : slides[baseIdx]?.alt || slides[baseIdx]?.title || ""}
                draggable={false}
              />
            </>
          ) : (
            <img
              className="wr-img"
              src={srcs[baseIdx]}
              alt={backgroundOnly ? "" : slides[baseIdx]?.alt || slides[baseIdx]?.title || ""}
              draggable={false}
            />
          )
        ) : null}
      </div>
      {incoming && srcs[incoming.from] && srcs[incoming.to] ? (
        <Layer
          key={incoming.id}
          from={srcs[incoming.from]}
          to={srcs[incoming.to]}
          fromFit={slides[incoming.from]?.fit}
          toFit={slides[incoming.to]?.fit}
          x={incoming.x}
          y={incoming.y}
          w={incoming.w}
          h={incoming.h}
          duration={duration}
          strength={strength}
          onDone={commit}
        />
      ) : null}
      {!backgroundOnly && (
        <>
          <div className="wr-shade" aria-hidden="true" />
          <div className="wr-text" key={"t" + shown} aria-hidden="true">
            {s.title ? (
              <span className="wr-line wr-title">
                <span>{s.title}</span>
              </span>
            ) : null}
            {s.caption ? (
              <span className="wr-line wr-cap">
                <span>{s.caption}</span>
              </span>
            ) : null}
          </div>
          <div className="wr-nav" onPointerDown={stop} onPointerUp={stop}>
            <span className="wr-count" aria-hidden="true">
              {pad2(shown + 1)} / {pad2(n)}
            </span>
            <button type="button" className="wr-btn" aria-label="Previous" onClick={() => go(-1)}>
              <ChevronLeft className="h-4 w-4" strokeWidth={1.6} />
            </button>
            <button type="button" className="wr-btn" aria-label="Next" onClick={() => go(1)}>
              <ChevronRight className="h-4 w-4" strokeWidth={1.6} />
            </button>
          </div>
          <div className="wr-track" aria-hidden="true">
            <div
              key={"f" + index}
              className="wr-fill"
              data-run={autoplay > 0 && n > 1 && !incoming ? "1" : "0"}
              onAnimationEnd={() => go(1)}
            />
          </div>
          <div className="wr-sr" aria-live="polite">
            {"Slide " + (shown + 1) + " of " + n + (s.title ? ": " + s.title : "")}
          </div>
        </>
      )}
    </div>
  );
}

export default WaterRippleCarousel;
