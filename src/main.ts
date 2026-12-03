import {
  ArcRotateCamera,
  Engine,
  HavokPlugin,
  Scene,
  UniversalCamera,
  Vector3,
} from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
import havokWasmUrl from "@babylonjs/havok/lib/esm/HavokPhysics.wasm?url";
import { Environment } from "./scene/Environment";
import { ExcavatorBuilder } from "./excavator/ExcavatorBuilder";
import { ExcavatorPhysics } from "./excavator/ExcavatorPhysics";
import { ExcavatorController } from "./excavator/ExcavatorController";
import { SoilManager } from "./physics/SoilManager";
import { InputManager } from "./input/InputManager";
import { SoundManager } from "./audio/SoundManager";
import { HudManager } from "./ui/HudManager";
import { createGraphics } from "./graphics/Graphics";
import "./style.css";

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>("#renderCanvas")!;
  const engine = new Engine(canvas, true, {
    preserveDrawingBuffer: false,
    stencil: true,
  });
  engine.setHardwareScalingLevel(Math.max(1, window.devicePixelRatio / 1.5));
  const scene = new Scene(engine);
  const havok = await HavokPhysics({ locateFile: () => havokWasmUrl });
  scene.enablePhysics(new Vector3(0, -9.81, 0), new HavokPlugin(true, havok));
  scene.getPhysicsEngine()!.setTimeStep(1 / 120);
  scene.getPhysicsEngine()!.setSubTimeStep(1000 / 120);
  const environment = new Environment(scene),
    model = new ExcavatorBuilder(scene, environment.shadows),
    physics = new ExcavatorPhysics(scene, model),
    controller = new ExcavatorController(model),
    soil = new SoilManager(scene),
    input = new InputManager(),
    sound = new SoundManager();
  const orbit = new ArcRotateCamera(
    "orbit-camera",
    -Math.PI * 0.78,
    Math.PI * 0.34,
    14,
    new Vector3(0, 1, 1.8),
    scene,
  );
  orbit.lowerRadiusLimit = 5;
  orbit.upperRadiusLimit = 25;
  orbit.lowerBetaLimit = 0.15;
  orbit.upperBetaLimit = Math.PI * 0.49;
  orbit.wheelDeltaPercentage = 0.015;
  orbit.minZ = 0.1;
  orbit.panningSensibility = 0;
  orbit.inputs.removeByType("ArcRotateCameraKeyboardMoveInput");
  orbit.attachControl(canvas, true);
  const cab = new UniversalCamera("cab-camera", Vector3.Zero(), scene);
  cab.parent = model.fpvCameraMount;
  cab.minZ = 0.04;
  cab.fov = 1.25;
  cab.inputs.clear();
  cab.rotation.x = 0.12;
  orbit.fov = 0.62;
  scene.activeCamera = orbit;
  const graphics = createGraphics({ scene, engine, model, environment, soil, cameras: [orbit, cab] });
  let engineLoad = 0;
  let isCab = false,
    pendingReset = false,
    hudElapsed = 0,
    disposed = false;
  const toggleCamera = () => {
    isCab = !isCab;
    scene.activeCamera = isCab ? cab : orbit;
    if (isCab) orbit.detachControl();
    else orbit.attachControl(canvas, true);
    hud.camera(isCab);
  };
  const hud = new HudManager(
    document.querySelector<HTMLElement>("#hud")!,
    input,
    {
      camera: toggleCamera,
      reset: () => {
        soil.reset();
        pendingReset = true;
      },
      mute: () => sound.toggle(),
    },
  );
  input.onCamera = toggleCamera;
  input.onGesture = () => {
    void sound.activate();
  };
  // Update the kinematic targets at each physics substep, before Havok integrates.
  // This keeps target velocities independent of rendering frame rate.
  scene.onBeforePhysicsObservable.add(() => {
    const dt = 1 / 120;
    const controls = input.read();
    controller.update(controls, dt);
    physics.sync();
    const joints =
      Math.abs(controls.boom) +
      Math.abs(controls.stick) +
      Math.abs(controls.bucket) +
      Math.abs(controls.turret);
    engineLoad = (joints + Math.abs(controls.drive) + Math.abs(controls.steer)) / 2;
    sound.update(engineLoad, joints / 2);
  });
  scene.onAfterPhysicsObservable.add(() => {
    if (pendingReset) {
      soil.finishReset();
      pendingReset = false;
    }
  });
  scene.onBeforeRenderObservable.add(() => {
    model.updateHydraulics();
    graphics.update(engineLoad);
    if (!isCab)
      orbit.target.copyFrom(model.chassis.position.add(new Vector3(0, 1, 1.5)));
    hudElapsed += engine.getDeltaTime() / 1000;
    if (hudElapsed > 0.1) {
      hudElapsed = 0;
      hud.update(
        soil.countInBin(),
        controller.angles,
        engine.getFps(),
        input.gamepadConnected,
        controller.groundLimited,
      );
    }
  });
  // 하늘 사진 · 실사 질감 · 셰이더가 모두 준비될 때까지 로딩 화면을 둔다 (덜 그려진 장면이 보이지 않게)
  const loadingText = document.querySelector<HTMLElement>("#loading span");
  if (loadingText) loadingText.textContent = "하늘 사진과 실사 질감을 불러오고 있습니다…";
  void scene.whenReadyAsync().then(() => {
    document.querySelector<HTMLElement>("#loading")!.hidden = true;
  });
  engine.runRenderLoop(() => {
    if (!document.hidden) scene.render();
  });
  const resize = () => engine.resize();
  window.addEventListener("resize", resize);
  if (import.meta.env.DEV) {
    Object.assign(window, {
      __excavator: {
        engine,
        scene,
        model,
        physics,
        controller,
        soil,
        input,
        sound,
        toggleCamera,
        ready: true,
      },
    });
  }
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    window.removeEventListener("resize", resize);
    input.dispose();
    sound.dispose();
    scene.dispose();
    engine.dispose();
  };
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) dispose();
  });
  import.meta.hot?.dispose(dispose);
}
void main().catch((error) => {
  console.error(error);
  const loading = document.querySelector<HTMLElement>("#loading")!;
  loading.hidden = false;
  loading.querySelector("span")!.textContent =
    "초기화하지 못했습니다. WebGL을 지원하는 브라우저에서 다시 열어 주세요. 오류: " +
    String(error);
});
