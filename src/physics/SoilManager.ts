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
import { BIN, SOIL_COUNT } from "../config/constants";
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
    for (let layer = 0; layer < 4; layer++) {
      const nx = 9 - layer,
        nz = 8 - layer;
      for (let z = 0; z < nz; z++)
        for (let x = 0; x < nx; x++)
          positions.push(
            new Vector3(
              (x - (nx - 1) / 2) * 0.22,
              0.11 + (layer * 0.22) / Math.SQRT2,
              4.25 + (z - (nz - 1) / 2) * 0.22,
            ),
          );
    }
    for (let i = 0; i < SOIL_COUNT; i++) {
      const diameter = 0.22;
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
        mass: 1.5,
        radius: 0.11,
        friction: 0.85,
        restitution: 0.05,
        startAsleep: true,
      },
      this.scene,
    );
    aggregate.body.setLinearDamping(0.3);
    aggregate.body.setAngularDamping(0.5);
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
