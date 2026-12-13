import type { Q } from "./db";
import type { Attachment } from "@/components/attachments";

export const attachmentsFor = (q: Q, entity: "member" | "purchase" | "transaction" | "claim" | "project" | "component", id: string) =>
  q<Attachment>(
    `select l.id as link_id, d.id, d.file_name, d.mime, d.size_bytes, d.category, d.thumb_path is not null as has_thumb
     from ims.document_links l join ims.documents d on d.id=l.document_id where l.${entity}_id=$1 order by d.created_at limit 60`, [id]);
