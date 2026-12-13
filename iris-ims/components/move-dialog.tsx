"use client";
import { useState } from "react";
import { FormDialog, Inputs, type Field } from "./form";

type Opt = [string, string];
const LABEL: Record<string, string> = {
  stock_in: "Stock in", stock_out: "Stock out / consumed", allocate: "Allocate to project", return: "Return from project or borrower", borrow: "Borrow tool",
  damaged: "Mark damaged", repaired: "Mark repaired", lost: "Mark lost", adjustment: "Stock count correction", transfer: "Move location",
};
type Props = { componentId: string; types: string[]; projects: Opt[]; members: Opt[]; locations: string[]; isTool: boolean; canManage: boolean; me: string };

function MoveFields({ types, projects, members, locations, isTool, canManage, me }: Props) {
  const [type, setType] = useState(types[0]);
  const f: Field[] = [];
  if (type !== "transfer") f.push({ name: "qty", label: type === "adjustment" ? "Change (+ found, − missing)" : "Quantity", type: "number", required: true });
  if (type === "allocate") f.push({ name: "project_id", label: "Project", type: "select", options: projects, required: true });
  if (type === "stock_out") f.push({ name: "project_id", label: "From project allocation (optional)", type: "select", options: projects });
  if (type === "return") f.push({ name: "project_id", label: isTool ? "Project (blank = tool returned by member)" : "Project", type: "select", options: projects, required: !isTool });
  if (canManage && (type === "borrow" || (type === "return" && isTool))) f.push({ name: "for_member_id", label: "Member", type: "select", options: members, value: me });
  if (type === "transfer") f.push({ name: "location", label: "New location", required: true, list: locations, hint: "e.g. Rack A / Shelf 02 / Box MEC-01" });
  f.push({ name: "note", label: type === "adjustment" ? "Reason" : "Note", required: type === "adjustment", full: true });
  return (
    <>
      <label className="field"><span>Movement</span>
        <select className="input" name="type" value={type} onChange={(e) => setType(e.target.value)}>{types.map((t) => <option key={t} value={t}>{LABEL[t]}</option>)}</select>
      </label>
      <Inputs key={type} fields={f} />
    </>
  );
}

export function MoveDialog(props: Props & { label?: string }) {
  if (!props.types.length) return null;
  return (
    <FormDialog label={props.label ?? "Stock movement"} title="Stock movement" action="moveStock" hidden={{ component_id: props.componentId }} className="btn btn-primary">
      <MoveFields {...props} />
    </FormDialog>
  );
}
