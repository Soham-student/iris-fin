import { NextResponse, type NextRequest } from "next/server";
import { getVerifiedSession } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { adminClient, BUCKET } from "@/lib/supabase";

/** The only way to read a stored file: permission is checked, then a link valid for 60 seconds is issued. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getVerifiedSession();
  if (!session) return new NextResponse("Sign in first", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  // Row level security hides documents this person may not open, so "not allowed" looks like "not found".
  const [doc] = await withUser(session.uid, (q) => q("select path, thumb_path, file_name from ims.documents where id=$1", [id]));
  if (!doc) return new NextResponse("Not found", { status: 404 });
  const search = request.nextUrl.searchParams;
  const path = search.has("thumb") && doc.thumb_path ? doc.thumb_path : doc.path;
  const { data, error } = await adminClient().storage.from(BUCKET).createSignedUrl(path, 60, search.has("download") ? { download: doc.file_name } : undefined);
  if (error || !data) return new NextResponse("File unavailable", { status: 502 });
  return NextResponse.redirect(data.signedUrl, { headers: { "Cache-Control": "private, no-store" } });
}
