import { Scalar, Vector3 } from "@babylonjs/core";
import { INITIAL, LIMITS, SPEED } from "../config/constants";
import { Controls, emptyControls } from "../input/InputManager";
import { ExcavatorBuilder } from "./ExcavatorBuilder";
export class ExcavatorController {
  readonly velocity = emptyControls();
  groundLimited = false;
  constructor(readonly model: ExcavatorBuilder) {}
  update(input: Controls, dt: number): void {
    this.groundLimited = false;
    const damping = 1 - Math.exp(-7 * dt);
    for (const key of Object.keys(input) as (keyof Controls)[])
      this.velocity[key] = Scalar.Lerp(
        this.velocity[key],
        input[key] * SPEED[key],
        damping,
      );
    const m = this.model;
    for (const key of ["boom", "stick", "bucket"] as const) {
      const previous = m[key].rotation.x,
        next = Scalar.Clamp(
          previous + this.velocity[key] * dt,
          LIMITS[key][0],
          LIMITS[key][1],
        );
      if (Math.abs(next - previous) < 1e-10) continue;
      const before = m.bucketLowestY();
      m[key].rotation.x = next;
      const after = m.bucketLowestY();
      if (after < 0.018 && after < before) {
        m[key].rotation.x = previous;
        this.velocity[key] = 0;
        this.groundLimited = true;
      }
    }
    m.turret.rotation.y += this.velocity.turret * dt;
    m.chassis.rotation.y += this.velocity.steer * dt;
    m.chassis.computeWorldMatrix(true);
    const move = m.chassis.forward.scale(this.velocity.drive * dt);
    m.chassis.position.addInPlace(move);
    m.chassis.position.x = Scalar.Clamp(m.chassis.position.x, -21, 21);
    m.chassis.position.z = Scalar.Clamp(m.chassis.position.z, -21, 21);
  }
  reset(): void {
    Object.assign(this.velocity, emptyControls());
    this.model.chassis.position.copyFrom(Vector3.Zero());
    this.model.chassis.rotation.setAll(0);
    this.model.turret.rotation.y = INITIAL.turret;
    for (const key of ["boom", "stick", "bucket"] as const)
      this.model[key].rotation.x = INITIAL[key];
    this.model.updateHydraulics();
  }
  get angles() {
    return {
      boom: this.model.boom.rotation.x,
      stick: this.model.stick.rotation.x,
      bucket: this.model.bucket.rotation.x,
      turret: this.model.turret.rotation.y,
    };
  }
}
