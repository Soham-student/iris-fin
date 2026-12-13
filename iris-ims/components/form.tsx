"use client";
import { createContext, startTransition, useActionState, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { act, type State } from "@/app/actions";

export type Field = {
  name: string; label: string; value?: any; required?: boolean; hint?: string; full?: boolean; list?: string[]; accept?: string;
  type?: "text" | "money" | "number" | "date" | "datetime-local" | "select" | "textarea" | "checkbox" | "email" | "password" | "url" | "file";
  options?: [string, string][];
};

export function Inputs({ fields }: { fields: Field[] }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {fields.map((f) => {
        if (f.type === "checkbox")
          return (
            <label key={f.name} className={`flex items-center gap-2 ${f.full ? "sm:col-span-2" : ""}`}>
              <input type="checkbox" name={f.name} defaultChecked={!!f.value} /> {f.label}
            </label>
          );
        const common = { name: f.name, required: f.required, defaultValue: f.value ?? "", className: "input" };
        const listId = f.list ? `list-${f.name}` : undefined;
        return (
          <label key={f.name} className={`field ${f.full || f.type === "textarea" ? "sm:col-span-2" : ""}`}>
            <span>{f.label}{f.required && " *"}</span>
            {f.type === "select" ? (
              <select {...common}>
                <option value="">—</option>
                {f.options?.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            ) : f.type === "textarea" ? (
              <textarea {...common} rows={3} />
            ) : f.type === "money" ? (
              <input {...common} inputMode="decimal" pattern="[0-9,]+(\.[0-9]{1,2})?" placeholder="₹ 0.00" />
            ) : f.type === "number" ? (
              <input {...common} type="number" step="any" />
            ) : f.type === "file" ? (
              <input name={f.name} type="file" accept={f.accept} required={f.required} className="input py-1" />
            ) : (
              <input {...common} type={f.type ?? "text"} list={listId} />
            )}
            {listId && <datalist id={listId}>{f.list!.map((v) => <option key={v} value={v} />)}</datalist>}
            {f.hint && <span className="font-normal">{f.hint}</span>}
          </label>
        );
      })}
    </div>
  );
}

export function Message({ state }: { state: State }) {
  return (
    <>
      {state.error && <p role="alert" className="rounded-md border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-red-700 dark:text-red-300">{state.error}</p>}
      {state.secret && (
        <div className="rounded-md border border-accent bg-accent-soft p-2.5">
          <p className="mb-1 font-medium">Copy this now. It will not be shown again.</p>
          <pre className="whitespace-pre-wrap break-all text-[12px] select-all">{state.secret}</pre>
        </div>
      )}
    </>
  );
}

type Hidden = Record<string, string | number | null | undefined>;
export function HiddenInputs({ action, hidden, state }: { action: string; hidden?: Hidden; state: State }) {
  const [key, setKey] = useState("");
  // A retry of the same submission reuses the key, so it cannot post twice. After a success the next one is new.
  useEffect(() => { if (!key || state.ok) setKey(crypto.randomUUID()); }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <input type="hidden" name="_action" value={action} />
      <input type="hidden" name="_key" value={key} />
      {Object.entries(hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v ?? ""} />)}
    </>
  );
}

/** Keeps what was typed when the server rejects a submission (React resets forms after actions). */
export function useKeptAction() {
  const [state, formAction, busy] = useActionState<State, FormData>(act, {});
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => formAction(data));
  };
  return { state, onSubmit, busy };
}

function DialogForm({ action, fields = [], hidden, submit, children, close }: any) {
  const { state, onSubmit, busy } = useKeptAction();
  useEffect(() => { if (state.ok && !state.secret) close(); }, [state, close]);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 p-4">
      <HiddenInputs action={action} hidden={hidden} state={state} />
      <Inputs fields={fields} />
      {children}
      <Message state={state} />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn" onClick={close}>{state.secret ? "Done" : "Cancel"}</button>
        {!state.secret && <button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : submit}</button>}
      </div>
    </form>
  );
}

const CloseModal = createContext<(() => void) | null>(null);

