"use client";
import { useState } from "react";
import { Uploader } from "./attachments";
import { Modal } from "./form";

type Opt = [string, string];
const ENTITY: Record<string, { label: string; categories: Opt[] }> = {
  purchase: { label: "Purchase", categories: [["invoice", "Invoice"], ["quotation", "Quotation"], ["payment_proof", "Payment proof"], ["other", "Other"]] },
  transaction: { label: "Transaction", categories: [["payment_proof", "Payment proof"]] },
  claim: { label: "Reimbursement claim", categories: [["reimbursement", "Reimbursement document"]] },
  project: { label: "Project", categories: [["project", "Project document"], ["datasheet", "Datasheet"], ["bom", "BOM file"], ["quotation", "Quotation"]] },
  component: { label: "Component", categories: [["datasheet", "Datasheet"], ["photo", "Photo"]] },
  member: { label: "Member", categories: [["other", "Other"], ["photo", "Photo"]] },
};

export function DocUpload({ targets }: { targets: Record<string, Opt[]> }) {
  const [entity, setEntity] = useState("purchase");
  const [id, setId] = useState("");
  return (
    <Modal label="Upload file" title="Upload a document" className="btn btn-primary">
      {() => (
        <div className="flex flex-col gap-3 p-4">
          <label className="field"><span>Link to</span>
            <select className="input" value={entity} onChange={(e) => { setEntity(e.target.value); setId(""); }}>
              {Object.entries(ENTITY).filter(([k]) => targets[k]?.length).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
          <label className="field"><span>Record</span>
            <select className="input" value={id} onChange={(e) => setId(e.target.value)}>
              <option value="">Choose…</option>
              {(targets[entity] ?? []).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          {id ? <Uploader key={entity + id} entity={entity} entityId={id} categories={ENTITY[entity].categories} label="Choose files" accept="image/png,image/jpeg,image/webp,application/pdf,.csv,.xlsx" />
            : <p className="text-muted">Choose a record first. Every file is filed against something.</p>}
        </div>
      )}
    </Modal>
  );
}
