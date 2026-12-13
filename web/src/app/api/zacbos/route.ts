// ZACBOS (SEO platform) endpoint: POST https://<site>/api/zacbos. The connector itself is src/lib/zacbos.ts.
// This route takes precedence over the /api/* rewrite to the FastAPI backend in next.config.ts.
export { zacbosApi as POST } from "@/lib/zacbos";
