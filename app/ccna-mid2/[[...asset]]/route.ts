import { readFile } from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";

const ROOT = path.join(process.cwd(), "public", "ccna-mid2");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
};

function resolveAsset(segments: string[] | undefined): string | null {
  const rel = segments?.length ? segments.join("/") : "index.html";
  const normalized = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, "");
  if (normalized.startsWith("..")) return null;
  const filePath = path.join(ROOT, normalized);
  if (!filePath.startsWith(ROOT)) return null;
  return filePath;
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ asset?: string[] }> }
) {
  const { asset } = await context.params;
  const filePath = resolveAsset(asset);
  if (!filePath) return new NextResponse("Not Found", { status: 404 });
  try {
    const body = await readFile(filePath);
    const ext = path.extname(filePath);
    return new NextResponse(body, {
      headers: {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch {
    return new NextResponse("Not Found", { status: 404 });
  }
}