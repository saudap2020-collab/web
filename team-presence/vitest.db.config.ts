import { defineConfig } from "vitest/config";
import path from "node:path";

// اختبارات التكامل مع Supabase المحلي (تمسح البيانات! لا تشغلها على الإنتاج)
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { include: ["tests/db.integration.mjs"], environment: "node", fileParallelism: false, testTimeout: 20000 },
});
