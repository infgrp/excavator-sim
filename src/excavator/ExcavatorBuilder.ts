import {
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import {
  BUCKET_MOUNT_PITCH,
  BUCKET_PANELS,
  INITIAL,
} from "../config/constants";

export class ExcavatorBuilder {
  readonly chassis: TransformNode;
  readonly turret: TransformNode;
  readonly boom: TransformNode;
  readonly stick: TransformNode;
  readonly bucket: TransformNode;
  readonly fpvCameraMount: TransformNode;
  readonly bucketPanels: Mesh[] = [];
  readonly meshes: Mesh[] = [];
  private cylinders: {
    a: TransformNode;
    b: TransformNode;
    barrel: Mesh;
    rod: Mesh;
    barrelLength: number;
  }[] = [];
  constructor(
    readonly scene: Scene,
    shadows: ShadowGenerator,
  ) {
    const material = (name: string, hex: string, alpha = 1) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.specularColor.set(0.2, 0.2, 0.2);
      m.alpha = alpha;
      return m;
    };
    const yellow = material("construction-yellow", "#F2A900"),
      dark = material("rubber-charcoal", "#2B2B2B"),
      metal = material("hydraulic-steel", "#C0C0C0"),
      glass = material("cab-glass", "#88CCFF", 0.23);
    const node = (
      name: string,
      parent?: TransformNode,
      pos = Vector3.Zero(),
    ) => {
      const n = new TransformNode(name, scene);
      n.parent = parent ?? null;
      n.position.copyFrom(pos);
      return n;
    };
    this.chassis = node("chassisNode");
    this.turret = node("turretNode", this.chassis, new Vector3(0, 0.8, 0));
    this.boom = node("boomPivot", this.turret, new Vector3(0, 0.5, 0.65));
    this.stick = node("stickPivot", this.boom, new Vector3(0, 0, 3.5));
    const bucketMount = node("bucketMount", this.stick, new Vector3(0, 0, 2.5));
    bucketMount.rotation.x = BUCKET_MOUNT_PITCH;
    this.bucket = node("bucketPivot", bucketMount);
    this.fpvCameraMount = node(
      "fpvCameraMount",
      this.turret,
      new Vector3(-0.68, 1.2, 0.37),
    );
    const box = (
      name: string,
      size: readonly number[],
      pos: readonly number[],
      parent: TransformNode,
      mat = yellow,
    ) => {
      const mesh = MeshBuilder.CreateBox(
        name,
        { width: size[0], height: size[1], depth: size[2] },
        scene,
      );
      mesh.parent = parent;
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.material = mat;
      this.meshes.push(mesh);
      shadows.addShadowCaster(mesh);
      return mesh;
    };
    for (const x of [-0.98, 0.98]) {
      box(
        x < 0 ? "leftTrackMesh" : "rightTrackMesh",
        [0.52, 0.58, 2.65],
        [x, 0.36, 0],
        this.chassis,
        dark,
      );
      for (let z = -1.18; z < 1.25; z += 0.19) {
        box("track-tread", [0.57, 0.1, 0.1], [x, 0.67, z], this.chassis, dark);
        box("track-tread", [0.57, 0.09, 0.1], [x, 0.06, z], this.chassis, dark);
      }
      for (let z = -0.97; z <= 1; z += 0.49) {
        const wheel = MeshBuilder.CreateCylinder(
          "track-wheel",
          { diameter: 0.41, height: 0.56, tessellation: 14 },
          scene,
        );
        wheel.parent = this.chassis;
        wheel.position.set(x, 0.36, z);
        wheel.rotation.z = Math.PI / 2;
        wheel.material = metal;
        this.meshes.push(wheel);
      }
    }
    box("undercarriage", [1.7, 0.4, 1.9], [0, 0.57, 0], this.chassis, dark);
    box("bodyMesh", [1.75, 0.63, 1.65], [0, 0.31, -0.35], this.turret);
    box("counterweight", [1.9, 0.68, 0.52], [0, 0.35, -1.05], this.turret);
    box(
      "cab-floor",
      [0.88, 0.14, 1.25],
      [-0.65, 0.61, 0.18],
      this.turret,
      dark,
    );
    box(
      "cabinMesh",
      [0.86, 1.12, 1.19],
      [-0.65, 1.22, 0.18],
      this.turret,
      glass,
    );
    box("cab-roof", [1, 0.11, 1.35], [-0.65, 1.82, 0.18], this.turret);
    for (const x of [-1.08, -0.22])
      for (const z of [-0.41, 0.77])
        box("cab-pillar", [0.06, 1.23, 0.06], [x, 1.23, z], this.turret, dark);
    box("seat", [0.4, 0.38, 0.38], [-0.65, 0.88, -0.12], this.turret, dark);
    for (let i = 0; i < 6; i++)
      box(
        "engine-vent",
        [0.56, 0.025, 0.045],
        [0.48, 0.64, -0.65 + i * 0.12],
        this.turret,
        dark,
      );
    box("boomMesh", [0.4, 0.48, 3.5], [0, 0, 1.75], this.boom);
    box("stickMesh", [0.32, 0.36, 2.5], [0, 0, 1.25], this.stick);
    for (const pivot of [this.boom, this.stick, this.bucket]) {
      const pin = MeshBuilder.CreateCylinder(
        "joint-pin",
        { diameter: 0.27, height: 0.62, tessellation: 16 },
        scene,
      );
      pin.parent = pivot;
      pin.rotation.z = Math.PI / 2;
      pin.material = metal;
      this.meshes.push(pin);
    }
    for (const p of BUCKET_PANELS)
      this.bucketPanels.push(
        box("bucket-" + p.name, p.size, p.pos, this.bucket, dark),
      );
    for (let i = 0; i < 4; i++)
      box(
        "bucket-tooth",
        [0.16, 0.07, 0.28],
        [-0.45 + i * 0.3, -0.61, -1],
        this.bucket,
        metal,
      );
    const hydraulic = (
      name: string,
      parent: TransformNode,
      ap: Vector3,
      child: TransformNode,
      bp: Vector3,
    ) => {
      const a = node(name + "-base", parent, ap),
        b = node(name + "-tip", child, bp);
      const barrel = MeshBuilder.CreateCylinder(
        name + "-barrel",
        { diameter: 0.16, height: 1, tessellation: 12 },
        scene,
      );
      barrel.material = yellow;
      const rod = MeshBuilder.CreateCylinder(
        name + "-rod",
        { diameter: 0.085, height: 1, tessellation: 12 },
        scene,
      );
      rod.material = metal;
      const barrelLength =
        name === "boom-hydraulic"
          ? 1.55
          : name === "stick-hydraulic"
            ? 1.4
            : 0.8;
      this.cylinders.push({ a, b, barrel, rod, barrelLength });
      this.meshes.push(barrel, rod);
      shadows.addShadowCaster(barrel);
      shadows.addShadowCaster(rod);
    };
    hydraulic(
      "boom-hydraulic",
      this.turret,
      new Vector3(0.3, 0.25, 0.15),
      this.boom,
      new Vector3(0.3, -0.27, 2.05),
    );
    hydraulic(
      "stick-hydraulic",
      this.boom,
      new Vector3(0, 0.36, 1.6),
      this.stick,
      new Vector3(0, 0.3, 0.62),
    );
    hydraulic(
      "bucket-hydraulic",
      this.stick,
      new Vector3(0, 0.3, 1.05),
      this.bucket,
      new Vector3(0, 0.18, 0.19),
    );
    this.mergeRigidVisuals(shadows);
    this.boom.rotation.x = INITIAL.boom;
    this.stick.rotation.x = INITIAL.stick;
    this.bucket.rotation.x = INITIAL.bucket;
    this.updateHydraulics();
  }

  /** Merge rigid decorations without changing the joint hierarchy or colliders. */
  private mergeRigidVisuals(shadows: ShadowGenerator): void {
    const groups = new Map<string, Mesh[]>();
    for (const mesh of this.meshes) {
      // Hydraulic meshes move independently. Bucket panels must stay separate
      // because ExcavatorPhysics uses their local transforms for the four shapes.
      if (
        !(mesh.parent instanceof TransformNode) ||
        this.bucketPanels.includes(mesh) ||
        !mesh.material ||
        mesh.material.alpha < 1
      ) {
        continue;
      }
      const key = `${mesh.parent.uniqueId}:${mesh.material.uniqueId}`;
      const group = groups.get(key) ?? [];
      group.push(mesh);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const parent = group[0].parent as TransformNode;
      parent.computeWorldMatrix(true);
      const parentInverse = Matrix.Invert(parent.getWorldMatrix());
      const casters = shadows.getShadowMap()?.renderList;
      const castsShadow = group.some((mesh) => casters?.includes(mesh));
      for (const mesh of group) shadows.removeShadowCaster(mesh);

      // Babylon merges world-space vertices. Bake back into the shared parent's
      // local coordinates before attaching, so articulation stays unchanged.
      const merged = Mesh.MergeMeshes(group, true, true);
      if (!merged) {
        if (castsShadow) for (const mesh of group) shadows.addShadowCaster(mesh);
        continue;
      }
      merged.name = `${parent.name}-${merged.material?.name ?? "parts"}`;
      merged.bakeTransformIntoVertices(parentInverse);
      merged.parent = parent;
      if (castsShadow) shadows.addShadowCaster(merged);
      for (const mesh of group) {
        const index = this.meshes.indexOf(mesh);
        if (index >= 0) this.meshes.splice(index, 1);
      }
      this.meshes.push(merged);
    }
  }

  updateHydraulics(): void {
    for (const { a, b, barrel, rod, barrelLength } of this.cylinders) {
      a.computeWorldMatrix(true);
      b.computeWorldMatrix(true);
      const start = a.getAbsolutePosition(),
        end = b.getAbsolutePosition(),
        delta = end.subtract(start),
        length = delta.length();
      if (length < 0.001) continue;
      const dir = delta.scale(1 / length),
        rotation = Quaternion.FromUnitVectorsToRef(
          Vector3.Up(),
          dir,
          new Quaternion(),
        );
      const rodLength = Math.max(0.08, length - barrelLength + 0.08);
      barrel.position.copyFrom(start.add(dir.scale(barrelLength / 2)));
      rod.position.copyFrom(end.subtract(dir.scale(rodLength / 2)));
      barrel.scaling.y = barrelLength;
      rod.scaling.y = rodLength;
      barrel.rotationQuaternion = rotation;
      rod.rotationQuaternion = rotation.clone();
    }
  }
  bucketLowestY(): number {
    this.bucket.computeWorldMatrix(true);
    const m = this.bucket.getWorldMatrix().m;
    let min = Infinity;
    for (const p of BUCKET_PANELS) {
      const center =
        m[13] + p.pos[0] * m[1] + p.pos[1] * m[5] + p.pos[2] * m[9];
      const extent =
        (Math.abs(m[1]) * p.size[0] +
          Math.abs(m[5]) * p.size[1] +
          Math.abs(m[9]) * p.size[2]) /
        2;
      min = Math.min(min, center - extent);
    }
    return min;
  }
}
