import { readFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";

const ROOT = path.join(process.cwd(), "public", "ccna-mid2");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
};

const ALLOWED = new Set([
  "index.html",
  "app.css",
  "app.js",
  "labs.js",
  "lessons.js",
  "deep.js",
  "quiz.js",
]);

export async function serveCcnaMid2File(name: string) {
  if (!ALLOWED.has(name)) {
    return new NextResponse("Not Found", { status: 404 });
  }
  const filePath = path.join(ROOT, name);
  try {
    const body = await readFile(filePath);
    const ext = path.extname(name);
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