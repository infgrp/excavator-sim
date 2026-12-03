/* 흙을 실제처럼 그리기.
 * 물리 입자(지름 22 cm 공 200개)는 그대로 두고 겉모양만 만든다.
 *  - 땅 위 · 적재함 안에 쉬고 있는 입자: 입자 높이로 매 프레임 높이 지도를 만들어 하나로 이어진 흙더미 면으로 그린다
 *    (입자마다 안식각 비슷한 포물면을 찍고 최댓값 → 두 번 부드럽게). 퍼내면 그 자리가 꺼진다.
 *  - 버킷 안 입자: 버킷 좌표계의 작은 높이 지도로 버킷 바닥 위에 봉긋 쌓인 흙을 그린다 (버킷과 함께 움직인다).
 *  - 날아가거나 떨어지는 입자: 모양이 제각각인 흙덩이로 그린다. 멈추면 다시 흙더미 면에 합쳐진다. */
import { Matrix, Mesh, MeshBuilder, PBRMaterial, Quaternion, Scene, TransformNode, Vector3, VertexData } from "@babylonjs/core";
import type { SoilManager } from "../physics/SoilManager";
import { BIN, SOIL_RADIUS } from "../config/constants";
import { fbm } from "./Procedural";

interface Field {
  mesh: Mesh; nx: number; nz: number; x0: number; z0: number; cell: number; base: number;
  h: Float32Array; tmp: Float32Array; pos: Float32Array; nrm: Float32Array;
}

/** 입자 중심 높이 py, 수평 거리 d² 일 때 흙더미 표면 높이 */
const TOP = SOIL_RADIUS * 0.8, K = 5.2;

export class SoilRender {
  readonly casters: Mesh[] = [];
  private ground: Field;
  private inBucket: Field;
  private clod: Mesh;
  private clodBuf: Float32Array;
  private inv = new Matrix();
  private yaw: Quaternion[];
  private lastSig = -1;

  constructor(private scene: Scene, private soil: SoilManager, private bucket: TransformNode, mat: PBRMaterial) {
    // 땅 높이 지도: 흙더미 자리와 적재함을 모두 덮는 11 m × 11.5 m, 6 cm 칸
    this.ground = this.field("soil-heap", -3.5, -2.5, 0.06, 184, 192, -0.03, mat, null, 1.1);
    // 버킷 안: 버킷 좌표 x ±0.56, z −1.0 … 0.25, 4 cm 칸
    this.inBucket = this.field("soil-in-bucket", -0.56, -1.0, 0.04, 29, 32, -0.64, mat, bucket, 1.1);
    // 흙덩이 (날아가는 입자)
    const c = MeshBuilder.CreateIcoSphere("soil-clod", { radius: 1, subdivisions: 2 }, scene);
    const p = c.getVerticesData("position")!;
    for (let i = 0; i < p.length; i += 3) {
      const k = 0.7 + 0.55 * fbm(p[i] * 0.4 + 0.5, (p[i + 1] + p[i + 2]) * 0.4 + 0.5, 4, 3, 1501);
      p[i] *= k * 1.1; p[i + 1] *= k * 0.85; p[i + 2] *= k;
    }
    c.updateVerticesData("position", p);
    const nr: number[] = []; VertexData.ComputeNormals(p, c.getIndices()!, nr); c.updateVerticesData("normal", nr);
    c.material = mat;
    c.receiveShadows = true;
    c.alwaysSelectAsActiveMesh = true;
    this.clodBuf = new Float32Array(soil.particles.length * 16);
    c.thinInstanceSetBuffer("matrix", this.clodBuf, 16, false);
    c.thinInstanceCount = 0;
    c.isVisible = false;
    this.clod = c;
    this.casters.push(c);
    this.yaw = soil.particles.map((_, i) => Quaternion.RotationYawPitchRoll(i * 2.39996, i * 0.7, i * 1.3));
  }

  private field(name: string, x0: number, z0: number, cell: number, nx: number, nz: number, base: number, mat: PBRMaterial, parent: TransformNode | null, uvm: number): Field {
    const pos = new Float32Array(nx * nz * 3), nrm = new Float32Array(nx * nz * 3), uv: number[] = [], idx: number[] = [];
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const k = (j * nx + i) * 3, x = x0 + i * cell, z = z0 + j * cell;
        pos[k] = x; pos[k + 1] = base; pos[k + 2] = z;
        nrm[k + 1] = 1;
        uv.push(x / uvm, z / uvm);
      }
    for (let j = 0; j < nz - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    const mesh = new Mesh(name, this.scene);
    const vd = new VertexData();
    vd.positions = pos; vd.normals = nrm; vd.uvs = uv; vd.indices = idx;
    vd.applyToMesh(mesh, true);
    mesh.material = mat;
    mesh.parent = parent;
    mesh.receiveShadows = true;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.isPickable = false;
    this.casters.push(mesh);
    return { mesh, nx, nz, x0, z0, cell, base, h: new Float32Array(nx * nz), tmp: new Float32Array(nx * nz), pos, nrm };
  }

