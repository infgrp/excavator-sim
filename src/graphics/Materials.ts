/* 물리 기반(PBR) 재질 모음. 환경광(IBL)은 Lighting 이 만든 하늘 반사 큐브맵을 쓴다. */
import { Color3, PBRMaterial, Scene, Texture } from "@babylonjs/core";

/** public/assets/tex/<name>/ 의 실사 질감 (Poly Haven CC0): 색 · 노멀(GL) · ARM(차폐 · 거칠기 · 금속) */
export function realSet(scene: Scene, name: string, uv = 1, diff = "diff.jpg"): SurfaceSet {
  const base = import.meta.env.BASE_URL + "assets/tex/" + name + "/";
  const t = (f: string, gamma: boolean) => { const x = new Texture(base + f, scene, false, false, Texture.TRILINEAR_SAMPLINGMODE); x.gammaSpace = gamma; x.uScale = x.vScale = uv; x.anisotropicFilteringLevel = 16; return x; };
  return { albedo: t(diff, true), normal: t("nor.jpg", false), orm: t("arm.jpg", false) };
}
import { steelSurface, type SurfaceSet } from "./Procedural";

export interface MatLib {
  diamond: PBRMaterial; // 미끄럼 방지 줄무늬판 (갑판 · 계단)
  mud: PBRMaterial; // 하부에 엉겨 붙은 진흙
  wornSteel: PBRMaterial; // 버킷 안쪽처럼 닳아 반짝이는 맨 강철
  paint: PBRMaterial; // 노란 도장 (마모 · 흙때)
  paintDark: PBRMaterial; // 검정 도장 (캡 틀, 난간)
  steel: PBRMaterial; // 궤도 슈 · 하부 (녹 · 흙)
  castSteel: PBRMaterial; // 스프로킷 · 이빨 (닳아 반짝이는 주철)
  chrome: PBRMaterial; // 유압 실린더 로드
  rubber: PBRMaterial; // 호스 · 실링
  glass: PBRMaterial; // 캡 유리
  seat: PBRMaterial;
  plastic: PBRMaterial;
  lens: PBRMaterial; // 작업등 렌즈
  soil: PBRMaterial; // 흙덩이
  binPaint: PBRMaterial; // 적재함 (빨강 도장, 녹)
  galv: PBRMaterial; // 아연 도금 (펜스, 파이프)
  concrete: PBRMaterial;
  cone: PBRMaterial;
  reflective: PBRMaterial;
}

function pbr(scene: Scene, name: string, o: {
  color?: string; set?: SurfaceSet; metal?: number; rough?: number; alpha?: number; clear?: number; uv?: number;
}): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = o.color ? Color3.FromHexString(o.color).toLinearSpace() : Color3.White();
  m.metallic = o.metal ?? 0;
  m.roughness = o.rough ?? 0.6;
  if (o.set) {
    const s = o.set;
    m.albedoTexture = s.albedo;
    m.bumpTexture = s.normal;
    m.bumpTexture.level = 1;
    m.metallicTexture = s.orm;
    m.useRoughnessFromMetallicTextureGreen = true;
    m.useMetallnessFromMetallicTextureBlue = true;
    m.useAmbientOcclusionFromMetallicTextureRed = true;
    m.metallic = 1;
    m.roughness = 1;
    if (o.uv) for (const t of [s.albedo, s.normal, s.orm]) t.uScale = t.vScale = o.uv;
  }
  if (o.alpha !== undefined) {
    m.alpha = o.alpha;
    m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  }
  if (o.clear) {
    m.clearCoat.isEnabled = true;
    m.clearCoat.intensity = o.clear;
    m.clearCoat.roughness = 0.12;
  }
  m.realTimeFiltering = true;
  m.environmentIntensity = 1;
  return m;
}

export function buildMaterials(scene: Scene): MatLib {
  // 굴삭기 도장: 실제 낡은 도장 철판(Poly Haven green_metal_rust)을 노랗게 다시 칠한 사진 — 녹 자국 · 긁힘 · 오렌지 필이 진짜
  const paintSet = realSet(scene, "green_metal_rust", 0.9, "diff_yellow.jpg");
  const steelSet = steelSurface(scene, "track-steel", "#4A463F", 0.8, 0.45);
  const castSet = steelSurface(scene, "cast-steel", "#5B5853", 0.35, 0.25);
  const binSet = realSet(scene, "rusty_metal_04", 1);
  const soilSet = realSet(scene, "brown_mud_dry", 0.5);
  const m: MatLib = {
    paint: pbr(scene, "paint-yellow", { set: paintSet, clear: 0.25 }),
    diamond: pbr(scene, "diamond-plate", { set: realSet(scene, "metal_plate", 1.6) }),
    mud: pbr(scene, "caked-mud", { set: realSet(scene, "brown_mud_02", 1.2) }),
    wornSteel: pbr(scene, "worn-steel", { set: realSet(scene, "metal_plate_02", 1.0) }),
    paintDark: pbr(scene, "paint-black", { color: "#1C1D1F", rough: 0.55, clear: 0.2 }),
    steel: pbr(scene, "track-steel", { set: steelSet }),
    castSteel: pbr(scene, "cast-steel", { set: castSet }),
    chrome: pbr(scene, "chrome", { color: "#E8E8EA", metal: 1, rough: 0.07 }),
    rubber: pbr(scene, "rubber", { color: "#141414", rough: 0.82 }),
    glass: pbr(scene, "cab-glass", { color: "#2A3F46", metal: 0, rough: 0.02, alpha: 0.2 }),
    seat: pbr(scene, "seat-fabric", { color: "#24272B", rough: 0.92 }),
    plastic: pbr(scene, "plastic", { color: "#2C2E31", rough: 0.6 }),
    lens: pbr(scene, "lens", { color: "#DDE7EE", metal: 0.2, rough: 0.05 }),
    soil: pbr(scene, "soil-clod", { set: soilSet }),
    binPaint: pbr(scene, "bin-paint", { set: binSet }),
    galv: pbr(scene, "galvanized", { color: "#A7ACAE", metal: 0.9, rough: 0.42 }),
    concrete: pbr(scene, "concrete", { color: "#9C9A94", rough: 0.88 }),
    cone: pbr(scene, "cone-orange", { color: "#F0571B", rough: 0.45, clear: 0.3 }),
    reflective: pbr(scene, "reflective-white", { color: "#F2F2F2", rough: 0.25 }),
  };
  m.glass.indexOfRefraction = 1.52;
  m.glass.backFaceCulling = false;
  m.glass.reflectivityColor = new Color3(0.25, 0.25, 0.25);
  m.lens.emissiveColor = new Color3(0.05, 0.05, 0.04);
  m.soil.bumpTexture!.level = 1.2;
  m.binPaint.albedoColor = Color3.FromHexString("#E2B5A6").toLinearSpace();
  m.paint.bumpTexture!.level = 0.6;
  for (const t of [paintSet.albedo, paintSet.normal, paintSet.orm]) t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
  return m;
}
