import { defineConfig } from "vitest/config";

// اختبارات قاعدة البيانات تمسح المخطط pe وتعيد إنشاءه — شغّلها على قاعدة محلية فقط
export default defineConfig({
  test: { include: ["tests/**/*.test.mjs"], environment: "node", fileParallelism: false, testTimeout: 30000, hookTimeout: 60000 },
});
