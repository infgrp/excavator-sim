/* 작업 현장: 하늘 · 구름 · 지형(흙 질감과 먼 언덕) · 적재함 · 소품. 물리 상자는 그대로 두고 숨긴다. */
import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import { BIN } from "../config/constants";
import { rbox } from "./Geo";
import type { MatLib } from "./Materials";
import { fbm, makeTexture, soilSurface } from "./Procedural";

export class World {
  readonly casters: Mesh[] = [];
  readonly receivers: Mesh[] = [];
  readonly skyMeshes: Mesh[] = [];

  constructor(private scene: Scene, private m: MatLib, sunDir: Vector3) {
    for (const mesh of scene.meshes)
      if (/^(ground|bin-|dig-boundary|survey-grid|safety-cone)/.test(mesh.name)) mesh.isVisible = false;
    // 하늘: 지평선은 옅은 안개빛, 위로 갈수록 파랑, 해 둘레는 따뜻하게 밝다 (값은 선형 공간)
    const sun = sunDir.scale(-1).normalize();
    const lin = (h: string) => Color3.FromHexString(h).toLinearSpace();
    const horizon = lin("#DCE3E6"), low = lin("#B8CCDD"), mid = lin("#8DB1D8"), zen = lin("#5D8DCB"), glow = lin("#FFF1D6");
    const dome = MeshBuilder.CreateSphere("sky-dome", { diameter: 3000, segments: 48, sideOrientation: Mesh.BACKSIDE }, scene);
    const dp = dome.getVerticesData("position")!, dc: number[] = [];
    for (let i = 0; i < dp.length; i += 3) {
      const d = new Vector3(dp[i], dp[i + 1], dp[i + 2]).normalize(), e = Math.max(0, d.y);
      let c = e < 0.08 ? Color3.Lerp(horizon, low, e / 0.08) : e < 0.4 ? Color3.Lerp(low, mid, (e - 0.08) / 0.32) : Color3.Lerp(mid, zen, (e - 0.4) / 0.6);
      const sd = Math.max(0, Vector3.Dot(d, sun));
      c = Color3.Lerp(c, glow, 0.55 * sd ** 24 + 0.18 * sd ** 4);
      const k = 1.25;
      dc.push(c.r * k, c.g * k, c.b * k, 1);
    }
    dome.setVerticesData("color", dc);
    const skyMat = new PBRMaterial("sky-dome-mat", scene);
    skyMat.unlit = true; skyMat.albedoColor = Color3.White(); skyMat.fogEnabled = false; skyMat.backFaceCulling = false;
    dome.material = skyMat;
    dome.infiniteDistance = true;
    dome.isPickable = false;
    this.skyMeshes.push(dome);
    const disc = MeshBuilder.CreateDisc("sun-disc", { radius: 9, tessellation: 32 }, scene);
    disc.position = sun.scale(1400);
    disc.lookAt(Vector3.Zero());
    const dm = new PBRMaterial("sun-mat", scene);
    dm.unlit = true; dm.albedoColor = new Color3(30, 27, 22); dm.fogEnabled = false;
    disc.material = dm;
    disc.infiniteDistance = true;
    this.skyMeshes.push(disc);
    this.buildClouds();
    this.buildTerrain();
    this.buildBin();
    this.buildProps();
  }