/** Server components pass ordinary children; only client components may pass a function. */
export function Modal({ label, title, className = "btn", wide, children }: { label: React.ReactNode; title: string; className?: string; wide?: boolean; children: React.ReactNode | ((close: () => void) => React.ReactNode) }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (open) ref.current?.showModal(); }, [open]);
  const [close] = useState(() => () => setOpen(false));
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>{label}</button>
      {open && (
        <dialog ref={ref} className={wide ? "wide" : ""} onClose={close}>
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <h3 className="font-semibold">{title}</h3>
            <button type="button" className="btn btn-sm" onClick={close} aria-label="Close">✕</button>
          </div>
          <CloseModal.Provider value={close}>
            <div className="text-left font-normal">{typeof children === "function" ? children(close) : children}</div>
          </CloseModal.Provider>
        </dialog>
      )}
    </>
  );
}

export function FormDialog({ label, title, action, fields, hidden, submit = "Save", className, wide, children }: {
  label: React.ReactNode; title: string; action: string; fields?: Field[]; hidden?: Hidden; submit?: string; className?: string; wide?: boolean; children?: React.ReactNode;
}) {
  return (
    <Modal label={label} title={title} className={className} wide={wide}>
      {(close) => <DialogForm {...{ action, fields, hidden, submit, children, close }} />}
    </Modal>
  );
}

/** A form that stays on the page, for custom layouts. */
export function ActionForm({ id, action, hidden, submit, children, className = "" }: { id?: string; action: string; hidden?: Hidden; submit: string; children: React.ReactNode; className?: string }) {
  const { state, onSubmit, busy } = useKeptAction();
  const closeModal = useContext(CloseModal);
  const form = useRef<HTMLFormElement>(null);
  // On success: close the surrounding dialog, or reload the fields with what the server now holds.
  useEffect(() => { if (state.ok && !state.secret) closeModal ? closeModal() : form.current?.reset(); }, [state, closeModal]);
  return (
    <form ref={form} id={id} onSubmit={onSubmit} className={`flex flex-col gap-3 ${className}`}>
      <HiddenInputs action={action} hidden={hidden} state={state} />
      {children}
      <Message state={state} />
      {state.ok && !state.secret && <p className="text-emerald-600 dark:text-emerald-400">{state.ok}</p>}
      <div><button className="btn btn-primary" disabled={busy}>{busy ? "Working…" : submit}</button></div>
    </form>
  );
}

/** One-click action, with an optional confirmation. */
export function ActionButton({ action, hidden, children, confirm, className = "btn", done }: { action: string; hidden?: Hidden; children: React.ReactNode; confirm?: string; className?: string; done?: boolean }) {
  const { state, onSubmit, busy } = useKeptAction();
  // `done`: the button is no longer needed, but the component stays so that its success message can be read.
  if (done) return state.ok ? <span role="status" className="self-center text-emerald-600 dark:text-emerald-400">{state.ok}</span> : null;
  return (
    <form className="inline-flex flex-col items-start" onSubmit={(e) => { if (confirm && !window.confirm(confirm)) return e.preventDefault(); onSubmit(e); }}>
      <HiddenInputs action={action} hidden={hidden} state={state} />
      <button className={className} disabled={busy}>{busy ? "…" : children}</button>
      {state.error && <span role="alert" className="max-w-64 whitespace-normal text-[11.5px] text-red-600">{state.error}</span>}
      {state.secret && <pre className="mt-1 max-w-80 whitespace-pre-wrap break-all rounded border border-accent p-1.5 text-[11.5px] select-all">{state.secret}</pre>}
    </form>
  );
}

/** Text search that updates the URL after a short pause. */
export function SearchBox({ placeholder = "Search…" }: { placeholder?: string }) {
  const router = useRouter();
  const [value, setValue] = useState<string | null>(null);
  useEffect(() => setValue(new URLSearchParams(location.search).get("q") ?? ""), []);
  useEffect(() => {
    if (value === null) return;
    const t = setTimeout(() => {
      const p = new URLSearchParams(location.search);
      if ((p.get("q") ?? "") === value) return;
      value ? p.set("q", value) : p.delete("q");
      p.delete("page");
      router.replace(`${location.pathname}?${p}`);
    }, 350);
    return () => clearTimeout(t);
  }, [value, router]);
  return <input className="input max-w-60" type="search" aria-label="Search" placeholder={placeholder} value={value ?? ""} onChange={(e) => setValue(e.target.value)} />;
}
