/* 사실적 그래픽 묶음: 조명 · 환경 반사(IBL) · 계단식 그림자 · 후처리 · 흙덩이 · 먼지 · 배기 연기.
 * 물리와 조작 코드는 건드리지 않는다. 쿼리 ?q=low 이면 무거운 효과를 줄인다. */
import {
  CascadedShadowGenerator,
  Color3,
  Color4,
  DefaultRenderingPipeline,
  DirectionalLight,
  Engine,
  HDRCubeTexture,
  StandardMaterial,
  Texture,
  ImageProcessingConfiguration,
  Matrix,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  Quaternion,
  Scene,
  SSAO2RenderingPipeline,
  Camera,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import type { ExcavatorBuilder } from "../excavator/ExcavatorBuilder";
import type { Environment } from "../scene/Environment";
import type { SoilManager } from "../physics/SoilManager";
import { DetailModel } from "./DetailModel";
import { buildMaterials } from "./Materials";
import { fbm, puffTexture } from "./Procedural";
import { World } from "./World";

export interface Graphics { update(load: number): void }

export function createGraphics(o: { scene: Scene; engine: Engine; model: ExcavatorBuilder; environment: Environment; soil: SoilManager; cameras: Camera[] }): Graphics {
  const { scene, engine, model, environment, soil, cameras } = o;
  const low = new URLSearchParams(location.search).get("q") === "low";
  const qp = new URLSearchParams(location.search), noAO = qp.has("noao"), msaa = qp.has("nomsaa") ? 1 : 4;
  engine.setHardwareScalingLevel(low ? Math.max(1, devicePixelRatio / 1.25) : 1 / Math.min(devicePixelRatio, 1.5));

  // ── 하늘: 실사 HDRI (Poly Haven CC0, kloofendal 48° 맑음 · 뭉게구름). 배경이자 모든 재질의 주변광 · 반사.
  //    사진 속 해는 HDRI 좌표 (x = cos A, z = sin A) 에서 방위 A = 52.5°, 고도 47.9° (화면으로 맞춰 확인한 값).
  //    하늘을 rot 만큼 돌리면 해 방향은 RotationY(−rot) 만큼 돈다. 해가 굴삭기 뒤 · 왼쪽 위에서 비추도록 돌린다.
  const hdrUrl = import.meta.env.BASE_URL + "assets/sky/sky_2k.hdr";
  const SUN_A = (52.5 * Math.PI) / 180, SUN_EL = (47.9 * Math.PI) / 180;
  const base = new Vector3(Math.cos(SUN_EL) * Math.cos(SUN_A), Math.sin(SUN_EL), Math.cos(SUN_EL) * Math.sin(SUN_A));
  const want = Math.atan2(-0.58, 0.52);
  let rot = 0, best = 9;
  for (let r = 0; r < Math.PI * 2; r += 0.002) {
    const d = Vector3.TransformCoordinates(base, Matrix.RotationY(-r)), e = Math.abs(Math.atan2(Math.sin(Math.atan2(d.z, d.x) - want), Math.cos(Math.atan2(d.z, d.x) - want)));
    if (e < best) { best = e; rot = r; }
  }
  const sunPos = Vector3.TransformCoordinates(base, Matrix.RotationY(-rot)).normalize();
  const sunDir = sunPos.scale(-1);
  for (const l of scene.lights.slice()) l.dispose();
  environment.shadows.dispose();
  const sun = new DirectionalLight("sun", sunDir, scene);
  sun.position = sunPos.scale(60);
  sun.intensity = 3.1;
  sun.diffuse = new Color3(1, 0.96, 0.9);

  const env = new HDRCubeTexture(hdrUrl, scene, low ? 128 : 256, false, true, false, true);
  env.rotationY = rot;
  scene.environmentTexture = env;
  scene.environmentIntensity = 0.85;
  // 배경은 같은 하늘의 8K 사진 (조명용 HDR 보다 훨씬 선명하다). 돔 회전 −rot + π/2 가 HDR 과 같은 방향 (화면으로 확인).
  //    (PhotoDome 의 배경 재질은 SSAO 사전 패스와 함께 쓰면 다른 물체를 덮어 버려서, 안쪽을 보는 구에 직접 입힌다.
  //     구의 v 는 사진과 위아래가 반대라 vScale = −1)
  const skyTex = new Texture(import.meta.env.BASE_URL + "assets/sky/" + (low ? "sky_4k.jpg" : "sky_8k.jpg"), scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
  skyTex.vScale = -1;
  skyTex.anisotropicFilteringLevel = 8;
  const domeMat = new StandardMaterial("sky-photo-mat", scene);
  domeMat.emissiveTexture = skyTex;
  domeMat.disableLighting = true;
  domeMat.backFaceCulling = false;
  domeMat.fogEnabled = false;
  const dome = MeshBuilder.CreateSphere("sky-photo", { diameter: 5000, segments: 64, sideOrientation: Mesh.BACKSIDE }, scene);
  dome.material = domeMat;
  dome.rotation.y = -rot + Math.PI / 2;
  dome.infiniteDistance = true;
  dome.isPickable = false;

  const mats = buildMaterials(scene);
  const world = new World(scene, mats);
  const detail = new DetailModel(scene, model, mats);

  // ── 안개 (공기 원근, HDRI 지평선 색에 맞춤)
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.003;
  scene.fogColor = new Color3(0.6, 0.66, 0.72);
  scene.clearColor = new Color4(0.6, 0.66, 0.72, 1);

  // ── 그림자: 계단식(가까운 곳은 촘촘하게)
  const csm = new CascadedShadowGenerator(low ? 1024 : 2048, sun);
  csm.numCascades = low ? 2 : 4;
  csm.lambda = 0.82;
  csm.cascadeBlendPercentage = 0.08;
  csm.stabilizeCascades = true;
  csm.shadowMaxZ = 70;
  csm.usePercentageCloserFiltering = true;
  csm.filteringQuality = low ? CascadedShadowGenerator.QUALITY_LOW : CascadedShadowGenerator.QUALITY_HIGH;
  csm.bias = 0.0018;
  csm.normalBias = 0.012;
  csm.darkness = 0;
  const casters = [...detail.casters, ...world.casters];

  // ── 흙덩이: 물리 입자(공)는 숨기고, 모양이 제각각인 흙덩이 3종을 얇은 인스턴스로 그 자리에 그린다
  const clodSrc = soil.particles[0]?.mesh.sourceMesh;
  for (const p of soil.particles) p.mesh.isVisible = false;
  if (clodSrc) clodSrc.isVisible = false;
  const variants: Mesh[] = [];
  for (let v = 0; v < 3; v++) {
    const ico = MeshBuilder.CreateIcoSphere("clod-" + v, { radius: 1, subdivisions: 3, flat: false }, scene);
    const p = ico.getVerticesData("position")!;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2];
      const k = (0.62 + 0.85 * fbm(x * 0.45 + 0.5 + v * 0.17, (y + z * 0.8) * 0.45 + 0.5, 4, 4, 1001 + v * 7) ** 1.3) * (0.9 + 0.2 * fbm(x * 0.5 + 0.5, (z - y) * 0.5 + 0.5, 16, 3, 1101 + v));
      p[i] = x * k * 1.2; p[i + 1] = y * k * 0.85; p[i + 2] = z * k * 1.05;
    }
    ico.updateVerticesData("position", p);
    const nr: number[] = []; VertexData.ComputeNormals(p, ico.getIndices()!, nr); ico.updateVerticesData("normal", nr);
    ico.material = mats.soil;
    ico.receiveShadows = true;
    ico.alwaysSelectAsActiveMesh = true;
    variants.push(ico);
    casters.push(ico);
  }
  const clodRot = soil.particles.map((_, i) => Quaternion.RotationYawPitchRoll(i * 2.399, i * 1.13, i * 0.71));
  const clodScale = soil.particles.map((_, i) => 1.15 + 0.3 * Math.sin(i * 12.9898) ** 2);
  const bufs = variants.map((v, k) => {
    const count = soil.particles.filter((_, i) => i % 3 === k).length;
    const b = new Float32Array(count * 16);
    v.thinInstanceSetBuffer("matrix", b, 16, false);
    return b;
  });
  const tmp = new Matrix(), local = new Matrix();
  const syncClods = () => {
    const idx = [0, 0, 0];
    soil.particles.forEach((p, i) => {
      const k = i % 3, s = clodScale[i];
      Matrix.ComposeToRef(new Vector3(s, s, s), clodRot[i], Vector3.ZeroReadOnly, local);
      local.multiplyToRef(p.mesh.getWorldMatrix(), tmp);
      tmp.copyToArray(bufs[k], idx[k]++ * 16);
    });
    variants.forEach((v) => v.thinInstanceBufferUpdated("matrix"));
  };
  syncClods();

  for (const c of casters) csm.addShadowCaster(c);
  void world.loadProps((m) => csm.addShadowCaster(m)).catch((e) => console.warn("소품을 불러오지 못했습니다", e));
  for (const msh of scene.meshes) if (msh.isVisible && !world.skyMeshes.includes(msh as Mesh)) msh.receiveShadows = true;
  for (const r of world.receivers) r.receiveShadows = true;

  // ── 후처리: HDR · ACES 톤매핑 · 주변 차폐 · 블룸 · 렌즈 느낌
  const pipe = new DefaultRenderingPipeline("film", true, scene, cameras);
  pipe.samples = low ? 1 : msaa;
  pipe.fxaaEnabled = low;
  pipe.imageProcessingEnabled = true;
  const ip = pipe.imageProcessing;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = 1.2;
  ip.contrast = 1.12;
  ip.vignetteEnabled = true;
  ip.vignetteWeight = 1.6;
  ip.vignetteColor = new Color4(0.05, 0.04, 0.03, 0);
  pipe.bloomEnabled = !low;
  pipe.bloomThreshold = 0.9;
  pipe.bloomWeight = 0.12;
  pipe.bloomKernel = 64;
  pipe.bloomScale = 0.5;
  pipe.sharpenEnabled = !low;
  pipe.sharpen.edgeAmount = 0.22;
  pipe.grainEnabled = !low;
  pipe.grain.intensity = 2.5;
  pipe.grain.animated = true;
  pipe.chromaticAberrationEnabled = !low;
  pipe.chromaticAberration.aberrationAmount = 6;
  pipe.chromaticAberration.radialIntensity = 0.6;
  if (!low && !noAO) {
    const ssao = new SSAO2RenderingPipeline("ssao", scene, { ssaoRatio: 0.6, blurRatio: 1 }, cameras);
    ssao.radius = 1.4;
    ssao.totalStrength = 1.15;
    ssao.base = 0.08;
    ssao.samples = 16;
    ssao.maxZ = 90;
    ssao.expensiveBlur = true;
    // 주변 차폐가 쓰는 사전 패스도 같은 다중 샘플로 (안 맞추면 화면이 비어 보인다)
    if (scene.prePassRenderer) scene.prePassRenderer.samples = msaa;
  }

  // ── 먼지 (빠르게 움직이는 흙덩이에서) · 배기 연기
  const puff = puffTexture(scene, "puff");
  const dust = new ParticleSystem("dust", 1600, scene);
  dust.particleTexture = puff;
  dust.emitter = Vector3.Zero();
  dust.minSize = 0.25; dust.maxSize = 0.9;
  dust.minLifeTime = 1.2; dust.maxLifeTime = 3.2;
  dust.emitRate = 0;
  dust.color1 = new Color4(0.55, 0.47, 0.37, 0.16);
  dust.color2 = new Color4(0.62, 0.55, 0.45, 0.12);
  dust.colorDead = new Color4(0.65, 0.6, 0.52, 0);
  dust.minEmitPower = 0.1; dust.maxEmitPower = 0.5;
  dust.direction1 = new Vector3(-0.5, 0.6, -0.5); dust.direction2 = new Vector3(0.5, 1.2, 0.5);
  dust.gravity = new Vector3(0.15, 0.08, 0.1);
  dust.minAngularSpeed = -0.6; dust.maxAngularSpeed = 0.6;
  dust.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  dust.addSizeGradient(0, 0.4); dust.addSizeGradient(1, 2.2);
  let movers: Vector3[] = [];
  dust.startPositionFunction = (_w, pos) => {
    const p = movers[Math.floor(Math.random() * movers.length)] ?? Vector3.ZeroReadOnly;
    pos.set(p.x + (Math.random() - 0.5) * 0.2, p.y, p.z + (Math.random() - 0.5) * 0.2);
  };
  dust.start();

  const smoke = new ParticleSystem("exhaust", 600, scene);
  smoke.particleTexture = puff;
  smoke.emitter = detail.exhaustTip as unknown as Vector3;
  smoke.minSize = 0.08; smoke.maxSize = 0.16;
  smoke.minLifeTime = 1.2; smoke.maxLifeTime = 2.6;
  smoke.color1 = new Color4(0.22, 0.22, 0.22, 0.32);
  smoke.color2 = new Color4(0.3, 0.3, 0.3, 0.25);
  smoke.colorDead = new Color4(0.5, 0.5, 0.5, 0);
  smoke.direction1 = new Vector3(-0.1, 1, -0.1); smoke.direction2 = new Vector3(0.1, 1.3, 0.1);
  smoke.minEmitPower = 0.8; smoke.maxEmitPower = 1.4;
  smoke.gravity = new Vector3(0.25, 0.15, 0.15);
  smoke.addSizeGradient(0, 0.5); smoke.addSizeGradient(1, 4);
  smoke.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  smoke.emitRate = 8;
  smoke.start();

  let dustAcc = 0;
  const t0 = performance.now();
  return {
    update(load: number) {
      detail.update();
      syncClods();
      // 움직이는 흙덩이 위치 (먼지 발생 지점)
      movers = [];
      let speedSum = 0;
      for (const p of soil.particles) {
        const v = p.aggregate.body.getLinearVelocity().length();
        if (v > 0.9 && performance.now() - t0 > 4000) { movers.push(p.mesh.position); speedSum += Math.min(3, v); }
      }
      dustAcc += speedSum * 0.9;
      const n = Math.floor(dustAcc);
      dustAcc -= n;
      if (movers.length && n > 0) dust.manualEmitCount = Math.min(40, n);
      smoke.emitRate = 6 + 55 * Math.min(1, load);
      const k = Math.min(1, load);
      smoke.color1.set(0.16, 0.16, 0.16, 0.3 + 0.25 * k);
    },
  };
}
