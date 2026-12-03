export const LIMITS = {
  boom: [-1.1, 0.35],
  stick: [0.25, 2.2],
  bucket: [-0.9, 1.9],
} as const;
export const INITIAL = { boom: -0.95, stick: 1.65, bucket: -0.07, turret: 0 };
export const BUCKET_MOUNT_PITCH = -0.65;
/** 흙 입자: 지름 15 cm, 6층 616개 (부피는 예전 22 cm × 200개와 비슷, 버킷에 더 많이 · 고르게 담긴다) */
export const SOIL_RADIUS = 0.075;
export const SOIL_LAYERS = 6;
export const SOIL_COUNT = 616;
export const GOAL = 150;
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
