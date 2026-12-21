import { defineConfig } from "vite";
import glsl from "glsl-typed/vite";

export default defineConfig({
  plugins: [glsl()],
});
