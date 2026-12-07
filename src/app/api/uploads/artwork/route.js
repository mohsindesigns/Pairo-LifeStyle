/**
 * Public Artwork Upload Endpoint
 * Used by the Customize Product form to upload logos/artwork files
 * without requiring admin authentication.
 *
 * Supports: PNG, JPG, JPEG, SVG, PDF, AI, EPS, WebP
 * Max size: 10 MB per file
 */

import { NextResponse } from "next/server";
import { uploadToStorage } from "@/lib/storage";
import { checkRateLimit } from "@/lib/rateLimit";
import { artworkKind } from "@/lib/artworkFile";

const ALLOWED_EXTENSIONS = [".png", ".jpg", ".jpeg", ".svg", ".pdf", ".ai", ".eps", ".webp"];

const MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export async function POST(req) {
  try {
    // Anyone can upload here (custom orders are placed by guests), so it is limited per address.
    const limited = await checkRateLimit(req, { limit: 20, window: 600, keyPrefix: "ARTWORK_UPLOAD" });
    if (!limited.success) {
      return NextResponse.json({ error: "Too many uploads. Please wait a few minutes and try again." }, { status: 429 });
    }
    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || typeof file === "string") {
      return NextResponse.json({ error: "No file provided." }, { status: 400 });
    }

    // Check extension
    const ext = ("." + file.name.split(".").pop()).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      return NextResponse.json(
        { error: `File type "${ext}" is not supported. Allowed: PNG, JPG, SVG, PDF, AI, EPS.` },
        { status: 400 }
      );
    }

    // Check size
    if (file.size > MAX_SIZE_BYTES) {
      return NextResponse.json(
        { error: `File is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Max 10 MB allowed.` },
        { status: 400 }
      );
    }

    // Read buffer
    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const kind = artworkKind(buffer, ext);
    if (!kind) {
      return NextResponse.json(
        { error: "This file couldn't be read as a PNG, JPG, WebP, SVG, PDF, AI or EPS file. SVG files with scripts or links to other files aren't accepted." },
        { status: 400 }
      );
    }
    // Stored under the extension that matches its content, with a plain name.
    const base = file.name.replace(/\.[^.]*$/, "").replace(/[^a-zA-Z0-9-]+/g, "-").slice(0, 60) || "artwork";

    // Upload to storage (Cloudinary or local fallback)
    const stored = await uploadToStorage(buffer, `${base}${kind}`, "pairo-artwork");

    return NextResponse.json(
      {
        success: true,
        url: stored.url,
        name: file.name,
        publicId: stored.publicId || null,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[Artwork Upload Error]", err);
    return NextResponse.json({ error: "Upload failed. Please try again." }, { status: 500 });
  }
}
