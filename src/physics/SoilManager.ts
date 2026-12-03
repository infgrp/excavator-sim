import {
  Color3,
  InstancedMesh,
  MeshBuilder,
  PhysicsAggregate,
  PhysicsShapeType,
  Quaternion,
  Scene,
  StandardMaterial,
  Vector3,
} from "@babylonjs/core";
import { BIN, SOIL_COUNT, SOIL_LAYERS, SOIL_RADIUS } from "../config/constants";
export class SoilManager {
  readonly particles: {
    mesh: InstancedMesh;
    aggregate: PhysicsAggregate;
    initial: Vector3;
  }[] = [];
  constructor(readonly scene: Scene) {
    const material = new StandardMaterial("soil-earth", scene);
    material.diffuseColor = Color3.FromHexString("#76553A");
    material.specularColor.set(0.02, 0.02, 0.02);
    const source = MeshBuilder.CreateIcoSphere(
      "soil-source",
      { radius: 1, subdivisions: 1, flat: true },
      scene,
    );
    source.material = material;
    source.isVisible = false;
    source.receiveShadows = true;
    const positions: Vector3[] = [];
    const d = SOIL_RADIUS * 2;
    for (let layer = 0; layer < SOIL_LAYERS; layer++) {
      const nx = 13 - layer,
        nz = 12 - layer;
      for (let z = 0; z < nz; z++)
        for (let x = 0; x < nx; x++)
          positions.push(
            new Vector3(
              (x - (nx - 1) / 2) * d,
              SOIL_RADIUS + (layer * d) / Math.SQRT2,
              4.25 + (z - (nz - 1) / 2) * d,
            ),
          );
    }
    for (let i = 0; i < SOIL_COUNT; i++) {
      const diameter = SOIL_RADIUS * 2;
      const initial = positions[i];
      const mesh = source.createInstance("soil-" + i);
      mesh.position.copyFrom(initial);
      mesh.scaling.setAll(diameter / 2);
      mesh.rotationQuaternion = Quaternion.Identity();
      const aggregate = this.createAggregate(mesh);
      this.particles.push({ mesh, aggregate, initial });
    }
  }
  private createAggregate(mesh: InstancedMesh): PhysicsAggregate {
    const aggregate = new PhysicsAggregate(
      mesh,
      PhysicsShapeType.SPHERE,
      {
        mass: 1.5 * (SOIL_RADIUS / 0.11) ** 3,
        radius: SOIL_RADIUS,
        // 흙은 굴러가지 않고 덩어리로 머문다: 마찰을 크게, 회전 감쇠를 강하게
        friction: 1.0,
        restitution: 0.0,
        startAsleep: true,
      },
      this.scene,
    );
    aggregate.body.setLinearDamping(0.35);
    aggregate.body.setAngularDamping(6);
    return aggregate;
  }
  countInBin(): number {
    return this.particles.filter(({ mesh }) => {
      const p = mesh.position;
      return (
        Math.abs(p.x - BIN.x) < BIN.width / 2 - BIN.wall &&
        Math.abs(p.z - BIN.z) < BIN.depth / 2 - BIN.wall &&
        p.y > BIN.floorY &&
        p.y < BIN.topY
      );
    }).length;
  }
  reset(): void {
    for (const p of this.particles) {
      p.aggregate.dispose();
      p.mesh.position.copyFrom(p.initial);
      p.mesh.rotationQuaternion = Quaternion.Identity();
      p.mesh.computeWorldMatrix(true);
      p.aggregate = this.createAggregate(p.mesh);
    }
  }
  finishReset(): void {
    /* Recreated aggregates already start with zero velocities. */
  }
}
