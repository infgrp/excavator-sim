/* 사실적인 굴삭기 겉모양. 물리와 관절은 ExcavatorBuilder 의 노드를 그대로 쓰고,
 * 이 파일은 그 노드들에 보이기만 하는 메시를 단다. 원래 상자 메시는 숨긴다. */
import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  Texture,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import type { ExcavatorBuilder } from "../excavator/ExcavatorBuilder";
import { bezier3, curveFramesYZ, lineFrames, offsetPolyline, plateXZ, plateZY, rbox, roundedRect, sweep, type P2 } from "./Geo";
import type { MatLib } from "./Materials";
import { fbm } from "./Procedural";

const TRACK_X = 0.98,
  WHEEL_Z = 1.06,
  WHEEL_Y = 0.36,
  LOOP_R = 0.305,
  SHOES = 46;

export class DetailModel {
  readonly casters: Mesh[] = [];
  readonly exhaustTip: TransformNode;
  private wheels: { node: TransformNode; side: number; r: number }[] = [];
  private shoes: { meshes: Mesh[]; side: number; buf: Float32Array }[] = [];
  private travel = [0, 0];
  private prevPos: Vector3 | null = null;
  private prevFwd: Vector3 | null = null;
  private cyl: {
    a: TransformNode; b: TransformNode; len: number;
    barrel: Mesh; rod: Mesh; gland: Mesh; cap: Mesh; eyeA: Mesh; eyeB: Mesh;
  }[] = [];
  private loopLen = 0;

  constructor(private scene: Scene, private model: ExcavatorBuilder, private m: MatLib) {
    for (const mesh of model.meshes) mesh.isVisible = false;
    this.buildUndercarriage();
    this.buildUpper();
    this.buildBoom();
    this.buildStick();
    this.buildBucket();
    this.buildCylinders();
    this.exhaustTip = new TransformNode("exhaust-tip", scene);
    this.exhaustTip.parent = model.turret;
    this.exhaustTip.position.set(0.56, 1.24, -0.78);
    this.buildDetails();
    this.grime();
    this.mergeStatic();
    for (const c of this.casters) c.receiveShadows = true;
  }

  /* ───────── 도우미 ───────── */
  private put<T extends Mesh>(mesh: T, parent: TransformNode, mat: PBRMaterial, pos: number[] = [0, 0, 0], rot: number[] = [0, 0, 0], cast = true): T {
    mesh.parent = parent;
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.material = mat;
    if (cast) this.casters.push(mesh);
    mesh.metadata = { ...(mesh.metadata ?? {}), detail: true };
    return mesh;
  }
  private box(name: string, parent: TransformNode, mat: PBRMaterial, size: number[], pos: number[], rot: number[] = [0, 0, 0], r = 0.02) {
    return this.put(rbox(name, this.scene, size[0], size[1], size[2], r), parent, mat, pos, rot);
  }
  /** x 축 방향 원통 (핀 · 바퀴) */
  private cylX(name: string, parent: TransformNode, mat: PBRMaterial, d: number, len: number, pos: number[], tess = 24) {
    const c = MeshBuilder.CreateCylinder(name, { diameter: d, height: len, tessellation: tess }, this.scene);
    return this.put(c, parent, mat, pos, [0, 0, Math.PI / 2]);
  }
  private cylY(name: string, parent: TransformNode, mat: PBRMaterial, d: number, len: number, pos: number[], tess = 20, dTop?: number) {
    const c = MeshBuilder.CreateCylinder(name, { diameterBottom: d, diameterTop: dTop ?? d, height: len, tessellation: tess }, this.scene);
    return this.put(c, parent, mat, pos);
  }
  private tube(name: string, parent: TransformNode, mat: PBRMaterial, pts: Vector3[], r: number) {
    const t = MeshBuilder.CreateTube(name, { path: pts, radius: r, tessellation: 10, cap: Mesh.CAP_ALL }, this.scene);
    return this.put(t, parent, mat);
  }
  private pin(parent: TransformNode, pos: number[], len: number, d = 0.12) {
    this.cylX("pin", parent, this.m.castSteel, d, len, pos);
    for (const s of [-1, 1]) this.cylX("pin-cap", parent, this.m.steel, d * 1.35, 0.025, [pos[0] + (s * len) / 2, pos[1], pos[2]]);
  }