  private buildClouds() {
    const n = 1024, px = new Uint8ClampedArray(n * n * 4);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const u = x / n, v = y / n;
        const c = fbm(u, v, 4, 6, 901, 0.55), d = fbm(u + 0.31, v + 0.17, 8, 4, 911);
        const a = Math.min(1, Math.max(0, (c - 0.47) * 2.6)) * (0.7 + 0.3 * d);
        const i = (y * n + x) * 4, shade = 225 + 30 * (1 - d) - 30 * a;
        px[i] = shade; px[i + 1] = shade; px[i + 2] = shade + 8; px[i + 3] = a * 255;
      }
    const tex = makeTexture(this.scene, "clouds", n, px, 3);
    tex.hasAlpha = true;
    const mat = new StandardMaterial("cloud-mat", this.scene);
    mat.diffuseTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.emissiveColor = new Color3(0.95, 0.96, 1);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.fogEnabled = false;
    const p = MeshBuilder.CreateGround("clouds", { width: 2400, height: 2400 }, this.scene);
    p.position.y = 320;
    p.rotation.z = Math.PI;
    p.material = mat;
    p.isPickable = false;
    this.skyMeshes.push(p);
  }

  /** 지면: 작업장 안은 평평(물리 바닥과 일치), 바깥으로 갈수록 언덕 */
  private buildTerrain() {
    const size = 360, sub = 220;
    const g = MeshBuilder.CreateGround("terrain", { width: size, height: size, subdivisions: sub, updatable: true }, this.scene);
    const pos = g.getVerticesData("position")!;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i], z = pos[i + 2], r = Math.hypot(x, z);
      const hills = (fbm(x / 900 + 0.5, z / 900 + 0.5, 3, 5, 501) - 0.35) * 26;
      const ripple = (fbm(x / 60 + 0.5, z / 60 + 0.5, 4, 3, 511) - 0.5) * 0.5;
      const w = Math.min(1, Math.max(0, (r - 16) / 40));
      pos[i + 1] = Math.max(-0.3, w * w * (3 - 2 * w) * (hills + 2) + w * ripple) - (r < 15 ? 0 : 0.002);
    }
    g.updateVerticesData("position", pos);
    const nrm: number[] = [];
    VertexData.ComputeNormals(pos, g.getIndices()!, nrm);
    g.updateVerticesData("normal", nrm);
    const set = soilSurface(this.scene, "ground", 1024, ["#8A7A63", "#978670"], 0.7, size / 45, 1.3);
    const mat = new PBRMaterial("ground-mat", this.scene);
    mat.albedoTexture = set.albedo;
    mat.bumpTexture = set.normal;
    mat.metallicTexture = set.orm;
    set.normal.level = 0.7;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = true;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.metallic = 1;
    mat.roughness = 1;
    mat.realTimeFiltering = true;
    // 가까이서 보이는 잔 무늬 (상세 지도)
    const det = soilSurface(this.scene, "ground-detail", 512, ["#7A6A52", "#958061"], 1, 1, 1.6);
    mat.detailMap.isEnabled = true;
    const dTex = this.detailFrom(det);
    dTex.uScale = dTex.vScale = size / 1.6;
    mat.detailMap.texture = dTex;
    mat.detailMap.diffuseBlendLevel = 0.25;
    mat.detailMap.bumpLevel = 0.45;
    mat.detailMap.roughnessBlendLevel = 0.3;
    g.material = mat;
    g.receiveShadows = true;
    g.isPickable = false;
    this.receivers.push(g);
    this.skyMeshes.push(g);
    // 파헤친 흙 자리 (토사 더미 주변 · 굴삭기 둘레) — 진하고 축축한 흙, 가장자리 흐림
    this.patch("dug-soil", 0, 4.3, 5.2, 4.4, "#4E3A27", 0.85);
    this.patch("work-dirt", 0, 0, 7, 7, "#6B5940", 0.55);
    this.patch("bin-dirt", BIN.x, BIN.z, 4.2, 4.2, "#5F4E38", 0.5);
    // 궤도 자국
    this.tracks();
  }

  /** soilSurface 를 상세 지도 형식(R 밝기, G 노멀 y, B 거칠기, A 노멀 x)으로 */
  private detailFrom(set: { albedo: Texture; normal: Texture }): Texture {
    const n = 512, c = document.createElement("canvas");
    c.width = c.height = n;
    const ctx = c.getContext("2d")!;
    const read = (t: Texture) => { const dt = t as DynamicTexture; const ctx2 = dt.getContext() as unknown as CanvasRenderingContext2D; return ctx2.getImageData(0, 0, n, n).data; };
    const a = read(set.albedo), nm = read(set.normal), out = ctx.createImageData(n, n);
    for (let i = 0; i < n * n * 4; i += 4) {
      const lum = (a[i] + a[i + 1] + a[i + 2]) / 3;
      out.data[i] = Math.min(255, Math.max(0, 128 + (lum - 120) * 0.5));
      out.data[i + 1] = nm[i + 1];
      out.data[i + 2] = 128;
      out.data[i + 3] = nm[i];
    }
    const dt = new DynamicTexture("detail-map", { width: n, height: n }, this.scene, true);
    (dt.getContext() as unknown as CanvasRenderingContext2D).putImageData(out, 0, 0);
    dt.update(false);
    dt.wrapU = dt.wrapV = Texture.WRAP_ADDRESSMODE;
    return dt;
  }

  private patch(name: string, x: number, z: number, w: number, d: number, color: string, alpha: number) {
    const n = 256, px = new Uint8ClampedArray(n * n * 4);
    const c = Color3.FromHexString(color);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const u = i / n - 0.5, v = j / n - 0.5, r = Math.hypot(u * 1.0, v * 1.0) * 2;
        const ns = fbm(i / n, j / n, 6, 5, 601 + name.length);
        const a = Math.max(0, Math.min(1, (1 - r) * 1.8 + (ns - 0.5) * 1.4)) * alpha;
        const k = (j * n + i) * 4, s = 0.75 + 0.5 * fbm(i / n, j / n, 24, 3, 611);
        px[k] = c.r * 255 * s; px[k + 1] = c.g * 255 * s; px[k + 2] = c.b * 255 * s; px[k + 3] = a * 255;
      }
    const tex = makeTexture(this.scene, name, n, px);
    tex.hasAlpha = true;
    tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const mat = new PBRMaterial(name + "-mat", this.scene);
    mat.albedoTexture = tex;
    mat.useAlphaFromAlbedoTexture = true;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    mat.metallic = 0;
    mat.roughness = 0.95;
    mat.realTimeFiltering = true;
    mat.zOffset = -2;
    const g = MeshBuilder.CreateGround(name, { width: w, height: d }, this.scene);
    g.position.set(x, 0.004, z);
    g.material = mat;
    g.receiveShadows = true;
    g.isPickable = false;
    this.receivers.push(g);
  }

  private tracks() {
    const n = 256, px = new Uint8ClampedArray(n * n * 4);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const bar = Math.sin((j / n) * Math.PI * 2 * 16) > 0.35 ? 1 : 0.35;
        const edge = Math.min(1, Math.min(i, n - i) / 20);
        const ns = fbm(i / n, j / n, 8, 3, 701);
        const a = bar * edge * (0.35 + 0.4 * ns);
        const k = (j * n + i) * 4;
        px[k] = 70; px[k + 1] = 58; px[k + 2] = 44; px[k + 3] = a * 255;
      }
    const tex = makeTexture(this.scene, "track-marks", n, px);
    tex.hasAlpha = true;
    const mat = new PBRMaterial("track-marks-mat", this.scene);
    mat.albedoTexture = tex;
    mat.useAlphaFromAlbedoTexture = true;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    mat.metallic = 0;
    mat.roughness = 1;
    mat.zOffset = -3;
    for (const x of [-0.98, 0.98]) {
      const p = MeshBuilder.CreateGround("track-mark", { width: 0.6, height: 14 }, this.scene);
      p.position.set(x, 0.006, -7.8);
      p.material = mat;
      (mat.albedoTexture as Texture).vScale = 6;
      p.receiveShadows = true;
      this.receivers.push(p);
    }
  }

  /** 철제 적재함: 녹슨 빨강 도장, 바깥 보강 리브, 위 테두리, 걸이 고리 */
  private buildBin() {
    const root = new TransformNode("bin-visual", this.scene);
    root.position.set(BIN.x, 0, BIN.z);
    const add = (mesh: Mesh, pos: number[], mat = this.m.binPaint) => {
      mesh.parent = root; mesh.position.set(pos[0], pos[1], pos[2]); mesh.material = mat;
      this.casters.push(mesh); mesh.receiveShadows = true; return mesh;
    };
    const W = BIN.width, D = BIN.depth, H = BIN.topY, t = 0.05;
    add(rbox("bin-floor-v", this.scene, W, 0.12, D, 0.02), [0, 0.09, 0]);
    for (const s of [-1, 1]) {
      add(rbox("bin-wall-x", this.scene, t, H, D, 0.01), [s * (W / 2 - t / 2), H / 2, 0]);
      const w = add(rbox("bin-wall-z", this.scene, W, H, t, 0.01), [0, H / 2, s * (D / 2 - t / 2)]);
      void w;
      add(rbox("bin-rim-x", this.scene, 0.1, 0.1, D + 0.1, 0.02), [s * (W / 2), H, 0]);
      add(rbox("bin-rim-z", this.scene, W + 0.1, 0.1, 0.1, 0.02), [0, H, s * (D / 2)]);
      for (let k = -2; k <= 2; k++) {
        add(rbox("bin-rib", this.scene, 0.07, H - 0.1, 0.1, 0.01), [s * (W / 2 + 0.03), H / 2, k * 0.55]);
        add(rbox("bin-rib", this.scene, 0.1, H - 0.1, 0.07, 0.01), [k * 0.55, H / 2, s * (D / 2 + 0.03)]);
      }
      add(rbox("bin-skid", this.scene, 0.2, 0.1, D + 0.2, 0.02), [s * (W / 2 - 0.3), 0.05, 0], this.m.steel);
      const lug = MeshBuilder.CreateTorus("bin-lug", { diameter: 0.18, thickness: 0.035, tessellation: 20 }, this.scene);
      lug.rotation.z = Math.PI / 2;
      add(lug, [s * (W / 2 + 0.08), H - 0.15, -D / 2 + 0.3], this.m.steel);
    }
  }

  private buildProps() {
    const m = this.m;
    // 라바콘 (원래 자리)
    for (const [x, z] of [[-2.4, 2.5], [-2.4, 6.3], [1.9, 6.3], [6.4, -2]]) {
      const base = rbox("cone-base", this.scene, 0.38, 0.035, 0.38, 0.04);
      base.position.set(x, 0.018, z); base.material = m.rubber;
      const body = MeshBuilder.CreateCylinder("cone", { diameterTop: 0.045, diameterBottom: 0.27, height: 0.68, tessellation: 36 }, this.scene);
      body.position.set(x, 0.37, z); body.material = m.cone;
      for (const [y, d0, d1] of [[0.5, 0.15, 0.125], [0.33, 0.2, 0.18]]) {
        const band = MeshBuilder.CreateCylinder("cone-band", { diameterTop: d1 + 0.004, diameterBottom: d0 + 0.004, height: 0.075, tessellation: 36 }, this.scene);
        band.position.set(x, y, z); band.material = m.reflective; this.casters.push(band);
      }
      this.casters.push(base, body);
    }
    // 자갈 · 모래 더미
    const mound = (name: string, x: number, z: number, r: number, h: number, tone: [string, string], seed: number) => {
      // 안식각으로 쌓인 더미: 가운데가 둥근 원뿔, 가장자리는 들쭉날쭉
      const s = MeshBuilder.CreateGround(name, { width: r * 2.6, height: r * 2.6, subdivisions: 90, updatable: true }, this.scene);
      const p = s.getVerticesData("position")!;
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i], z = p[i + 2];
        const rr = Math.hypot(x, z) / r * (1 + (fbm(Math.atan2(z, x) / (2 * Math.PI) + 0.5, 0.5, 6, 4, seed) - 0.5) * 0.35);
        const cone = Math.max(0, 1 - rr), top = cone > 0.75 ? 0.75 + (cone - 0.75) * 0.5 : cone;
        const bump = (fbm(x / (r * 4) + 0.5, z / (r * 4) + 0.5, 8, 4, seed + 3) - 0.5) * 0.25 * Math.min(1, cone * 4);
        p[i + 1] = cone > 0 ? h * (top / 0.875) + bump : -0.04;
      }
      s.updateVerticesData("position", p);
      const nr: number[] = []; VertexData.ComputeNormals(p, s.getIndices()!, nr); s.updateVerticesData("normal", nr);
      s.position.set(x, 0, z);
      const set = soilSurface(this.scene, name, 512, tone, 1, 3);
      const mat = new PBRMaterial(name + "-mat", this.scene);
      mat.albedoTexture = set.albedo; mat.bumpTexture = set.normal; mat.metallicTexture = set.orm;
      mat.useRoughnessFromMetallicTextureGreen = mat.useMetallnessFromMetallicTextureBlue = mat.useAmbientOcclusionFromMetallicTextureRed = true;
      mat.metallic = mat.roughness = 1; mat.realTimeFiltering = true;
      s.material = mat; s.receiveShadows = true;
      this.casters.push(s);
    };
    mound("gravel-pile", -9.5, 7, 3.2, 1.8, ["#8C8579", "#A9A397"], 801);
    mound("sand-pile", -12, -3.5, 4, 2.2, ["#B39A72", "#C9B28A"], 811);
    mound("spoil-pile", 10, 9, 3.5, 1.6, ["#6A5039", "#82654A"], 821);
    // 콘크리트 흄관 더미
    for (const [i, [x, y, z]] of [[9.2, 0.5, -6], [10.3, 0.5, -6], [9.75, 1.37, -6]].entries()) {
      const pipe = MeshBuilder.CreateLathe("concrete-pipe", { shape: [new Vector3(0.38, -1.1, 0), new Vector3(0.5, -1.1, 0), new Vector3(0.5, 1.1, 0), new Vector3(0.38, 1.1, 0), new Vector3(0.38, -1.1, 0)], tessellation: 40, closed: true }, this.scene);
      pipe.rotation.x = Math.PI / 2; pipe.position.set(x, y, z + i * 0.05); pipe.material = m.concrete;
      this.casters.push(pipe);
    }
    // 현장 사무실 컨테이너
    const office = rbox("site-office", this.scene, 6, 2.6, 2.4, 0.05, 0.25);
    office.position.set(-13, 1.35, -11); office.rotation.y = 0.35;
    const om = new PBRMaterial("office-mat", this.scene);
    om.albedoColor = Color3.FromHexString("#D9DCD8").toLinearSpace(); om.metallic = 0.2; om.roughness = 0.55; om.realTimeFiltering = true;
    const corr = this.corrugation(); corr.uScale = 6; om.bumpTexture = corr;
    office.material = om; this.casters.push(office);
    const win = MeshBuilder.CreatePlane("office-window", { width: 1.4, height: 0.9 }, this.scene);
    win.parent = office; win.position.set(0.8, 0.25, -1.21); win.material = m.glass;
    // 펜스 (뒤쪽 둘레)
    const fenceTex = this.wireTexture();
    const fm = new PBRMaterial("fence-mesh", this.scene);
    fm.albedoTexture = fenceTex; fm.useAlphaFromAlbedoTexture = true; fm.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST; fm.alphaCutOff = 0.5;
    fm.metallic = 0.85; fm.roughness = 0.4; fm.backFaceCulling = false; fm.realTimeFiltering = true;
    for (let k = -8; k <= 8; k++) {
      const a = -Math.PI / 2 + k * 0.105, R = 22;
      const x = Math.cos(a) * R, z = Math.sin(a) * R;
      const post = MeshBuilder.CreateCylinder("fence-post", { diameter: 0.06, height: 2.1, tessellation: 10 }, this.scene);
      post.position.set(x, 1.05, z); post.material = m.galv; this.casters.push(post);
      if (k < 8) {
        const a2 = a + 0.105, x2 = Math.cos(a2) * R, z2 = Math.sin(a2) * R;
        const panel = MeshBuilder.CreatePlane("fence-panel", { width: Math.hypot(x2 - x, z2 - z), height: 1.9 }, this.scene);
        panel.position.set((x + x2) / 2, 1.05, (z + z2) / 2);
        panel.rotation.y = -Math.atan2(z2 - z, x2 - x);
        panel.material = fm; this.casters.push(panel);
        const foot = rbox("fence-foot", this.scene, 0.7, 0.14, 0.24, 0.03);
        foot.position.set(x, 0.07, z); foot.rotation.y = -a; foot.material = m.concrete; this.casters.push(foot);
      }
    }
    // 먼 산줄기 (공기 원근으로 푸르스름하게 흐려진다)
    const segs = 256, rows = 8, pos: number[] = [], idx: number[] = [], cols: number[] = [];
    // 공기 원근: 아래쪽은 지평선 안개색, 위로 갈수록 조금 짙은 산빛
    const hazeAt = (h: number) => { const t = Math.min(1, Math.max(0, h / 90)); const c = Color3.Lerp(Color3.FromHexString("#C9D3D9").toLinearSpace(), Color3.FromHexString("#8E9CA6").toLinearSpace(), t); return [c.r, c.g, c.b, 1]; };
    for (let r = 0; r <= rows; r++)
      for (let k = 0; k <= segs; k++) {
        const a = (k / segs) * Math.PI * 2, t = r / rows, R = 700 + t * 420;
        const ridge = fbm(k / segs, 0.37, 7, 5, 951) * 0.8 + fbm(k / segs, 0.71, 23, 3, 961) * 0.2;
        const hgt = Math.sin(Math.PI * Math.min(1, t * 1.25)) * (18 + 75 * ridge ** 1.6) * (t < 0.8 ? 1 : (1 - t) * 5);
        pos.push(Math.cos(a) * R, hgt - 2, Math.sin(a) * R);
        cols.push(...hazeAt(hgt));
      }
    for (let r = 0; r < rows; r++)
      for (let k = 0; k < segs; k++) {
        const a = r * (segs + 1) + k, b = a + 1, c = a + segs + 1, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    const hills = new Mesh("far-hills", this.scene), vd = new VertexData(), nr: number[] = [];
    VertexData.ComputeNormals(pos, idx, nr);
    vd.positions = pos; vd.indices = idx; vd.normals = nr; vd.colors = cols; vd.applyToMesh(hills);
    const hm = new PBRMaterial("far-hills-mat", this.scene);
    // 짙은 안개가 산을 지우지 않도록 안개는 끄고, 대신 하늘빛으로 바랜 색을 직접 준다 (공기 원근)
    hm.albedoColor = Color3.White(); hm.unlit = true; hm.fogEnabled = false;
    hm.backFaceCulling = false;
    hills.material = hm; hills.isPickable = false;
    this.skyMeshes.push(hills);
  }

  private corrugation(): Texture {
    const n = 256, h = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) h[y * n + x] = 0.5 + 0.5 * Math.sin((x / n) * Math.PI * 2 * 8);
    const px = new Uint8ClampedArray(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const d = (h[y * n + ((x + 1) % n)] - h[y * n + ((x - 1 + n) % n)]) * 6, L = Math.hypot(d, 1), i = (y * n + x) * 4;
      px[i] = (-d / L * 0.5 + 0.5) * 255; px[i + 1] = 128; px[i + 2] = (1 / L * 0.5 + 0.5) * 255; px[i + 3] = 255;
    }
    const t = makeTexture(this.scene, "corrugation", n, px);
    t.gammaSpace = false;
    return t;
  }
  private wireTexture(): Texture {
    const n = 256, px = new Uint8ClampedArray(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const a = (x + y) % 32, b = (x - y + 1024) % 32;
      const on = a < 2 || b < 2 || y < 6 || y > n - 7;
      const i = (y * n + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = 190; px[i + 3] = on ? 255 : 0;
    }
    const t = makeTexture(this.scene, "fence-wire", n, px);
    t.hasAlpha = true;
    t.uScale = 3; t.vScale = 2;
    return t;
  }
}
