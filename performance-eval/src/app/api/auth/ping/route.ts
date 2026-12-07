import { api } from "@/lib/api";

// يُستدعى من المتصفح عند وجود نشاط للمستخدم حتى لا تنتهي جلسته وهو يعبّي نموذجاً طويلاً
export const POST = api(async ({ me }) => ({ ok: true, idle_minutes: me.idle_minutes }));
