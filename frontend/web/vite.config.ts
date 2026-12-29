import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // web/dist est commité : l'application se lance sans Node. Le fond de carte
  // n'y est pas recopié, app.py le sert depuis web/public.
  build: { copyPublicDir: false },
  server: { proxy: { "/api": "http://localhost:8501" } },
  test: { environment: "jsdom", include: ["src/tests/**/*.test.{ts,tsx}"] },
});
