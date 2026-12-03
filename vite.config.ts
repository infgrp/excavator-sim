import { defineConfig } from "vite";
export default defineConfig({
  base: "./",
  resolve: { preserveSymlinks: true },
  optimizeDeps: { exclude: ["@babylonjs/havok"] },
  build: { target: "es2022" },
});