  /* ───────── 하부: 궤도 · 바퀴 ─────────
   * 궤도 한 마디 = 바깥 슈(바닥판 + 3줄 그라우저 + 볼트) + 안쪽 링크 레일 한 쌍 + 부싱(핀).
   * 마디 좌표: +y 가 고리 바깥(땅 쪽), z 가 진행 방향. 46마디가 얇은 인스턴스로 고리를 돈다. */
  private buildUndercarriage() {
    const ch = this.model.chassis, m = this.m;
    const pitch = (2 * (2 * WHEEL_Z) + 2 * Math.PI * LOOP_R) / SHOES;
    const LINK_Y = -0.047, RAIL_X = 0.155;
    const bottomShoe = WHEEL_Y - LOOP_R, linkTopBottomRun = bottomShoe - LINK_Y + 0.028;
    // 가운데 차대 + 선회 베어링
    this.box("carbody", ch, m.steel, [1.5, 0.32, 1.5], [0, 0.56, 0], [0, 0, 0], 0.08);
    this.cylY("swing-ring", ch, m.steel, 1.42, 0.1, [0, 0.76, 0], 40);
    for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; this.cylY("swing-bolt", ch, m.castSteel, 0.03, 0.02, [Math.cos(a) * 0.66, 0.815, Math.sin(a) * 0.66], 6); }
    for (const side of [-1, 1]) {
      const x = side * TRACK_X;
      // 트랙 프레임: 롤러 위 · 상부 롤러 아래, 차대와 잇는 보
      this.box("track-frame", ch, m.mud, [0.3, 0.19, 1.86], [x - side * 0.01, 0.395, 0], [0, 0, 0], 0.05);
      for (const [z, w, h] of [[-0.42, 0.34, 0.05], [0.0, 0.36, 0.07], [0.4, 0.3, 0.045]]) this.box("mud-cake", ch, m.mud, [0.3, h, w], [x - side * 0.01, 0.49 + h / 2 - 0.01, z], [0, 0, 0], 0.03);
      this.box("frame-beam", ch, m.steel, [0.5, 0.22, 0.5], [side * 0.62, 0.52, 0], [0, 0, 0], 0.04);
      this.box("step", ch, m.diamond, [0.1, 0.035, 0.34], [x + side * 0.3, 0.48, 0.5], [0, 0, 0], 0.008);
      // 장력(리코일) 실린더 하우징: 아이들러 뒤
      const rec = MeshBuilder.CreateCylinder("recoil", { diameter: 0.13, height: 0.5, tessellation: 18 }, this.scene);
      this.put(rec, ch, m.steel, [x, 0.36, 0.62], [Math.PI / 2, 0, 0]);
      const rrod = MeshBuilder.CreateCylinder("recoil-rod", { diameter: 0.05, height: 0.2, tessellation: 12 }, this.scene);
      this.put(rrod, ch, m.chrome, [x, 0.36, 0.93], [Math.PI / 2, 0, 0]);
      const wheel = (z: number, y: number, r: number, kind: string) => {
        const node = new TransformNode(kind + "-node", this.scene);
        node.parent = ch;
        node.position.set(x, y, z);
        this.wheels.push({ node, side, r });
        return node;
      };
      // 스프로킷(뒤, 구동): 부싱 간격에 맞춘 12개 이빨, 볼트 박힌 허브, 감속기 하우징
      const R_B = LOOP_R + LINK_Y;              // 부싱이 도는 반지름
      const sp = wheel(-WHEEL_Z, WHEEL_Y, R_B, "sprocket");
      this.cylX("sprocket-disc", sp, m.castSteel, R_B * 2 - 0.04, 0.05, [0, 0, 0], 36);
      this.cylX("sprocket-hub", sp, m.steel, 0.3, 0.16, [0, 0, 0], 24);
      const nT = Math.round((2 * Math.PI * R_B) / pitch);
      for (let k = 0; k < nT; k++) {
        const a = ((k + 0.5) / nT) * Math.PI * 2;
        this.box("sprocket-tooth", sp, m.wornSteel, [0.05, 0.07, 0.06], [0, Math.cos(a) * (R_B + 0.005), Math.sin(a) * (R_B + 0.005)], [a, 0, 0], 0.012);
      }
      for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; this.cylX("hub-bolt", sp, m.castSteel, 0.028, 0.19, [0, Math.cos(a) * 0.11, Math.sin(a) * 0.11], 6); }
      this.cylX("final-drive", ch, m.steel, 0.44, 0.2, [x - side * 0.2, WHEEL_Y, -WHEEL_Z], 28);
      for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; this.cylX("drive-bolt", ch, m.castSteel, 0.025, 0.21, [x - side * 0.2, WHEEL_Y + Math.cos(a) * 0.19, -WHEEL_Z + Math.sin(a) * 0.19], 6); }
      // 아이들러(앞): 링크 레일이 올라타는 두 바퀴 면 + 가운데 플랜지
      const id = wheel(WHEEL_Z, WHEEL_Y, R_B, "idler");
      for (const s2 of [-1, 1]) this.cylX("idler-tread", id, m.castSteel, R_B * 2 - 0.05, 0.06, [s2 * RAIL_X, 0, 0], 32);
      this.cylX("idler-flange", id, m.wornSteel, R_B * 2 - 0.01, 0.2, [0, 0, 0], 32);
      this.cylX("idler-hub", id, m.steel, 0.2, 0.42, [0, 0, 0], 20);
      // 하부 롤러: 링크 레일 위를 구른다 (가운데 · 바깥 플랜지)
      const rollerY = linkTopBottomRun + 0.085;
      for (const z of [-0.66, -0.33, 0, 0.33]) {
        const n = wheel(z, rollerY, 0.085, "roller");
        for (const s2 of [-1, 1]) {
          this.cylX("roller-tread", n, m.castSteel, 0.17, 0.05, [s2 * RAIL_X, 0, 0], 20);
          this.cylX("roller-flange", n, m.wornSteel, 0.205, 0.018, [s2 * (RAIL_X + 0.034), 0, 0], 20);
        }
        this.cylX("roller-core", n, m.steel, 0.15, 0.27, [0, 0, 0], 18);
        this.cylX("roller-end", ch, m.steel, 0.09, 0.38, [x, rollerY, z], 12);
      }
      // 상부 롤러
      const topLink = WHEEL_Y + LOOP_R + LINK_Y - 0.028;
      const cr = wheel(0, topLink - 0.05, 0.05, "carrier");
      this.cylX("carrier", cr, m.castSteel, 0.1, 0.3, [0, 0, 0], 16);
      this.cylX("carrier-arm", ch, m.steel, 0.07, 0.2, [x - side * 0.22, topLink - 0.05, 0], 12);

      // ── 궤도 한 마디
      const P = pitch;
      const plate = rbox("shoe-plate", this.scene, 0.56, 0.016, P - 0.008, 0.006);
      const parts: Mesh[] = [plate];
      for (const [gz, gh] of [[P * 0.33, 0.028], [0, 0.022], [-P * 0.33, 0.022]] as [number, number][]) {
        const g = rbox("grouser", this.scene, 0.56, gh, 0.016, 0.005);
        g.position.set(0, 0.008 + gh / 2, gz);
        parts.push(g);
      }
      for (const bx of [-RAIL_X, RAIL_X]) for (const bz of [P * 0.17, -P * 0.17]) {
        const b = MeshBuilder.CreateCylinder("shoe-bolt", { diameter: 0.026, height: 0.012, tessellation: 6 }, this.scene);
        b.position.set(bx, 0.013, bz);
        parts.push(b);
      }
      const body = Mesh.MergeMeshes(parts, true, true)!;
      body.name = "track-shoe";
      // 땅에 닿아 닳은 그라우저 끝 (반짝이는 맨 강철)
      const tips = Mesh.MergeMeshes([[P * 0.33, 0.028], [0, 0.022], [-P * 0.33, 0.022]].map(([gz, gh]) => { const t = rbox("tip", this.scene, 0.55, 0.004, 0.014, 0.002); t.position.set(0, 0.008 + gh + 0.001, gz); return t; }), true, true)!;
      tips.name = "track-shoe-tips";
      // 링크 레일 한 쌍 (둥근 끝, 옆에서 보면 길쭉한 원) + 부싱 · 핀
      const stadium: P2[] = [];
      for (let k = 0; k <= 16; k++) { const a = -Math.PI / 2 + (k / 16) * Math.PI; stadium.push([P / 2 + 0.012 + Math.cos(a) * 0.028 - 0.028, LINK_Y + Math.sin(a) * 0.028]); }
      for (let k = 0; k <= 16; k++) { const a = Math.PI / 2 + (k / 16) * Math.PI; stadium.push([-P / 2 - 0.012 + Math.cos(a) * 0.028 + 0.028, LINK_Y + Math.sin(a) * 0.028]); }
      const chainParts: Mesh[] = [];
      for (const lx of [-RAIL_X, RAIL_X]) { const l = plateZY("link", this.scene, stadium, 0.042, 1.5); l.position.x = lx; chainParts.push(l); }
      const bush = MeshBuilder.CreateCylinder("bushing", { diameter: 0.052, height: RAIL_X * 2 - 0.04, tessellation: 16 }, this.scene);
      bush.rotation.z = Math.PI / 2; bush.position.set(0, LINK_Y, -P / 2);
      chainParts.push(bush);
      for (const lx of [-1, 1]) { const pin = MeshBuilder.CreateCylinder("pin-end", { diameter: 0.03, height: 0.016, tessellation: 10 }, this.scene); pin.rotation.z = Math.PI / 2; pin.position.set(lx * (RAIL_X + 0.029), LINK_Y, -P / 2); chainParts.push(pin); }
      const chain = Mesh.MergeMeshes(chainParts, true, true)!;
      chain.name = "track-chain";
      const buf = new Float32Array(SHOES * 16);
      const unit: Mesh[] = [];
      for (const [mesh, mat] of [[body, m.steel], [tips, m.wornSteel], [chain, m.castSteel]] as [Mesh, PBRMaterial][]) {
        mesh.parent = ch;
        mesh.position.set(x, 0, 0);
        mesh.material = mat;
        mesh.thinInstanceSetBuffer("matrix", buf, 16, false);
        mesh.receiveShadows = true;
        this.casters.push(mesh);
        unit.push(mesh);
      }
      // 마디마다 흙 묻은 정도를 다르게 (인스턴스 색)
      const col = new Float32Array(SHOES * 4);
      for (let k = 0; k < SHOES; k++) { const g = 0.25 + 0.45 * (fbm(k / SHOES, side > 0 ? 0.3 : 0.7, 6, 3, 1601) - 0.3); col.set([1 - 0.4 * g, 1 - 0.48 * g, 1 - 0.58 * g, 1], k * 4); }
      body.thinInstanceSetBuffer("color", col, 4, true);
      this.shoes.push({ meshes: unit, side, buf });
    }
    this.loopLen = 2 * (2 * WHEEL_Z) + 2 * Math.PI * LOOP_R;
    this.updateTracks(0);
  }

  /** 궤도 한 바퀴 위 호의 길이 s → (z, y, 바깥 법선 각) */
  private loopAt(s: number): [number, number, number] {
    const L = this.loopLen, flat = 2 * WHEEL_Z, arc = Math.PI * LOOP_R;
    s = ((s % L) + L) % L;
    if (s < flat) return [-WHEEL_Z + s, WHEEL_Y - LOOP_R, Math.PI]; // 아래 (바깥 = 아래쪽)
    s -= flat;
    if (s < arc) { const th = -Math.PI / 2 + s / LOOP_R; return [WHEEL_Z + LOOP_R * Math.cos(th), WHEEL_Y + LOOP_R * Math.sin(th), Math.atan2(Math.cos(th), Math.sin(th))]; }
    s -= arc;
    if (s < flat) return [WHEEL_Z - s, WHEEL_Y + LOOP_R, 0];
    s -= flat;
    const th = Math.PI / 2 + s / LOOP_R;
    return [-WHEEL_Z + LOOP_R * Math.cos(th), WHEEL_Y + LOOP_R * Math.sin(th), Math.atan2(Math.cos(th), Math.sin(th))];
  }
  private updateTracks(dt: number) {
    void dt;
    const q = new Quaternion(), mtx = new Matrix(), one = new Vector3(1, 1, 1);
    for (const { meshes, side, buf } of this.shoes) {
      const off = -this.travel[side < 0 ? 0 : 1];
      for (let k = 0; k < SHOES; k++) {
        // 마디 가운데에서 잰 위치 · 방향 (호를 따라 돌 때 판이 원의 접선을 따른다)
        const [z, y, ang] = this.loopAt((k / SHOES) * this.loopLen + off);
        Quaternion.RotationAxisToRef(Vector3.Right(), ang, q);
        Matrix.ComposeToRef(one, q, new Vector3(0, y, z), mtx);
        mtx.copyToArray(buf, k * 16);
      }
      for (const mesh of meshes) mesh.thinInstanceBufferUpdated("matrix");
    }
    for (const w of this.wheels) w.node.rotation.x = this.travel[w.side < 0 ? 0 : 1] / w.r;
  }

  /* ───────── 상부 회전체: 엔진룸 · 카운터웨이트 · 캡 ───────── */
  private buildUpper() {
    const t = this.model.turret, m = this.m;
    this.box("deck", t, m.steel, [1.7, 0.1, 1.9], [0, 0.06, -0.2], [0, 0, 0], 0.03);
    // 캡 앞 · 붐 옆 갑판 (미끄럼 방지 줄무늬판)
    this.box("deck-plate", t, m.diamond, [0.62, 0.02, 0.7], [0.52, 0.65, 0.42], [0, 0, 0], 0.006);
    // 엔진 하우징: 폭 전체 (캡 뒤까지), 위는 평평한 후드
    this.box("engine-housing", t, m.paint, [1.78, 0.62, 0.62], [0, 0.42, -0.7], [0, 0, 0], 0.07);
    this.box("engine-hood", t, m.paint, [0.98, 0.62, 0.5], [0.4, 0.42, -0.2], [0, 0, 0], 0.06);
    this.box("hood-top", t, m.paint, [1.7, 0.05, 0.56], [0, 0.745, -0.7], [0, 0, 0], 0.03);
    this.box("hood-seam", t, m.paintDark, [1.72, 0.012, 0.012], [0, 0.73, -0.42], [0, 0, 0], 0.004);
    // 옆 그릴 (루버)
    this.box("grille-frame", t, m.paintDark, [0.02, 0.34, 0.62], [0.9, 0.44, -0.42], [0, 0, 0], 0.01);
    for (let i = 0; i < 9; i++) this.box("louver", t, m.steel, [0.014, 0.016, 0.56], [0.903, 0.3 + i * 0.034, -0.42], [0, 0, 0], 0.003);
    // 공구함 · 연료탱크 (오른쪽 앞)
    this.box("tank-box", t, m.paint, [0.62, 0.52, 0.78], [0.56, 0.38, 0.36], [0, 0, 0], 0.06);
    this.cylY("fuel-cap", t, m.paintDark, 0.1, 0.05, [0.6, 0.66, 0.5], 16);
    // 카운터웨이트: 위에서 보면 뒤가 둥근 판을 세로로 쓸어 만든다
    const cw: P2[] = [];
    for (let i = 0; i <= 24; i++) { const a = Math.PI + (i / 24) * Math.PI; cw.push([Math.cos(a) * 0.95, -0.78 + Math.sin(a) * 0.5]); }
    const cwm = sweep("counterweight", this.scene, cw.reverse(), lineFrames(new Vector3(0, 0.1, 0), new Vector3(0, 0.76, 0), new Vector3(1, 0, 0), new Vector3(0, 0, 1)), { caps: true });
    this.put(cwm, t, m.paint);
    this.box("cw-top", t, m.paint, [1.7, 0.05, 0.3], [0, 0.78, -0.92], [0, 0, 0], 0.02);
    this.decal(t, "hazard", [0, 0.28, -1.29], [0.9, 0.12], [0, Math.PI, 0], (c, w, h) => {
      for (let i = -2; i < w / 20 + 2; i++) { c.fillStyle = i % 2 ? "#111" : "#F3B700"; c.beginPath(); c.moveTo(i * 20, h); c.lineTo(i * 20 + 20, h); c.lineTo(i * 20 + 20 + h, 0); c.lineTo(i * 20 + h, 0); c.fill(); }
    }, 512, 64);
    this.decal(t, "model-badge", [0.91, 0.62, -0.05], [0.42, 0.11], [0, -Math.PI / 2, 0], (c, w, h) => {
      c.fillStyle = "#1a1a1a"; c.font = `bold ${h * 0.8}px Arial, sans-serif`; c.textBaseline = "middle"; c.fillText("EW85", 4, h / 2 + 2);
    }, 256, 64);
    // 배기관 · 에어클리너 · 난간
    this.cylY("exhaust", t, m.steel, 0.075, 0.48, [0.56, 1.0, -0.78], 16);
    this.cylY("exhaust-tip", t, m.steel, 0.09, 0.06, [0.56, 1.22, -0.78], 16);
    this.cylY("air-cleaner", t, m.paintDark, 0.2, 0.3, [0.2, 0.93, -0.75], 20);
    const rail: Vector3[] = [new Vector3(0.86, 0.76, 0.7), new Vector3(0.86, 1.02, 0.6), new Vector3(0.86, 1.02, -0.85), new Vector3(0.86, 0.79, -0.95)];
    this.tube("handrail", t, m.paintDark, rail, 0.018);
    this.tube("handrail-post", t, m.paintDark, [new Vector3(0.86, 0.76, -0.15), new Vector3(0.86, 1.02, -0.15)], 0.015);
    // 붐 받침 (발치 브래킷)
    for (const s of [-1, 1]) this.put(plateZY("boom-foot", this.scene, [[0.35, 0.12], [0.95, 0.12], [0.85, 0.7], [0.5, 0.75]], 0.05), t, m.paint, [s * 0.27, 0, 0]);
    this.box("boom-cyl-lug", t, m.paint, [0.08, 0.25, 0.25], [0.3, 0.2, 0.15], [0, 0, 0], 0.02);
    this.buildCab(t);
  }

  private buildCab(t: TransformNode) {
    const m = this.m, cx = -0.65, y0 = 0.64, y1 = 1.78, zb = -0.42, zf = 0.78, zft = 0.68, xl = cx - 0.43, xr = cx + 0.43;
    this.box("cab-floor", t, m.paintDark, [0.88, 0.1, 1.24], [cx, 0.62, 0.18], [0, 0, 0], 0.02);
    this.box("cab-skirt", t, m.paint, [0.9, 0.16, 1.22], [cx, 0.72, 0.18], [0, 0, 0], 0.03);
    this.box("cab-roof", t, m.paint, [0.98, 0.07, 1.36], [cx, y1 + 0.04, 0.16], [0, 0, 0], 0.03);
    this.box("cab-roof-rim", t, m.paintDark, [0.94, 0.04, 1.3], [cx, y1 - 0.005, 0.16], [0, 0, 0], 0.015);
    // 기둥 (앞 기둥은 위가 뒤로 기운다)
    const post = (x: number, zBot: number, zTop: number) => this.tube("cab-post", t, m.paintDark, [new Vector3(x, 0.8, zBot), new Vector3(x, y1 - 0.02, zTop)], 0.028);
    for (const x of [xl, xr]) { post(x, zf, zft); post(x, zb, zb); post(x, -0.02, -0.02); }
    // 가로 틀
    const rail = (pts: Vector3[], r = 0.02) => this.tube("cab-rail", t, m.paintDark, pts, r);
    for (const x of [xl, xr]) { rail([new Vector3(x, 1.15, zb), new Vector3(x, 1.15, zf - 0.03)]); rail([new Vector3(x, 0.8, zb), new Vector3(x, 0.8, zf)]); rail([new Vector3(x, y1 - 0.03, zb), new Vector3(x, y1 - 0.03, zft)]); }
    rail([new Vector3(xl, 1.02, zf - 0.02), new Vector3(xr, 1.02, zf - 0.02)]);
    rail([new Vector3(xl, y1 - 0.03, zft), new Vector3(xr, y1 - 0.03, zft)]);
    rail([new Vector3(xl, y1 - 0.03, zb), new Vector3(xr, y1 - 0.03, zb)]);
    rail([new Vector3(xl, 0.8, zf), new Vector3(xr, 0.8, zf)]);
    // 유리
    const pane = (name: string, w: number, h: number, pos: number[], rot: number[]) => {
      const p = MeshBuilder.CreatePlane(name, { width: w, height: h, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      this.put(p, t, m.glass, pos, rot, false);
    };
    const lean = Math.atan2(zf - zft, y1 - 1.02);
    pane("glass-front-up", 0.84, y1 - 1.04, [cx, (y1 + 1.04) / 2, (zf + zft) / 2 - 0.01], [-lean, 0, 0]);
    pane("glass-front-low", 0.84, 0.2, [cx, 0.91, zf - 0.01], [0, 0, 0]);
    for (const x of [xl, xr]) {
      pane("glass-side-up", 1.16, y1 - 1.17, [x, (y1 + 1.17) / 2, 0.15], [0, Math.PI / 2, 0]);
      pane("glass-side-low", 0.75, 0.33, [x, 0.98, 0.38], [0, Math.PI / 2, 0]);
    }
    pane("glass-rear", 0.84, 0.6, [cx, 1.42, zb], [0, 0, 0]);
    this.box("cab-rear-panel", t, m.plastic, [0.86, 0.62, 0.04], [cx, 0.98, zb + 0.01], [0, 0, 0], 0.01);
    // 문 손잡이 · 와이퍼 · 미러 · 작업등
    this.box("door-handle", t, m.chrome, [0.02, 0.03, 0.14], [xl - 0.02, 1.08, -0.18]);
    this.tube("wiper", t, m.rubber, [new Vector3(cx + 0.3, 1.06, zf), new Vector3(cx - 0.05, 1.6, zft + 0.02)], 0.008);
    this.tube("mirror-arm", t, m.paintDark, [new Vector3(xl, 1.5, zft), new Vector3(xl - 0.16, 1.55, zft + 0.08), new Vector3(xl - 0.2, 1.52, zft + 0.1)], 0.012);
    this.box("mirror", t, m.paintDark, [0.03, 0.22, 0.14], [xl - 0.22, 1.47, zft + 0.1], [0, 0.4, 0], 0.01);
    for (const x of [cx - 0.25, cx + 0.25]) {
      this.box("roof-light", t, m.paintDark, [0.12, 0.09, 0.08], [x, y1 + 0.12, zft + 0.05], [0, 0, 0], 0.015);
      this.box("roof-lens", t, m.lens, [0.1, 0.07, 0.01], [x, y1 + 0.12, zft + 0.095], [0, 0, 0], 0.01);
    }
    // 실내: 좌석 · 콘솔 · 조이스틱 · 모니터
    this.box("seat-base", t, m.plastic, [0.42, 0.18, 0.4], [cx, 0.78, -0.12], [0, 0, 0], 0.03);
    this.box("seat-cushion", t, m.seat, [0.46, 0.1, 0.46], [cx, 0.92, -0.1], [0, 0, 0], 0.045);
    this.box("seat-back", t, m.seat, [0.46, 0.56, 0.1], [cx, 1.22, -0.33], [-0.18, 0, 0], 0.05);
    this.box("headrest", t, m.seat, [0.28, 0.16, 0.08], [cx, 1.57, -0.4], [-0.18, 0, 0], 0.03);
    for (const s of [-1, 1]) {
      this.box("console", t, m.plastic, [0.14, 0.24, 0.5], [cx + s * 0.32, 0.86, -0.05], [0, 0, 0], 0.03);
      this.cylY("joystick", t, m.rubber, 0.03, 0.16, [cx + s * 0.32, 1.05, 0.12], 10);
      this.put(MeshBuilder.CreateSphere("joystick-knob", { diameter: 0.06, segments: 10 }, this.scene), t, m.plastic, [cx + s * 0.32, 1.14, 0.12]);
    }
    for (const s of [-1, 1]) this.cylY("travel-lever", t, m.paintDark, 0.022, 0.32, [cx + s * 0.1, 0.86, 0.55], 8);
    this.box("monitor", t, m.plastic, [0.2, 0.14, 0.04], [xr - 0.08, 1.2, zf - 0.1], [-0.2, -0.4, 0], 0.01);
    this.box("floor-mat", t, m.rubber, [0.8, 0.02, 1.1], [cx, 0.68, 0.18]);
  }

  /** 판금 이음선 · 경첩 · 손잡이 · 볼트 · 걸이 고리 · 경고 스티커 */
  private buildDetails() {
    const t = this.model.turret, b = this.model.boom, m = this.m;
    // 엔진룸 옆문 (오른쪽 면 x = 0.89): 테두리 홈 · 경첩 · 손잡이
    const door = (z0: number, z1: number, y0: number, y1: number) => {
      const x = 0.892, zc = (z0 + z1) / 2, yc = (y0 + y1) / 2;
      for (const y of [y0, y1]) this.box("door-gap", t, m.paintDark, [0.006, 0.008, z1 - z0], [x, y, zc], [0, 0, 0], 0.002);
      for (const z of [z0, z1]) this.box("door-gap", t, m.paintDark, [0.006, y1 - y0, 0.008], [x, yc, z], [0, 0, 0], 0.002);
      for (const y of [y0 + 0.08, y1 - 0.08]) this.cylY("hinge", t, m.paintDark, 0.025, 0.07, [x + 0.012, y, z0 + 0.015], 10);
      this.box("door-handle-r", t, m.paintDark, [0.02, 0.025, 0.1], [x + 0.012, yc, z1 - 0.07], [0, 0, 0], 0.006);
    };
    door(-0.98, -0.47, 0.16, 0.7);
    door(0.04, 0.7, 0.16, 0.6);
    // 뒤 왼쪽 점검문 (x = −0.89)
    for (const y of [0.18, 0.68]) this.box("door-gap", t, m.paintDark, [0.006, 0.008, 0.5], [-0.892, y, -0.72], [0, 0, 0], 0.002);
    // 카운터웨이트: 걸이 고리 · 볼트
    for (const x of [-0.55, 0.55]) {
      const eye = MeshBuilder.CreateTorus("lift-eye", { diameter: 0.12, thickness: 0.03, tessellation: 18 }, this.scene);
      this.put(eye, t, m.paintDark, [x, 0.83, -0.95], [0, Math.PI / 2, Math.PI / 2]);
    }
    for (let i = 0; i < 6; i++) this.cylY("bolt", t, m.steel, 0.035, 0.02, [-0.62 + i * 0.25, 0.81, -0.86], 6);
    for (let i = 0; i < 4; i++) this.cylY("bolt", t, m.steel, 0.03, 0.02, [0.12 + i * 0.2, 0.77, -0.2], 6);
    // 손잡이 (캡 옆 · 엔진룸 위)
    this.tube("grab", t, m.paintDark, [new Vector3(-1.1, 0.9, 0.55), new Vector3(-1.14, 0.95, 0.55), new Vector3(-1.14, 1.45, 0.55), new Vector3(-1.1, 1.5, 0.55)], 0.014);
    // 경고 스티커
    this.decal(t, "warn-hood", [0.895, 0.55, 0.38], [0.2, 0.2], [0, -Math.PI / 2, 0], (c, w, h) => {
      c.fillStyle = "#111"; c.beginPath(); c.moveTo(w / 2, 6); c.lineTo(w - 6, h - 8); c.lineTo(6, h - 8); c.closePath(); c.fill();
      c.fillStyle = "#F4C300"; c.beginPath(); c.moveTo(w / 2, 22); c.lineTo(w - 20, h - 18); c.lineTo(20, h - 18); c.closePath(); c.fill();
      c.fillStyle = "#111"; c.font = `bold ${h * 0.42}px Arial`; c.textAlign = "center"; c.fillText("!", w / 2, h * 0.78);
    }, 128, 128);
    this.decal(t, "warn-text", [0.895, 0.4, 0.38], [0.24, 0.07], [0, -Math.PI / 2, 0], (c, w, h) => {
      c.fillStyle = "#F4C300"; c.fillRect(0, 0, w, h); c.fillStyle = "#111"; c.fillRect(3, 3, w - 6, h - 6); c.fillStyle = "#F4C300";
      c.font = `bold ${h * 0.55}px 'Malgun Gothic', sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("접근 금지", w / 2, h / 2 + 2);
    }, 512, 128);
    for (const s of [-1, 1]) this.decal(b, "boom-mark", [s * 0.215, 0.12, 2.35], [0.62, 0.16], [0.13, s * Math.PI / 2, 0], (c, w, h) => {
      c.fillStyle = "#151515"; c.font = `bold ${h * 0.82}px Arial Black, Arial, sans-serif`; c.textBaseline = "middle"; c.textAlign = "center"; c.fillText("EW85", w / 2, h / 2 + 4);
    }, 512, 128);
    this.decal(t, "cw-mark", [0, 0.5, -1.285], [0.5, 0.12], [0, Math.PI, 0], (c, w, h) => {
      c.fillStyle = "#151515"; c.font = `bold ${h * 0.8}px Arial Black, Arial, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("EW85", w / 2, h / 2 + 3);
    }, 512, 128);
  }

  /** 흙때: 아래로 갈수록 · 핀 근처일수록 흙빛으로 어둡게 (꼭짓점 색, 얼룩은 노이즈) */
  private grime() {
    const mudTint = [0.56, 0.45, 0.33];
    for (const mesh of this.casters) {
      const pos = mesh.getVerticesData("position");
      if (!pos || mesh.hasThinInstances) continue;
      mesh.computeWorldMatrix(true);
      const wm = mesh.getWorldMatrix(), cols = new Float32Array((pos.length / 3) * 4), v = new Vector3();
      const mat = mesh.material?.name ?? "";
      const strength = mat.startsWith("paint") ? 1 : mat === "caked-mud" || mat === "chrome" || mat === "cab-glass" ? 0 : 0.55;
      const inBucket = mesh.parent === this.model.bucket;
      for (let i = 0, k = 0; i < pos.length; i += 3, k += 4) {
        Vector3.TransformCoordinatesFromFloatsToRef(pos[i], pos[i + 1], pos[i + 2], wm, v);
        const n = fbm(((v.x * 0.37) % 1 + 1) % 1, ((v.z * 0.37 + v.y * 0.21) % 1 + 1) % 1, 4, 3, 1201);
        const low = Math.min(1, Math.max(0, (1.15 - v.y) / 0.8));
        let g = Math.min(0.9, Math.max(0, low * low * 0.75 + (n - 0.5) * 0.45));
        if (inBucket) g = Math.max(g, 0.3 + n * 0.45);
        g *= strength;
        cols[k] = 1 + (mudTint[0] - 1) * g; cols[k + 1] = 1 + (mudTint[1] - 1) * g; cols[k + 2] = 1 + (mudTint[2] - 1) * g; cols[k + 3] = 1;
      }
      mesh.setVerticesData("color", cols);
    }
  }

  /** 글자 · 무늬 스티커 */
  private decal(parent: TransformNode, name: string, pos: number[], size: number[], rot: number[], draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, tw: number, th: number) {
    const tex = new DynamicTexture(name + "-tex", { width: tw, height: th }, this.scene, true);
    const c = tex.getContext() as unknown as CanvasRenderingContext2D;
    c.clearRect(0, 0, tw, th);
    draw(c, tw, th);
    tex.update();
    tex.hasAlpha = true;
    const mat = new PBRMaterial(name + "-mat", this.scene);
    mat.albedoTexture = tex;
    mat.useAlphaFromAlbedoTexture = true;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    mat.alphaCutOff = 0.4;
    mat.metallic = 0;
    mat.roughness = 0.5;
    mat.realTimeFiltering = true;
    const p = MeshBuilder.CreatePlane(name, { width: size[0], height: size[1] }, this.scene);
    p.parent = parent;
    p.position.set(pos[0], pos[1], pos[2]);
    p.rotation.set(rot[0], rot[1], rot[2]);
    p.material = mat;
    return p;
  }

  /* ───────── 붐: 휘어진 상자 단면 ───────── */
  private buildBoom() {
    const b = this.model.boom, m = this.m;
    const path = bezier3(new Vector3(0, 0.02, -0.12), new Vector3(0, 0.3, 1.6), new Vector3(0, 0.0, 3.6), 40);
    const prof = roundedRect(1, 1, 0.08, 4);
    const mesh = sweep("boom-body", this.scene, prof, curveFramesYZ(path), {
      caps: true,
      scale: (i) => { const u = i / 40, bulge = Math.sin(Math.PI * Math.min(1, u * 1.25)); return [0.36 + 0.06 * bulge - 0.04 * u, 0.34 + 0.16 * bulge - 0.04 * u]; },
    });
    this.put(mesh, b, m.paint);
    // 발치 · 끝 보스, 핀
    this.cylX("boom-foot-boss", b, m.paint, 0.36, 0.46, [0, 0, 0], 24);
    this.pin(b, [0, 0, 0], 0.62, 0.13);
    for (const s of [-1, 1]) this.put(plateZY("boom-tip-plate", this.scene, [[3.15, 0.18], [3.75, 0.2], [3.72, -0.2], [3.2, -0.16]], 0.05), b, m.paint, [s * 0.2, 0, 0]);
    this.pin(b, [0, 0, 3.5], 0.56, 0.12);
    // 실린더 귀 (붐 아래 오른쪽 · 위쪽)
    // 붐 실린더 끝 브래킷: 휘어진 붐 아랫면에 용접된 양쪽 귀 판 + 윗판 + 핀 (실린더 고리 (0.3, −0.27, 2.05) 을 붐에 잇는다)
    const P0 = new Vector3(0, 0.02, -0.12), P1 = new Vector3(0, 0.3, 1.6), P2 = new Vector3(0, 0.0, 3.6);
    const bottomAt = (z: number) => {
      let lo = 0, hi = 1;
      for (let i = 0; i < 40; i++) { const t = (lo + hi) / 2, zz = (1 - t) ** 2 * P0.z + 2 * t * (1 - t) * P1.z + t * t * P2.z; if (zz < z) lo = t; else hi = t; }
      const t = lo, yc = (1 - t) ** 2 * P0.y + 2 * t * (1 - t) * P1.y + t * t * P2.y;
      const bulge = Math.sin(Math.PI * Math.min(1, t * 1.25)), h = 0.34 + 0.16 * bulge - 0.04 * t;
      return yc - h / 2;
    };
    const ez = 2.05, ey = -0.27;
    const lug: P2[] = [[ez - 0.3, bottomAt(ez - 0.3) + 0.05], [ez + 0.3, bottomAt(ez + 0.3) + 0.05], [ez + 0.13, ey - 0.02], [ez + 0.07, ey - 0.11], [ez - 0.07, ey - 0.11], [ez - 0.13, ey - 0.02]];
    for (const x of [0.205, 0.395]) this.put(plateZY("boom-cyl-lug", this.scene, lug, 0.03), b, m.paint, [x, 0, 0]);
    this.box("boom-cyl-lug-top", b, m.paint, [0.22, 0.035, 0.6], [0.3, bottomAt(ez) + 0.01, ez], [0, 0, 0], 0.01);
    this.pin(b, [0.3, ey, ez], 0.24, 0.07);
    this.box("boom-lug-top", b, m.paint, [0.2, 0.18, 0.3], [0, 0.32, 1.6], [0, 0, 0], 0.03);
    // 유압 호스 (붐 위를 따라)
    for (const s of [-1, 1]) {
      const hp = bezier3(new Vector3(s * 0.06, 0.22, 0.1), new Vector3(s * 0.06, 0.52, 1.6), new Vector3(s * 0.06, 0.2, 3.3), 24);
      this.tube("boom-hose", b, m.rubber, hp, 0.018);
    }
    this.box("boom-light", b, m.paintDark, [0.1, 0.08, 0.07], [0.12, 0.3, 0.9], [0, 0, 0], 0.012);
  }

  /* ───────── 암(스틱) ───────── */
  private buildStick() {
    const s = this.model.stick, m = this.m;
    const mesh = sweep("stick-body", this.scene, roundedRect(1, 1, 0.07, 4), lineFrames(new Vector3(0, 0, -0.32), new Vector3(0, 0, 2.6), new Vector3(1, 0, 0), new Vector3(0, 1, 0), 10), {
      caps: true,
      scale: (i) => { const u = i / 10; return [0.3 - 0.05 * u, 0.4 - 0.1 * u]; },
    });
    this.put(mesh, s, m.paint);
    this.cylX("stick-boss", s, m.paint, 0.3, 0.36, [0, 0, 0], 24);
    this.box("stick-lug-cyl", s, m.paint, [0.16, 0.16, 0.24], [0, 0.24, 0.62], [0, 0, 0], 0.03);
    this.box("stick-lug-bucket", s, m.paint, [0.16, 0.14, 0.26], [0, 0.22, 1.05], [0, 0, 0], 0.03);
    this.cylX("stick-tip-boss", s, m.paint, 0.26, 0.42, [0, 0, 2.5], 24);
    this.pin(s, [0, 0, 2.5], 0.5, 0.11);
    this.tube("stick-hose", s, m.rubber, [new Vector3(0.1, 0.2, -0.2), new Vector3(0.1, 0.22, 1.0), new Vector3(0.1, 0.2, 1.1)], 0.016);
  }

  /* ───────── 버킷: 곡면 몸통 · 옆판 · 이빨 ───────── */
  private buildBucket() {
    const k = this.model.bucket, m = this.m;
    // 바깥 곡선 (z, y): 위 뒤 → 뒤 → 둥근 바닥 → 앞 날
    const outer: P2[] = [];
    outer.push([0.26, 0.17], [0.26, -0.2]);
    for (let i = 1; i <= 10; i++) { const a = (i / 10) * (Math.PI / 2); outer.push([0.26 - 0.42 * (1 - Math.cos(a)) , -0.2 - 0.45 * Math.sin(a)]); }
    outer.push([-0.6, -0.655], [-0.98, -0.655]);
    const inner = offsetPolyline(outer, -0.035).reverse();
    const shellProf: P2[] = [...outer, [-1.0, -0.61], ...inner];
    const shell = sweep("bucket-shell", this.scene, shellProf, lineFrames(new Vector3(-0.565, 0, 0), new Vector3(0.565, 0, 0), new Vector3(0, 0, 1), new Vector3(0, 1, 0)), { closed: true });
    this.put(shell, k, m.paint);
    // 안쪽 라이너: 흙에 쓸려 칠이 벗겨진 맨 강철
    const liner = sweep("bucket-liner", this.scene, offsetPolyline(outer, -0.04).slice(1, 14), lineFrames(new Vector3(-0.545, 0, 0), new Vector3(0.545, 0, 0), new Vector3(0, 0, 1), new Vector3(0, 1, 0)), { closed: false });
    const lm = m.wornSteel.clone("worn-steel-2side") as PBRMaterial;
    lm.backFaceCulling = false;
    lm.twoSidedLighting = true;
    this.put(liner, k, lm);
    // 옆판: 볼록 다각형 (z, y) — 앞 날 → 바닥 → 둥근 뒤 → 위 → 비스듬한 윗변
    const side: P2[] = [[-1.0, -0.665], [-0.15, -0.665], [0.1, -0.58], [0.22, -0.42], [0.27, -0.2], [0.27, 0.18], [0.05, 0.22], [-1.0, -0.42]];
    for (const s of [-1, 1]) this.put(plateZY("bucket-side", this.scene, side, 0.04), k, m.paint, [s * 0.585, 0, 0]);
    // 날 · 마모판 · 이빨
    this.box("cutting-edge", k, m.castSteel, [1.2, 0.05, 0.16], [0, -0.635, -0.95], [0, 0, 0], 0.01);
    for (const x of [-0.35, 0, 0.35]) this.box("wear-strip", k, m.castSteel, [0.06, 0.02, 0.7], [x, -0.672, -0.35], [0, 0, 0], 0.008);
    for (let i = 0; i < 5; i++) {
      const x = -0.48 + i * 0.24;
      this.box("tooth-adapter", k, m.castSteel, [0.1, 0.09, 0.2], [x, -0.63, -1.02], [0, 0, 0], 0.02);
      const tooth = MeshBuilder.CreateCylinder("tooth", { diameterTop: 0.025, diameterBottom: 0.11, height: 0.2, tessellation: 4 }, this.scene);
      tooth.scaling.set(1, 1, 0.55);
      this.put(tooth, k, m.castSteel, [x, -0.63, -1.2], [-Math.PI / 2, Math.PI / 4, 0]);
    }
    // 귀 (걸이) · 핀 보스
    for (const s of [-1, 1]) this.put(plateZY("bucket-ear", this.scene, [[-0.12, 0.1], [0.12, 0.12], [0.3, 0.2], [0.3, 0.0], [-0.05, -0.05]], 0.04), k, m.steel, [s * 0.2, 0.0, 0]);
    this.cylX("bucket-pivot-boss", k, m.steel, 0.2, 0.46, [0, 0, 0], 20);
    this.cylX("bucket-link-boss", k, m.steel, 0.16, 0.4, [0, 0.18, 0.19], 20);
  }

  /* ───────── 유압 실린더 (크롬 로드, 끝 고리) ───────── */
  private buildCylinders() {
    const m = this.m;
    const cyls = (this.model as unknown as { cylinders: { a: TransformNode; b: TransformNode; barrel: Mesh; barrelLength: number }[] }).cylinders;
    for (const c of cyls) {
      const d = c.barrel.name.startsWith("bucket") ? 0.15 : 0.18;
      const mk = (name: string, mat: PBRMaterial, dia: number, h = 1, tess = 28) => {
        const mesh = MeshBuilder.CreateCylinder(name, { diameter: dia, height: h, tessellation: tess }, this.scene);
        mesh.material = mat;
        mesh.rotationQuaternion = new Quaternion();
        this.casters.push(mesh);
        return mesh;
      };
      this.cyl.push({
        a: c.a, b: c.b, len: c.barrelLength,
        barrel: mk("cyl-barrel", m.paint, d),
        rod: mk("cyl-rod", m.chrome, d * 0.52),
        gland: mk("cyl-gland", m.paint, d * 1.18, 0.07),
        cap: mk("cyl-cap", m.paint, d * 1.12, 0.05),
        eyeA: mk("cyl-eye", m.steel, d * 0.9, 0.16, 18),
        eyeB: mk("cyl-eye", m.steel, d * 0.75, 0.14, 18),
      });
    }
  }
  private updateCylinders() {
    const up = Vector3.Up(), side = Vector3.TransformNormal(Vector3.Right(), this.model.turret.getWorldMatrix()).normalize();
    const sideQ = Quaternion.FromUnitVectorsToRef(up, side, new Quaternion());
    for (const c of this.cyl) {
      const s = c.a.getAbsolutePosition(), e = c.b.getAbsolutePosition(), d = e.subtract(s), L = d.length();
      if (L < 1e-3) continue;
      const dir = d.scale(1 / L), q = Quaternion.FromUnitVectorsToRef(up, dir, new Quaternion());
      const rodL = Math.max(0.08, L - c.len + 0.1);
      c.barrel.position.copyFrom(s.add(dir.scale(c.len / 2 + 0.04)));
      c.barrel.scaling.y = c.len - 0.08;
      c.rod.position.copyFrom(e.subtract(dir.scale(rodL / 2)));
      c.rod.scaling.y = rodL;
      c.gland.position.copyFrom(s.add(dir.scale(c.len)));
      c.cap.position.copyFrom(s.add(dir.scale(0.05)));
      for (const x of [c.barrel, c.rod, c.gland, c.cap]) x.rotationQuaternion!.copyFrom(q);
      c.eyeA.position.copyFrom(s);
      c.eyeB.position.copyFrom(e);
      c.eyeA.rotationQuaternion!.copyFrom(sideQ);
      c.eyeB.rotationQuaternion!.copyFrom(sideQ);
    }
  }

  /** 매 프레임: 궤도 이동량, 바퀴 회전, 실린더 */
  update(): void {
    const ch = this.model.chassis;
    ch.computeWorldMatrix(true);
    const pos = ch.getAbsolutePosition().clone(), fwd = Vector3.TransformNormal(Vector3.Forward(), ch.getWorldMatrix()).normalize();
    if (this.prevPos && this.prevFwd) {
      const dp = pos.subtract(this.prevPos), dist = Vector3.Dot(dp, fwd);
      const dpsi = Math.atan2(Vector3.Cross(this.prevFwd, fwd).y, Vector3.Dot(this.prevFwd, fwd));
      this.travel[0] += dist - dpsi * -TRACK_X;
      this.travel[1] += dist - dpsi * TRACK_X;
      if (Math.abs(dist) + Math.abs(dpsi) > 1e-6) this.updateTracks(0);
    }
    this.prevPos = pos;
    this.prevFwd = fwd;
    this.updateCylinders();
  }

  /** 같은 부모 · 같은 재질의 고정 부품을 합쳐 그리기 호출을 줄인다 */
  private mergeStatic() {
    const groups = new Map<string, Mesh[]>();
    for (const mesh of this.casters) {
      if (!mesh.parent || mesh.hasThinInstances || mesh.name.startsWith("cyl-") || !mesh.material) continue;
      const key = mesh.parent.uniqueId + ":" + mesh.material.uniqueId;
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(mesh);
    }
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const parent = g[0].parent as TransformNode;
      parent.computeWorldMatrix(true);
      const inv = Matrix.Invert(parent.getWorldMatrix());
      const merged = Mesh.MergeMeshes(g, true, true);
      if (!merged) continue;
      merged.bakeTransformIntoVertices(inv);
      merged.parent = parent;
      merged.name = parent.name + "-detail-" + merged.material?.name;
      this.casters.splice(0, this.casters.length, ...this.casters.filter((c) => !g.includes(c)), merged);
    }
  }
}

export function setTextureWrap(t: Texture) { t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE; }
export const LINEAR_BLACK = new Color3(0, 0, 0);
