import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import HavokPhysics from "@babylonjs/havok";
import {
  Axis,
  HavokPlugin,
  NullEngine,
  PhysicsMotionType,
  Scene,
  Vector3,
} from "@babylonjs/core";

// Load the app's TypeScript classes with its existing build dependency. The
// regression runs locally without a browser, GPU, HTTP listener or CDN.
const root = fileURLToPath(new URL("../", import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  resolve: { preserveSymlinks: true },
  appType: "custom",
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
let engine;
try {
  const [
    { Environment },
    { ExcavatorBuilder },
    { ExcavatorPhysics },
    { ExcavatorController },
    { SoilManager },
    { emptyControls },
    { BIN, SPEED, SOIL_COUNT },
  ] = await Promise.all(
    [
      "/src/scene/Environment.ts",
      "/src/excavator/ExcavatorBuilder.ts",
      "/src/excavator/ExcavatorPhysics.ts",
      "/src/excavator/ExcavatorController.ts",
      "/src/physics/SoilManager.ts",
      "/src/input/InputManager.ts",
      "/src/config/constants.ts",
    ].map((name) => vite.ssrLoadModule(name)),
  );

  const wasm = await readFile(
    new URL(import.meta.resolve("@babylonjs/havok/lib/esm/HavokPhysics.wasm")),
  );
  const havok = await HavokPhysics({ wasmBinary: wasm });
  engine = new NullEngine();
  const scene = new Scene(engine);
  const rate = 120;
  const dt = 1 / rate;
  scene.enablePhysics(new Vector3(0, -9.81, 0), new HavokPlugin(true, havok));
  const physicsEngine = scene.getPhysicsEngine();
  physicsEngine.setTimeStep(dt);
  const environment = new Environment(scene);
  const rig = new ExcavatorBuilder(scene, environment.shadows);
  const physics = new ExcavatorPhysics(scene, rig);
  const controller = new ExcavatorController(rig);
  const soil = new SoilManager(scene);
  const floor = rig.bucketPanels[0];
  const phaseCounts = {};
  const originalMeshes = soil.particles.map((p) => p.mesh);
  const initialBodyCount = physicsEngine.getBodies().length;
  const body = physics.bodies.find(({ visual }) => visual === rig.bucket).body;
  assert.equal(body.getMotionType(), PhysicsMotionType.ANIMATED);
  assert.equal(body.shape.getNumChildren(), 4);
  assert.equal(soil.particles.length, 616);
  assert.equal(soil.particles.length, SOIL_COUNT);
  assert.equal(
    soil.particles.filter(
      ({ aggregate }) =>
        aggregate.body.getMotionType() === PhysicsMotionType.DYNAMIC,
    ).length,
    SOIL_COUNT,
  );

  function bucketContents() {
    const inverse = floor.computeWorldMatrix(true).clone().invert();
    return soil.particles.flatMap(({ mesh }, id) => {
      const p = Vector3.TransformCoordinates(mesh.position, inverse);
      return Math.abs(p.x) < 0.54 &&
        Math.abs(p.z) < 0.57 &&
        p.y > 0.02 &&
        p.y < 0.8
        ? [id]
        : [];
    });
  }
  function binContents() {
    return soil.particles.flatMap(({ mesh }, id) => {
      const p = mesh.position;
      const inside =
        Math.abs(p.x - BIN.x) < BIN.width / 2 - BIN.wall &&
        Math.abs(p.z - BIN.z) < BIN.depth / 2 - BIN.wall &&
        p.y > BIN.floorY &&
        p.y < BIN.topY;
      return inside ? [id] : [];
    });
  }
  function driveJoints(targets, seconds) {
    // The test driver supplies bounded joystick inputs. Only the production
    // controller moves the joints and only Havok moves the soil.
    for (let frame = 0; frame < Math.round(seconds * rate); frame++) {
      const input = emptyControls();
      const angles = controller.angles;
      for (const [axis, target] of Object.entries(targets)) {
        input[axis] = Math.max(
          -1,
          Math.min(1, ((target - angles[axis]) * 3.3) / SPEED[axis]),
        );
      }
      controller.update(input, dt);
      physics.sync();
      scene._advancePhysicsEngineStep(1000 * dt);
    }
  }
  const grainCount = () =>
    physicsEngine
      .getBodies()
      .filter((b) => b.getMotionType() === PhysicsMotionType.DYNAMIC).length;
  assert.equal(grainCount(), SOIL_COUNT);
  assert.equal(soil.countInBin(), 0);
  assert.equal(bucketContents().length, 0);
  driveJoints({}, 3);
  assert.equal(soil.countInBin(), 0);
  assert.equal(bucketContents().length, 0);

  // Place the cutting edge at the far side of the pile, pointing toward the
  // machine. Solve planar two-link inverse kinematics to track a shallow cut.
  const forward = Vector3.TransformNormal(
    Axis.Z,
    floor.computeWorldMatrix(true),
  );
  const initial = controller.angles;
  const mountPitch =
    -Math.atan2(forward.y, forward.z) -
    initial.boom -
    initial.stick -
    initial.bucket;
  assert.ok(floor.position.z < 0, "The bucket must open toward the machine");
  function groundCut(tipZ) {
    const pitch = -0.085;
    const tipHeight = 0.022;
    const pivotY = tipHeight + 0.645 * Math.cos(pitch) - 0.95 * Math.sin(pitch);
    const pivotZ = tipZ + 0.645 * Math.sin(pitch) + 0.95 * Math.cos(pitch);
    const dy = 1.3 - pivotY,
      dz = pivotZ - 0.65;
    const stick = Math.acos(
      (dz * dz + dy * dy - 3.5 ** 2 - 2.5 ** 2) / (2 * 3.5 * 2.5),
    );
    const boom =
      Math.atan2(dy, dz) -
      Math.atan2(2.5 * Math.sin(stick), 3.5 + 2.5 * Math.cos(stick));
    return { boom, stick, bucket: pitch - mountPitch - boom - stick };
  }
  driveJoints({ boom: -1.03, stick: 1, bucket: -0.15 }, 3);
  driveJoints(groundCut(5.08), 3.2);
  for (const tip of [4.83, 4.58, 4.33, 4.08, 3.83, 3.58])
    driveJoints(groundCut(tip), 1.25);
  phaseCounts.cut = bucketContents().length;
  assert.ok(phaseCounts.cut >= 3, "The cut must scoop several particles");
  driveJoints({ boom: -0.9, stick: 1.66, bucket: 0.83 }, 3.2);
  const lifted = bucketContents();
  phaseCounts.lifted = lifted.length;
  assert.ok(
    lifted.length >= 3 && rig.bucketLowestY() > 1.2,
    "Carry soil clear of the ground",
  );
  driveJoints({ boom: -0.94, stick: 1.4, bucket: 0.88 }, 2);
  driveJoints({ turret: Math.PI / 2 }, 5.7);
  const swung = bucketContents().filter((id) => lifted.includes(id));
  phaseCounts.carried = swung.length;
  assert.ok(
    swung.length >= 3 && rig.bucketLowestY() > BIN.topY,
    "Retain the same soil through a raised 90-degree swing",
  );
  assert.ok(Math.abs(controller.angles.turret - Math.PI / 2) < 0.02);
  assert.equal(soil.countInBin(), 0);
  driveJoints({ boom: -0.7, stick: 1.42, bucket: 0.61 }, 2);
  driveJoints({ bucket: -0.9 }, 4.1);
  driveJoints({}, 3);
  const deposited = binContents();
  phaseCounts.deposited = deposited.length;
  assert.equal(soil.countInBin(), deposited.length);
  assert.ok(
    deposited.filter((id) => swung.includes(id)).length >= 3,
    "Dump the particles carried throughout the swing",
  );
  assert.equal(bucketContents().length, 0);
  assert.ok(
    rig.chassis.position.lengthSquared() < 1e-8,
    "Dig without moving the undercarriage",
  );

  for (let reset = 0; reset < 2; reset++) {
    soil.reset();
    assert.equal(soil.countInBin(), 0);
    assert.equal(physicsEngine.getBodies().length, initialBodyCount);
    assert.equal(grainCount(), SOIL_COUNT);
    for (const [
      id,
      { mesh, initial: position, aggregate },
    ] of soil.particles.entries()) {
      assert.equal(mesh, originalMeshes[id]);
      assert.ok(Vector3.DistanceSquared(mesh.position, position) < 1e-8);
      assert.ok(aggregate.body.getLinearVelocity().lengthSquared() < 1e-8);
      assert.ok(aggregate.body.getAngularVelocity().lengthSquared() < 1e-8);
    }
    driveJoints({}, 1);
    assert.equal(soil.countInBin(), 0);
  }
  console.log("Havok transfer passed", {
    ...phaseCounts,
    particles: grainCount(),
    bodies: initialBodyCount,
    resetCount: soil.countInBin(),
  });
} finally {
  engine?.dispose();
  await vite.close();
}
