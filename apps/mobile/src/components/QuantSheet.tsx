import type { TradePlan } from "@orso/core";
import { useEffect, useRef, useState } from "react";
import { useStore, type ChatMessage } from "../state/store";
import { Icon } from "./Icon";
import { ModelPicker } from "./ModelPicker";
import { RichText } from "./RichText";
import { TradePlanCard } from "./TradePlanCard";

const SUGGESTIONS = [
  { label: "Analyze & draw", prompt: "Analyze my chart and draw a trade idea" },
  { label: "Key liquidity", prompt: "Mark the key buy-side and sell-side liquidity levels" },
  { label: "Market structure", prompt: "What's the current market structure? Mark the BOS/CHoCH and open FVGs" },
  { label: "Explain this move", prompt: "Explain the last big move on this chart" },
];

function greeting(name: string): string {
  const h = new Date().getHours();
  const part = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return name ? `${part}, ${name}` : part;
}

export interface QuantSheetProps {
  symbol: string;
  timeframe: string;
  precision: number;
  busy: boolean;
  onSend(text: string): void;
  onStop(): void;
  onClose(): void;
  onUsePlan(plan: TradePlan): void;
  mode: "sheet" | "full";
}

export function QuantSheet(p: QuantSheetProps) {
  const messages = useStore((s) => s.chat[p.symbol]) ?? [];
  const drawings = useStore((s) => s.drawings[p.symbol]) ?? [];
  const name = useStore((s) => s.settings.displayName);
  const resetChat = useStore((s) => s.resetChat);
  const [text, setText] = useState("");
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  const submit = (value = text) => {
    if (!value.trim() || p.busy) return;
    p.onSend(value);
    setText("");
  };

  const planFor = (m: ChatMessage) => drawings.find((g) => g.id === m.groupId)?.annotations.trade_plan ?? null;

  return (
    <section className={`quant-sheet ${p.mode}`} aria-label="Quant chat">
      <header className="sheet-head">
        <span className="grabber" aria-hidden="true" />
        <span className="sheet-title">{messages.length ? `${p.symbol} · ${p.timeframe}` : "New chat"}</span>
        <div className="sheet-actions">
          <button className="icon-btn" aria-label="New chat" onClick={() => resetChat(p.symbol)} disabled={p.busy}>
            <Icon name="edit" size={18} />
          </button>
          {p.mode === "sheet" && (
            <button className="icon-btn" aria-label="Close" onClick={p.onClose}>
              <Icon name="close" size={18} />
            </button>
          )}
        </div>
      </header>

      <div className="sheet-body" ref={scroller}>
        {messages.length === 0 ? (
          <div className="welcome">
            <div className="logo-mark" aria-hidden="true">
              <Icon name="spark" size={26} />
            </div>
            <h2>{greeting(name)}</h2>
            <p className="muted">Ask about {p.symbol}. Quant reads the bars on your screen and can draw on the chart.</p>
            <div className="chips">
              {SUGGESTIONS.map((s) => (
                <button key={s.label} className="chip" onClick={() => submit(s.prompt)}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => {
            const plan = m.role === "assistant" ? planFor(m) : null;
            return (
              <div key={m.id} className={`msg ${m.role}`}>
                {m.role === "user" ? (
                  <div className="bubble">{m.text}</div>
                ) : (
                  <div className="answer">
                    {m.status && (
                      <div className="status">
                        <span className="dot-pulse" /> {m.status}
                      </div>
                    )}
                    {m.text && <RichText text={m.text} />}
                    {plan && <TradePlanCard plan={plan} precision={p.precision} onUse={() => p.onUsePlan(plan)} />}
                    {m.groupId && !plan && <div className="drew">Drawn on chart</div>}
                    {m.error && (
                      <div className="error">
                        {m.error}
                        {m.upgrade && (
                          <button className="btn primary small upgrade-btn" onClick={() => useStore.getState().setTab("plans")}>See packages</button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <textarea
          value={text}
          rows={1}
          placeholder="Ask anything"
          aria-label="Message Quant"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="composer-row">
          <ModelPicker />
          {p.busy ? (
            <button type="button" className="send stop" onClick={p.onStop} aria-label="Stop">
              <Icon name="pause" size={16} />
            </button>
          ) : (
            <button type="submit" className="send" disabled={!text.trim()} aria-label="Send">
              <Icon name="send" size={16} />
            </button>
          )}
        </div>
        <p className="disclaimer">AI analysis can be wrong. Not financial advice.</p>
      </form>
    </section>
  );
}
