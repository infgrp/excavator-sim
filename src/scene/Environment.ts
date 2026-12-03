import {
  Color3,
  Color4,
  DirectionalLight,
  HemisphericLight,
  MeshBuilder,
  PhysicsAggregate,
  PhysicsShapeType,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Vector3,
} from "@babylonjs/core";
import { BIN } from "../config/constants";
export class Environment {
  readonly shadows: ShadowGenerator;
  readonly aggregates: PhysicsAggregate[] = [];
  constructor(scene: Scene) {
    scene.clearColor = new Color4(0.72, 0.81, 0.85, 1);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.012;
    scene.fogColor = new Color3(0.72, 0.81, 0.85);
    const ambient = new HemisphericLight(
      "ambient",
      new Vector3(0, 1, 0),
      scene,
    );
    ambient.intensity = 0.6;
    ambient.groundColor = new Color3(0.32, 0.28, 0.21);
    const sun = new DirectionalLight("sun", new Vector3(-0.6, -1, 0.45), scene);
    sun.position.set(12, 22, -12);
    sun.intensity = 1.05;
    this.shadows = new ShadowGenerator(1024, sun);
    this.shadows.usePercentageCloserFiltering = true;
    this.shadows.filteringQuality = ShadowGenerator.QUALITY_LOW;
    this.shadows.bias = 0.001;
    this.shadows.normalBias = 0.02;
    const mat = (name: string, hex: string) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.specularColor.set(0.05, 0.05, 0.05);
      return m;
    };
    const groundMat = mat("ground-sand", "#B5AA88"),
      binMat = mat("bin-steel", "#546969"),
      stripeMat = mat("work-marking", "#DCC984");
    const solid = (
      name: string,
      size: number[],
      pos: number[],
      material: StandardMaterial,
    ) => {
      const m = MeshBuilder.CreateBox(
        name,
        { width: size[0], height: size[1], depth: size[2] },
        scene,
      );
      m.position.set(pos[0], pos[1], pos[2]);
      m.material = material;
      m.receiveShadows = true;
      this.aggregates.push(
        new PhysicsAggregate(
          m,
          PhysicsShapeType.BOX,
          { mass: 0, friction: 0.8, restitution: 0 },
          scene,
        ),
      );
      return m;
    };
    solid("ground", [50, 0.3, 50], [0, -0.15, 0], groundMat);
    solid(
      "bin-floor",
      [BIN.width, 0.15, BIN.depth],
      [BIN.x, 0.075, BIN.z],
      binMat,
    );
    for (const x of [-1, 1])
      solid(
        "bin-side",
        [BIN.wall, BIN.topY, BIN.depth],
        [BIN.x + (x * (BIN.width - BIN.wall)) / 2, BIN.topY / 2, BIN.z],
        binMat,
      );
    for (const z of [-1, 1])
      solid(
        "bin-end",
        [BIN.width, BIN.topY, BIN.wall],
        [BIN.x, BIN.topY / 2, BIN.z + (z * (BIN.depth - BIN.wall)) / 2],
        binMat,
      );
    for (const x of [-1, 1]) {
      const marking = MeshBuilder.CreateBox(
        "dig-boundary",
        { width: 0.045, height: 0.008, depth: 3 },
        scene,
      );
      marking.position.set(x * 1.5, 0.005, 4.3);
      marking.material = stripeMat;
    }
    const gridLines: Vector3[][] = [];
    for (let i = -20; i <= 20; i += 2) {
      gridLines.push(
        [new Vector3(i, 0.006, -20), new Vector3(i, 0.006, 20)],
        [new Vector3(-20, 0.006, i), new Vector3(20, 0.006, i)],
      );
    }
    const grid = MeshBuilder.CreateLineSystem(
      "survey-grid",
      { lines: gridLines },
      scene,
    );
    grid.color = new Color3(0.58, 0.55, 0.44);
    grid.alpha = 0.2;
    grid.freezeWorldMatrix();
    const orange = mat("safety-orange", "#DE6D32");
    for (const [x, z] of [
      [-2.4, 2.5],
      [-2.4, 6.3],
      [1.9, 6.3],
      [6.4, -2],
    ]) {
      const cone = MeshBuilder.CreateCylinder(
        "safety-cone",
        {
          diameterTop: 0.055,
          diameterBottom: 0.32,
          height: 0.55,
          tessellation: 12,
        },
        scene,
      );
      cone.position.set(x, 0.275, z);
      cone.material = orange;
      this.shadows.addShadowCaster(cone);
    }
  }
}
