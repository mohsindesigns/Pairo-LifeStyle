"use client";

import { useState, useRef } from "react";
import { Upload, X, FileText, Loader2, AlertCircle } from "lucide-react";
import { ARTWORK_ACCEPTED_FORMATS as ACCEPTED_FORMATS } from "@/lib/customizationOptions";

/** One artwork upload spot (Left Chest, Back, ...), used by the Customize Product and Made to Measure popups. */
export default function ArtworkSlot({ slot, artwork, onChange }) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const inputRef = useRef(null);

  const handleFile = async (file) => {
    if (!file) return;
    setUploadError(null);
    setUploading(true);

    const ext = file.name.substring(file.name.lastIndexOf(".")).toLowerCase();
    const allowed = ACCEPTED_FORMATS.split(",");
    if (!allowed.includes(ext)) {
      setUploadError("Invalid file format. Allowed: PNG, JPG, JPEG, SVG, PDF, AI, EPS, WEBP");
      setUploading(false);
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setUploadError("File size exceeds the 10 MB limit.");
      setUploading(false);
      return;
    }

    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/uploads/artwork", { method: "POST", body: fd });
      const data = await res.json();
      if (res.ok && data.url) {
        onChange({ url: data.url, name: file.name });
      } else {
        setUploadError(data.error || "Upload failed. Please try again.");
      }
    } catch {
      setUploadError("Network error. Please check your connection.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-3 p-3 border border-black rounded-[var(--radius,0px)] bg-white">
        <p className="text-[10px] font-bold uppercase tracking-wider text-black w-24 shrink-0">{slot.label}</p>
        <div className="flex-1 flex items-center gap-2 min-w-0">
          {artwork?.url ? (
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="w-8 h-8 rounded-[var(--radius,0px)] border border-black overflow-hidden shrink-0">
                {artwork.url.match(/\.(png|jpg|jpeg|svg|webp)$/i) ? (
                  <img src={artwork.url} alt={artwork.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-black/5 flex items-center justify-center">
                    <FileText className="w-3.5 h-3.5 text-black" />
                  </div>
                )}
              </div>
              <span className="text-[10px] text-black font-bold truncate flex-1">{artwork.name}</span>
              <button
                type="button"
                onClick={() => { onChange(null); setUploadError(null); }}
                className="text-black hover:text-red-600 transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading}
              className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-black border border-dashed border-black/40 hover:border-black px-3 py-1.5 rounded-[var(--radius,0px)] transition-all bg-white disabled:opacity-50"
            >
              {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
              {uploading ? "Uploading..." : "Upload File"}
            </button>
          )}
          <input ref={inputRef} type="file" accept={ACCEPTED_FORMATS} className="hidden" onChange={(e) => handleFile(e.target.files?.[0])} />
        </div>
      </div>
      {uploadError && (
        <div className="flex items-center gap-1.5 text-[10px] text-red-600 font-bold">
          <AlertCircle className="w-3 h-3 shrink-0" />
          {uploadError}
        </div>
      )}
    </div>
  );
}
