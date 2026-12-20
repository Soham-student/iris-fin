"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { FileText, Upload } from "lucide-react";
import { finalizeUpload, signUpload } from "@/app/actions";
import { Modal, ActionButton } from "./form";

export type Attachment = { link_id: string; id: string; file_name: string; mime: string; size_bytes: number; category: string; has_thumb: boolean };

/** The public key can only be used together with a one-time upload token issued by the server. */
const bucket = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
}).storage.from("attachments");

/** A small JPEG preview made in the browser. The original file is uploaded untouched. */
async function thumbnail(file: File): Promise<Blob | null> {
  if (!file.type.startsWith("image/")) return null;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 240 / Math.max(bmp.width, bmp.height));
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.75));
  } catch { return null; }
}

/** Sends one file to private storage and attaches it. Returns what went wrong, or null. */
export async function uploadFile(target: { entity: string; entityId: string; category: string }, file: File): Promise<string | null> {
  const thumb = await thumbnail(file);
  const signed = await signUpload({ ...target, type: file.type, size: file.size, thumb: !!thumb });
  if (signed.error !== undefined) return signed.error;
  const storage = bucket();
  const sent = await storage.uploadToSignedUrl(signed.path, signed.token, file, { contentType: file.type });
  if (sent.error) return "The upload did not reach storage. Try again.";
  if (thumb && signed.thumbPath && signed.thumbToken) await storage.uploadToSignedUrl(signed.thumbPath, signed.thumbToken, thumb, { contentType: "image/jpeg" });
  const result = await finalizeUpload({ ...target, name: file.name, path: signed.path, thumbPath: thumb ? signed.thumbPath : null });
  return result.error ?? null;
}

export function Uploader({ entity, entityId, categories, accept = "image/png,image/jpeg,image/webp,application/pdf", label = "Upload" }: {
  entity: string; entityId: string; categories: [string, string][]; accept?: string; label?: string;
}) {
  const [category, setCategory] = useState(categories[0][0]);
  const [status, setStatus] = useState("");
  const router = useRouter();

  async function upload(files: File[]) {
    let done = 0;
    for (const file of files) {
      setStatus(`Uploading ${done + 1} of ${files.length}…`);
      const error = await uploadFile({ entity, entityId, category }, file).catch(() => "The upload failed. Check your connection and try again.");
      if (error) return setStatus(error);
      done++;
    }
    setStatus(done ? `${done} file${done > 1 ? "s" : ""} attached` : "");
    router.refresh();
  }

  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {categories.length > 1 && (
        <select className="input !h-7 !w-auto text-[12.5px]" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="File category">
          {categories.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      )}
      <label className="btn">
        <Upload size={13} /> {label}
        <input type="file" hidden multiple accept={accept} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void upload(f); }} />
      </label>
      {status && <span role="status" className="text-[12.5px] text-muted">{status}</span>}
    </span>
  );
}

export function Preview({ a, label, className = "link cursor-pointer text-left" }: { a: { id: string; file_name: string; mime: string }; label?: React.ReactNode; className?: string }) {
  const src = `/api/files/${a.id}`;
  return (
    <Modal label={label ?? a.file_name} title={a.file_name} className={className} wide>
      {() => (
        <div className="p-4">
          {a.mime.startsWith("image/") ? <img src={src} alt={a.file_name} className="mx-auto max-h-[68dvh] max-w-full" />
            : a.mime === "application/pdf" ? <iframe src={src} title={a.file_name} className="h-[68dvh] w-full border border-line" />
            : <p className="py-6 text-center text-muted">No preview for this file type.</p>}
          <div className="mt-2 flex justify-end"><a className="btn" href={`${src}?download=1`}>Download</a></div>
        </div>
      )}
    </Modal>
  );
}

export function Attachments({ items, empty = "No files attached", removable }: { items: Attachment[]; empty?: string; removable?: boolean }) {
  if (!items.length) return <p className="px-3 py-4 text-muted">{empty}</p>;
  return (
    <ul className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((a) => (
        <li key={a.link_id} className="min-w-0 rounded-md border border-line p-1.5">
          <Preview a={a} className="block w-full cursor-pointer" label={
            a.has_thumb ? <img loading="lazy" src={`/api/files/${a.id}?thumb=1`} alt={a.file_name} className="h-24 w-full rounded object-cover" />
              : <span className="grid h-24 place-items-center rounded bg-hover text-muted"><FileText size={22} /></span>
          } />
          <div className="mt-1 truncate text-[12.5px]" title={a.file_name}>{a.file_name}</div>
          <div className="flex items-center justify-between gap-1 text-[12.5px] text-muted">
            <span>{a.category.replace("_", " ")} · {Math.max(1, Math.round(a.size_bytes / 1024))} KB</span>
            {removable && <ActionButton action="removeAttachment" hidden={{ link_id: a.link_id }} confirm="Remove this file?" className="btn btn-sm btn-danger">✕</ActionButton>}
          </div>
        </li>
      ))}
    </ul>
  );
}
