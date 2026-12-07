import { useEffect, useRef, useState } from "react";
import { useServices } from "../api/services";
import type { ModelRow } from "../api/client";
import { useStore } from "../state/store";
import { Icon } from "./Icon";

const FALLBACK: ModelRow[] = [
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", vendor: "Anthropic" },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", vendor: "Anthropic" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", vendor: "Anthropic" },
  { id: "claude-fable-5-2", name: "Claude Fable 5.2", vendor: "Anthropic" },
];

export function ModelPicker() {
  const { api } = useServices();
  const model = useStore((s) => s.settings.model);
  const update = useStore((s) => s.updateSettings);
  const [models, setModels] = useState<ModelRow[]>(FALLBACK);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api
      .models()
      .then((r) => {
        setModels(r.models);
        // Fall back to the plan's default if the saved model isn't in this package.
        const saved = r.models.find((m) => m.id === useStore.getState().settings.model);
        if (!saved || saved.allowed === false) update({ model: r.default });
      })
      .catch(() => {});
  }, [api, update]);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const current = models.find((m) => m.id === model) ?? models[0]!;
  return (
    <div className="model-picker" ref={ref}>
      <button className="model-btn" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open}>
        {current.name} <Icon name="chevron" size={14} />
      </button>
      {open && (
        <div className="model-menu" role="listbox">
          <div className="menu-title">Choose a model</div>
          {models.map((m) => (
            <button
              key={m.id}
              role="option"
              aria-selected={m.id === model}
              className={m.id === model ? "selected" : ""}
              onClick={() => {
                if (m.allowed === false) useStore.getState().setTab("plans");
                else update({ model: m.id });
                setOpen(false);
              }}
            >
              <span>{m.name}</span>
              <small>{m.allowed === false ? <><Icon name="lock" size={11} /> Upgrade</> : m.vendor}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
