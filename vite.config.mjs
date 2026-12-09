import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// the OrthoCleaner page opens on http://localhost:5176
// (the Segmentation app keeps its own port, so both can run together)
export default defineConfig({
  plugins: [react()],
  server: { port: 5176 },
});
