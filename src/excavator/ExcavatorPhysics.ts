import {
  PhysicsBody,
  PhysicsMotionType,
  PhysicsShape,
  PhysicsShapeBox,
  PhysicsShapeContainer,
  Quaternion,
  Scene,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { BUCKET_PANELS } from "../config/constants";
import { ExcavatorBuilder } from "./ExcavatorBuilder";
export class ExcavatorPhysics {
  readonly bodies: {
    body: PhysicsBody;
    visual: TransformNode;
    proxy: TransformNode;
  }[] = [];
  readonly shapes: PhysicsShape[] = [];
  constructor(scene: Scene, model: ExcavatorBuilder) {
    const add = (visual: TransformNode, shape: PhysicsShape) => {
      visual.computeWorldMatrix(true);
      const proxy = new TransformNode(visual.name + "-physics", scene);
      proxy.position.copyFrom(visual.absolutePosition);
      proxy.rotationQuaternion = visual.absoluteRotationQuaternion.clone();
      const body = new PhysicsBody(
        proxy,
        PhysicsMotionType.ANIMATED,
        false,
        scene,
      );
      body.shape = shape;
      body.disablePreStep = true;
      body.disableSync = true;
      this.bodies.push({ body, visual, proxy });
      this.shapes.push(shape);
    };
    const box = (size: Vector3, center: Vector3) => {
      const shape = new PhysicsShapeBox(
        center,
        Quaternion.Identity(),
        size,
        scene,
      );
      shape.material = { friction: 0.8, restitution: 0.02 };
      return shape;
    };
    add(
      model.chassis,
      box(new Vector3(2.5, 0.65, 2.65), new Vector3(0, 0.36, 0)),
    );
    add(
      model.turret,
      box(new Vector3(1.9, 0.7, 1.9), new Vector3(0, 0.35, -0.3)),
    );
    add(model.boom, box(new Vector3(0.4, 0.48, 3.5), new Vector3(0, 0, 1.75)));
    add(
      model.stick,
      box(new Vector3(0.32, 0.36, 2.5), new Vector3(0, 0, 1.25)),
    );
    const compound = new PhysicsShapeContainer(scene);
    for (let i = 0; i < BUCKET_PANELS.length; i++) {
      const p = BUCKET_PANELS[i],
        shape = box(new Vector3(...p.size), Vector3.Zero());
      compound.addChildFromParent(model.bucket, shape, model.bucketPanels[i]);
      this.shapes.push(shape);
    }
    compound.material = { friction: 0.85, restitution: 0.02 };
    add(model.bucket, compound);
  }
  sync(): void {
    for (const { body, visual } of this.bodies) {
      visual.computeWorldMatrix(true);
      body.setTargetTransform(
        visual.absolutePosition,
        visual.absoluteRotationQuaternion,
      );
    }
  }
}