  private stamp(f: Field, x: number, y: number, z: number, keep?: (x: number, z: number) => boolean) {
    const top = y + TOP, R = Math.sqrt(Math.max(0, (top - f.base) / K));
    const i0 = Math.max(0, Math.floor((x - R - f.x0) / f.cell)), i1 = Math.min(f.nx - 1, Math.ceil((x + R - f.x0) / f.cell));
    const j0 = Math.max(0, Math.floor((z - R - f.z0) / f.cell)), j1 = Math.min(f.nz - 1, Math.ceil((z + R - f.z0) / f.cell));
    for (let j = j0; j <= j1; j++) {
      const dz = f.z0 + j * f.cell - z;
      for (let i = i0; i <= i1; i++) {
        const dx = f.x0 + i * f.cell - x, hh = top - K * (dx * dx + dz * dz), k = j * f.nx + i;
        if (hh > f.h[k] && (!keep || keep(x + dx, z + dz))) f.h[k] = hh;
      }
    }
  }

  private finish(f: Field, clamp?: (i: number, j: number) => boolean) {
    const { nx, nz, h, tmp } = f;
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < nz; j++)
        for (let i = 0; i < nx; i++) {
          let s = 0, w = 0;
          for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
            const ii = i + a, jj = j + b;
            if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
            const ww = a === 0 && b === 0 ? 4 : a === 0 || b === 0 ? 2 : 1;
            s += h[jj * nx + ii] * ww; w += ww;
          }
          tmp[j * nx + i] = s / w;
        }
      h.set(tmp);
    }
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        let y = h[k];
        if (y < f.base + 0.012 || (clamp && !clamp(i, j))) y = f.base;
        // 가장자리 칸은 바닥으로 (지도 밖으로 흙이 이어져 보이지 않게)
        if (i === 0 || j === 0 || i === nx - 1 || j === nz - 1) y = f.base;
        f.pos[k * 3 + 1] = y;
      }
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i, l = f.pos[(j * nx + Math.max(0, i - 1)) * 3 + 1], r = f.pos[(j * nx + Math.min(nx - 1, i + 1)) * 3 + 1];
        const d = f.pos[(Math.max(0, j - 1) * nx + i) * 3 + 1], u = f.pos[(Math.min(nz - 1, j + 1) * nx + i) * 3 + 1];
        let a = l - r, b = 2 * f.cell, c = d - u;
        const L = Math.hypot(a, b, c);
        a /= L; b /= L; c /= L;
        f.nrm[k * 3] = a; f.nrm[k * 3 + 1] = b; f.nrm[k * 3 + 2] = c;
      }
    f.mesh.updateVerticesData("position", f.pos);
    f.mesh.updateVerticesData("normal", f.nrm);
    f.mesh.refreshBoundingInfo();
  }

  update(): void {
    const binIn = (x: number, z: number, pad: number) => Math.abs(x - BIN.x) < BIN.width / 2 - BIN.wall / 2 + pad && Math.abs(z - BIN.z) < BIN.depth / 2 - BIN.wall / 2 + pad;
    const ps = this.soil.particles, G = this.ground, B = this.inBucket;
    // 바뀐 게 없으면 다시 계산하지 않는다
    let sig = 0;
    for (const p of ps) sig += p.mesh.position.x * 3.1 + p.mesh.position.y * 7.7 + p.mesh.position.z * 1.3;
    this.bucket.computeWorldMatrix(true);
    const bw = this.bucket.getWorldMatrix();
    sig += bw.m[12] + bw.m[13] * 3 + bw.m[14] * 5 + bw.m[5];
    if (Math.abs(sig - this.lastSig) < 1e-5) return;
    this.lastSig = sig;
    bw.invertToRef(this.inv);
    G.h.fill(G.base);
    B.h.fill(B.base);
    let nClod = 0;
    const local = new Vector3(), s = new Vector3(), m4 = new Matrix();
    ps.forEach((p, i) => {
      const w = p.mesh.position;
      Vector3.TransformCoordinatesToRef(w, this.inv, local);
      const inB = Math.abs(local.x) < 0.56 && local.z > -1.0 && local.z < 0.26 && local.y > -0.66 && local.y < 0.4;
      const v = p.aggregate.body.getLinearVelocity().length();
      if (inB && v < 2.5) { this.stamp(B, local.x, local.y, local.z); return; }
      const inG = w.x > G.x0 + 0.3 && w.x < G.x0 + G.cell * (G.nx - 1) - 0.3 && w.z > G.z0 + 0.3 && w.z < G.z0 + G.cell * (G.nz - 1) - 0.3;
      if (inG && v < 0.7 && w.y < 1.3) { const inBin = binIn(w.x, w.z, 0); this.stamp(G, w.x, w.y, w.z, inBin ? (x, z) => binIn(x, z, 0) : (x, z) => !binIn(x, z, -0.05)); return; }
      // 날아가는 흙덩이
      const k = SOIL_RADIUS * 1.05 * (0.9 + 0.25 * Math.sin(i * 12.9898) ** 2);
      s.set(k, k, k);
      Matrix.ComposeToRef(s, p.mesh.rotationQuaternion ? p.mesh.rotationQuaternion.multiply(this.yaw[i]) : this.yaw[i], w, m4);
      m4.copyToArray(this.clodBuf, nClod++ * 16);
    });
    this.finish(G);
    this.finish(B, (i, j) => {
      // 버킷 안쪽 빈 곳만 (옆판 · 뒤판 밖으로 삐져나오지 않게)
      const x = B.x0 + i * B.cell, z = B.z0 + j * B.cell;
      return Math.abs(x) < 0.53 && z < 0.12 && z > -0.97;
    });
    // 인스턴스가 0개이면 원본 메시(지름 2 m)가 원점에 그대로 그려지므로 숨긴다
    this.clod.isVisible = nClod > 0;
    this.clod.thinInstanceCount = nClod;
    this.clod.thinInstanceBufferUpdated("matrix");
  }
}
