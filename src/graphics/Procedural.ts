/* 코드로 만드는 질감: 값 노이즈 · fbm · 높이 → 노멀맵.
 * 외부 이미지 없이 도장 마모, 흙때, 긁힘, 녹, 흙 바닥을 만든다. 브라우저에서만 쓴다(캔버스 필요). */
import { DynamicTexture, Scene, Texture } from "@babylonjs/core";

/** 결정적 해시 → [0, 1) */
function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const fade = (t: number) => t * t * (3 - 2 * t);

/** 타일링 값 노이즈 (주기 p) */
export function vnoise(x: number, y: number, p: number, seed: number): number {
  const xi = Math.floor(x),
    yi = Math.floor(y),
    xf = x - xi,
    yf = y - yi;
  const m = (v: number) => ((v % p) + p) % p;
  const a = hash(m(xi), m(yi), seed),
    b = hash(m(xi + 1), m(yi), seed),
    c = hash(m(xi), m(yi + 1), seed),
    d = hash(m(xi + 1), m(yi + 1), seed);
  const u = fade(xf),
    v = fade(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** 타일링 fbm: u, v ∈ [0, 1), base = 가장 큰 무늬의 개수 */
export function fbm(u: number, v: number, base: number, oct: number, seed: number, gain = 0.5): number {
  let s = 0,
    amp = 0.5,
    f = base,
    norm = 0;
  for (let o = 0; o < oct; o++) {
    s += amp * vnoise(u * f, v * f, f, seed + o * 17);
    norm += amp;
    amp *= gain;
    f *= 2;
  }
  return s / norm;
}

/** 0..1 높이를 담은 배열을 RGBA 노멀맵(탄젠트 공간)으로 */
export function heightToNormal(h: Float32Array, n: number, strength: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const l = h[y * n + ((x - 1 + n) % n)],
        r = h[y * n + ((x + 1) % n)],
        t = h[((y - 1 + n) % n) * n + x],
        b = h[((y + 1) % n) * n + x];
      let nx = (l - r) * strength,
        ny = (t - b) * strength,
        nz = 1;
      const L = Math.hypot(nx, ny, nz);
      nx /= L;
      ny /= L;
      nz /= L;
      const i = (y * n + x) * 4;
      out[i] = (nx * 0.5 + 0.5) * 255;
      out[i + 1] = (ny * 0.5 + 0.5) * 255;
      out[i + 2] = (nz * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  return out;
}

export function makeTexture(scene: Scene, name: string, n: number, pixels: Uint8ClampedArray, scale = 1): Texture {
  const t = new DynamicTexture(name, { width: n, height: n }, scene, true);
  const ctx = t.getContext() as unknown as CanvasRenderingContext2D;
  const img = ctx.createImageData(n, n);
  img.data.set(pixels);
  ctx.putImageData(img, 0, 0);
  t.update(false);
  t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.uScale = t.vScale = scale;
  t.anisotropicFilteringLevel = 8;
  return t;
}

export interface SurfaceSet {
  albedo: Texture;
  normal: Texture;
  /** 금속도(B) · 거칠기(G) · 차폐(R) — glTF ORM 배치 */
  orm: Texture;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const hex = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/**
 * 공통 생성기: 칸마다 color(u, v) → [r, g, b, 거칠기, 금속도, 높이, 차폐]
 */
export function surface(
  scene: Scene,
  name: string,
  n: number,
  fn: (u: number, v: number) => [number, number, number, number, number, number, number],
  normalStrength: number,
  scale = 1,
): SurfaceSet {
  const alb = new Uint8ClampedArray(n * n * 4),
    orm = new Uint8ClampedArray(n * n * 4),
    hgt = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const [r, g, b, rough, metal, h, ao] = fn(x / n, y / n);
      const i = (y * n + x) * 4;
      alb[i] = r;
      alb[i + 1] = g;
      alb[i + 2] = b;
      alb[i + 3] = 255;
      orm[i] = ao * 255;
      orm[i + 1] = rough * 255;
      orm[i + 2] = metal * 255;
      orm[i + 3] = 255;
      hgt[y * n + x] = h;
    }
  const normal = makeTexture(scene, name + "-normal", n, heightToNormal(hgt, n, normalStrength), scale);
  const ormT = makeTexture(scene, name + "-orm", n, orm, scale);
  normal.gammaSpace = false;
  ormT.gammaSpace = false;
  return { albedo: makeTexture(scene, name + "-albedo", n, alb, scale), normal, orm: ormT };
}

/** 굴삭기 노란 도장: 오렌지 필 미세 요철, 모서리 · 아래쪽 흙때, 긁힘, 칠 벗겨짐 */
export function paintSurface(scene: Scene, base = "#E3A20E"): SurfaceSet {
  const [br, bg, bb] = hex(base);
  return surface(
    scene,
    "paint",
    512,
    (u, v) => {
      const peel = fbm(u, v, 24, 3, 11),
        grime = fbm(u, v, 3, 5, 21),
        mud = fbm(u, v, 6, 5, 31),
        spots = fbm(u, v, 40, 2, 41);
      // 긁힘: 가는 대각선 줄
      const sc = Math.abs(Math.sin((u * 1.7 + v * 0.35) * 260 + fbm(u, v, 8, 2, 51) * 20));
      const scratch = smooth(0.985, 1, sc) * smooth(0.55, 0.75, fbm(u, v, 5, 3, 61));
      // 칠이 벗겨져 밑바탕 금속이 보이는 곳 (흙때 낀 곳에만 작게)
      const chip = smooth(0.78, 0.82, fbm(u, v, 48, 3, 71)) * smooth(0.5, 0.7, grime);
      const dirt = smooth(0.5, 0.9, grime) * 0.38 + smooth(0.66, 0.84, mud) * 0.3 + smooth(0.66, 0.7, spots) * 0.12;
      const d = clamp01(dirt);
      let r = br * (0.93 + 0.1 * peel),
        g = bg * (0.93 + 0.1 * peel),
        b = bb * (0.9 + 0.12 * peel);
      // 흙때 (갈색, 탁함)
      r = lerp(r, 128, d * 0.7);
      g = lerp(g, 104, d * 0.7);
      b = lerp(b, 72, d * 0.7);
      // 긁힘은 밝은 금속 / 칠 벗겨짐은 어두운 녹
      r = lerp(r, 150, scratch);
      g = lerp(g, 146, scratch);
      b = lerp(b, 138, scratch);
      r = lerp(r, 84, chip);
      g = lerp(g, 60, chip);
      b = lerp(b, 44, chip);
      const rough = clamp01(0.38 + 0.08 * peel + d * 0.45 + chip * 0.3 - scratch * 0.15);
      const metal = clamp01(scratch * 0.9 + chip * 0.2);
      const h = peel * 0.15 + d * 0.35 - chip * 0.5 - scratch * 0.3;
      const ao = 1 - d * 0.25;
      return [r, g, b, rough, metal, h, ao];
    },
    2.2,
  );
}

/** 짙은 강철 (궤도 · 하부 · 핀): 녹과 마른 흙 */
export function steelSurface(scene: Scene, name: string, base: string, mudAmount: number, rust: number): SurfaceSet {
  const [br, bg, bb] = hex(base);
  return surface(
    scene,
    name,
    512,
    (u, v) => {
      const n1 = fbm(u, v, 8, 4, 101),
        n2 = fbm(u, v, 3, 5, 111),
        n3 = fbm(u, v, 32, 3, 121);
      const mud = smooth(0.55 - mudAmount * 0.35, 0.8 - mudAmount * 0.3, n2) * mudAmount;
      const ru = smooth(0.6, 0.85, n1) * rust;
      let r = br * (0.85 + 0.25 * n3),
        g = bg * (0.85 + 0.25 * n3),
        b = bb * (0.85 + 0.25 * n3);
      r = lerp(r, 118, ru);
      g = lerp(g, 64, ru);
      b = lerp(b, 36, ru);
      r = lerp(r, 104, mud);
      g = lerp(g, 86, mud);
      b = lerp(b, 64, mud);
      const rough = clamp01(0.55 + 0.2 * n3 + mud * 0.35 + ru * 0.2);
      const metal = clamp01(0.75 - mud * 0.8 - ru * 0.6);
      return [r, g, b, rough, metal, n3 * 0.3 + mud * 0.5 + ru * 0.2, 1 - mud * 0.3];
    },
    3,
  );
}

/** 흙 바닥: 큰 얼룩 + 자갈 + 마른 균열 (타일링) */
export function soilSurface(scene: Scene, name: string, n: number, tone: [string, string], pebbles: number, scale: number, bump = 3.2): SurfaceSet {
  const [a, b] = [hex(tone[0]), hex(tone[1])];
  return surface(
    scene,
    name,
    n,
    (u, v) => {
      const big = fbm(u, v, 4, 5, 201),
        mid = fbm(u, v, 16, 4, 211),
        fine = fbm(u, v, 64, 3, 221);
      // 자갈: 셀 노이즈 비슷하게 — 작은 밝은 점
      const pv = fbm(u, v, Math.round(n / 5.3), 2, 231);
      const peb = smooth(0.74 - pebbles * 0.08, 0.8 - pebbles * 0.08, pv);
      const mix = smooth(0.2, 0.85, big);
      let r = lerp(a[0], b[0], mix) * (0.91 + 0.16 * mid) * (0.94 + 0.12 * fine),
        g = lerp(a[1], b[1], mix) * (0.91 + 0.16 * mid) * (0.94 + 0.12 * fine),
        bl = lerp(a[2], b[2], mix) * (0.91 + 0.16 * mid) * (0.94 + 0.12 * fine);
      r = lerp(r, 120 + 30 * fine, peb * 0.45);
      g = lerp(g, 114 + 30 * fine, peb * 0.45);
      bl = lerp(bl, 104 + 30 * fine, peb * 0.45);
      const crack = smooth(0.975, 1, 1 - Math.abs(mid - 0.5) * 2) * 0.35;
      r *= 1 - crack * 0.35;
      g *= 1 - crack * 0.35;
      bl *= 1 - crack * 0.35;
      const h = mid * 0.25 + fine * 0.25 + peb * 0.6 - crack * 0.3;
      return [r, g, bl, clamp01(0.86 + 0.1 * fine - peb * 0.2), 0, h, 1 - crack * 0.5];
    },
    bump,
    scale,
  );
}

/** 부드러운 원형 점 (먼지 · 연기 입자용) */
export function puffTexture(scene: Scene, name: string): Texture {
  const n = 128,
    px = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / n - 0.5,
        dy = (y + 0.5) / n - 0.5,
        r = Math.hypot(dx, dy) * 2;
      const wob = fbm(x / n, y / n, 6, 3, 301);
      const a = clamp01(1 - r) ** 1.6 * (0.55 + 0.45 * wob);
      const i = (y * n + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = 255;
      px[i + 3] = a * 255;
    }
  const t = new DynamicTexture(name, { width: n, height: n }, scene, true);
  const ctx = t.getContext() as unknown as CanvasRenderingContext2D;
  const img = ctx.createImageData(n, n);
  img.data.set(px);
  ctx.putImageData(img, 0, 0);
  t.update(false);
  t.hasAlpha = true;
  return t;
}
