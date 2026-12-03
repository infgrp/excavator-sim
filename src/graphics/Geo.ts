/* 형상 도우미: 단면을 경로를 따라 쓸어 만드는 메시(붐 · 암 · 카운터웨이트 · 버킷),
 * 둥근 모서리 상자, 볼록 다각형 판. UV 는 미터 단위(× uvScale)라 질감 밀도가 어디서나 같다. */
import { Mesh, Scene, Vector3, VertexData } from "@babylonjs/core";

export type P2 = [number, number];

/** 둥근 모서리 직사각형 단면 (반시계, 닫힘 점 중복 없음) */
export function roundedRect(w: number, h: number, r: number, seg = 4): P2[] {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4);
  const pts: P2[] = [];
  const corners: [number, number, number][] = [
    [w / 2 - r, h / 2 - r, 0],
    [-w / 2 + r, h / 2 - r, Math.PI / 2],
    [-w / 2 + r, -h / 2 + r, Math.PI],
    [w / 2 - r, -h / 2 + r, (3 * Math.PI) / 2],
  ];
  for (const [cx, cy, a0] of corners)
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  return pts;
}

export interface Frame { p: Vector3; b: Vector3; n: Vector3 }

/** 직선 경로 프레임 (축 방향 a 에서 b 까지, 단면 x → bx, y → ny) */
export function lineFrames(a: Vector3, b: Vector3, bx: Vector3, ny: Vector3, steps = 1): Frame[] {
  const out: Frame[] = [];
  for (let i = 0; i <= steps; i++) out.push({ p: Vector3.Lerp(a, b, i / steps), b: bx, n: ny });
  return out;
}

/** y-z 평면 안의 곡선 경로 프레임 (단면 x → 로컬 x, y → 경로에 수직인 위쪽) */
export function curveFramesYZ(pts: Vector3[]): Frame[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)],
      c = pts[Math.min(pts.length - 1, i + 1)];
    const t = c.subtract(a).normalize();
    return { p, b: new Vector3(1, 0, 0), n: new Vector3(0, t.z, -t.y) };
  });
}

/**
 * 단면(profile)을 프레임을 따라 쓸기. scale(i) → [sx, sy] 로 단면 크기를 바꿀 수 있다.
 * caps: 양 끝을 부채꼴로 막는다 (볼록 단면일 때만 올바름).
 */
export function sweep(
  name: string,
  scene: Scene,
  profile: P2[],
  frames: Frame[],
  o: { caps?: boolean; closed?: boolean; scale?: (i: number) => [number, number]; uv?: number } = {},
): Mesh {
  const closed = o.closed ?? true,
    uvs = o.uv ?? 0.5,
    pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const np = profile.length + (closed ? 1 : 0);
  // 단면 둘레 길이 (u 좌표)
  const perim: number[] = [0];
  for (let j = 1; j < np; j++) {
    const a = profile[(j - 1) % profile.length],
      b = profile[j % profile.length];
    perim.push(perim[j - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  let along = 0;
  const rings: Vector3[][] = [];
  frames.forEach((f, i) => {
    if (i > 0) along += Vector3.Distance(f.p, frames[i - 1].p);
    const [sx, sy] = o.scale ? o.scale(i) : [1, 1];
    const ring: Vector3[] = [];
    for (let j = 0; j < np; j++) {
      const q = profile[j % profile.length];
      const v = f.p.add(f.b.scale(q[0] * sx)).add(f.n.scale(q[1] * sy));
      ring.push(v);
      pos.push(v.x, v.y, v.z);
      uv.push(perim[j] * uvs, along * uvs);
    }
    rings.push(ring);
  });
  for (let i = 0; i < frames.length - 1; i++)
    for (let j = 0; j < np - 1; j++) {
      const a = i * np + j,
        b = a + 1,
        c = a + np,
        d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  const sideCount = idx.length;
  if (o.caps) {
    for (const [ri, flip] of [[0, true], [rings.length - 1, false]] as [number, boolean][]) {
      const ring = rings[ri].slice(0, profile.length);
      const c = ring.reduce((s, v) => s.addInPlace(v), Vector3.Zero()).scale(1 / ring.length);
      const base = pos.length / 3;
      pos.push(c.x, c.y, c.z);
      uv.push(0.5, 0.5);
      ring.forEach((v, j) => {
        pos.push(v.x, v.y, v.z);
        uv.push(0.5 + profile[j][0] * uvs, 0.5 + profile[j][1] * uvs);
      });
      for (let j = 0; j < ring.length; j++) {
        const a = base + 1 + j,
          b = base + 1 + ((j + 1) % ring.length);
        if (flip) idx.push(base, a, b);
        else idx.push(base, b, a);
      }
    }
  }
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = idx;
  vd.uvs = uv;
  const normals: number[] = [];
  VertexData.ComputeNormals(pos, idx, normals);
  // 모서리 (옆면과 뚜껑) 법선은 따로 계산했으므로 섞이지 않는다
  void sideCount;
  vd.normals = normals;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

/** 둥근 모서리 상자: 크기 w(x) · h(y) · d(z), 중심 원점, z 방향 모서리가 둥글다 */
export function rbox(name: string, scene: Scene, w: number, h: number, d: number, r = 0.03, uv = 0.5): Mesh {
  return sweep(name, scene, roundedRect(w, h, r), lineFrames(new Vector3(0, 0, -d / 2), new Vector3(0, 0, d / 2), new Vector3(1, 0, 0), new Vector3(0, 1, 0)), { caps: true, uv });
}

/** 두께 있는 볼록 다각형 판: 다각형은 (z, y) 평면, 두께는 x 방향 */
export function plateZY(name: string, scene: Scene, poly: P2[], thick: number, uv = 0.5): Mesh {
  // 단면을 x 축 따라 쓸기: 단면 좌표 (z, y) → b = z 축, n = y 축
  return sweep(name, scene, poly, lineFrames(new Vector3(-thick / 2, 0, 0), new Vector3(thick / 2, 0, 0), new Vector3(0, 0, 1), new Vector3(0, 1, 0)), { caps: true, uv });
}

/** 두께 있는 볼록 다각형 판: 다각형은 (x, z) 평면, 두께는 y 방향 */
export function plateXZ(name: string, scene: Scene, poly: P2[], thick: number, uv = 0.5): Mesh {
  return sweep(name, scene, poly, lineFrames(new Vector3(0, -thick / 2, 0), new Vector3(0, thick / 2, 0), new Vector3(1, 0, 0), new Vector3(0, 0, 1)), { caps: true, uv });
}

/** 2차 베지에 곡선 위 점들 */
export function bezier3(a: Vector3, c: Vector3, b: Vector3, n: number): Vector3[] {
  const out: Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      u = 1 - t;
    out.push(a.scale(u * u).add(c.scale(2 * u * t)).add(b.scale(t * t)));
  }
  return out;
}

/** 다각선을 안쪽으로 d 만큼 평행 이동 (열린 곡선, 법선은 진행 방향의 왼쪽) */
export function offsetPolyline(pts: P2[], d: number): P2[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)],
      b = pts[Math.min(pts.length - 1, i + 1)];
    const tx = b[0] - a[0],
      ty = b[1] - a[1],
      L = Math.hypot(tx, ty) || 1;
    return [p[0] - (ty / L) * d, p[1] + (tx / L) * d];
  });
}
