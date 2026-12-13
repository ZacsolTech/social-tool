import { connection } from "next/server";
import { postById, postImageData } from "@/lib/seoDb";

/** A blog post's cover image, stored in the database. The URL carries ?v=<updated>, so it can be cached for good. */
export async function GET(_req: Request, { params }: RouteContext<"/blog/media/[id]">) {
  await connection();
  const id = Number((await params).id);
  const post = Number.isInteger(id) ? postById(id) : null;
  const img = post?.status === "published" ? postImageData(id) : null;
  if (!img) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(img.data), {
    headers: { "Content-Type": img.mime_type, "Cache-Control": "public, max-age=31536000, immutable" },
  });
}
