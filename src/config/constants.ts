export const LIMITS = {
  boom: [-1.1, 0.35],
  stick: [0.25, 2.2],
  bucket: [-0.9, 1.9],
} as const;
export const INITIAL = { boom: -0.95, stick: 1.65, bucket: -0.07, turret: 0 };
export const BUCKET_MOUNT_PITCH = -0.65;
export const SOIL_COUNT = 200;
export const GOAL = 50;
export const BIN = {
  x: 4.5,
  z: 0,
  width: 2.8,
  depth: 2.8,
  floorY: 0.15,
  topY: 1.1,
  wall: 0.12,
};
export const SPEED = {
  boom: 0.32,
  stick: 0.4,
  bucket: 0.65,
  turret: 0.35,
  drive: 0.9,
  steer: 0.45,
};
export const BUCKET_PANELS = [
  { name: "floor", size: [1.35, 0.05, 1.2], pos: [0, -0.62, -0.35] },
  { name: "back", size: [1.35, 0.8, 0.14], pos: [0, -0.245, 0.18] },
  { name: "left", size: [0.14, 0.8, 1.2], pos: [-0.605, -0.245, -0.35] },
  { name: "right", size: [0.14, 0.8, 1.2], pos: [0.605, -0.245, -0.35] },
] as const;
