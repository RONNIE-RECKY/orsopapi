import type { Candle, Timeframe } from "@orso/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { refreshAccount, useServices } from "../api/services";
import { haptic } from "../api/notify";
import { uid, useStore } from "./store";

const STAGE_TEXT = {
  analyzing: "Reading the chart…",
  thinking: "Thinking…",
  drawing: "Drawing on your chart…",
  writing: "Writing…",
} as const;

/** Sends chat turns to Quant with the bars currently on screen (live or replay). */
export function useQuant(symbol: string, timeframe: Timeframe, candles: Candle[], mode: "live" | "replay" = "live") {
  const { api } = useServices();
  const model = useStore((s) => s.settings.model);
  const pushChat = useStore((s) => s.pushChat);
  const patchChat = useStore((s) => s.patchChat);
  const addDrawing = useStore((s) => s.addDrawing);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController>(undefined);
  const candlesRef = useRef(candles);
  candlesRef.current = candles;

  useEffect(() => () => abort.current?.abort(), [symbol]);

  const send = useCallback(
    async (text: string) => {
      const question = text.trim();
      if (!question || busy) return;
      const bars = candlesRef.current.slice(-400);
      const history = (useStore.getState().chat[symbol] ?? [])
        .filter((m) => !m.error && m.text)
        .slice(-12)
        .map((m) => ({ role: m.role, content: m.text }));

      pushChat(symbol, { id: uid(), role: "user", text: question });
      const replyId = uid();
      pushChat(symbol, { id: replyId, role: "assistant", text: "", pending: true, status: STAGE_TEXT.analyzing });

      if (bars.length < 20) {
        patchChat(symbol, replyId, { pending: false, error: "Not enough chart data loaded yet." });
        return;
      }

      setBusy(true);
      void haptic("light");
      abort.current = new AbortController();
      try {
        await api.quant(
          { symbol, timeframe, model, mode, messages: [...history, { role: "user", content: question }], candles: bars },
          (e) => {
            switch (e.type) {
              case "status":
                patchChat(symbol, replyId, { status: STAGE_TEXT[e.stage] });
                break;
              case "text":
                patchChat(symbol, replyId, (m) => ({ text: m.text + e.delta, status: undefined }));
                break;
              case "drawings": {
                const groupId = addDrawing(symbol, e.annotations);
                patchChat(symbol, replyId, { groupId });
                void haptic("medium");
                break;
              }
              case "error":
                patchChat(symbol, replyId, { error: e.message });
                break;
              case "done":
                break;
            }
          },
          abort.current.signal,
        );
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          patchChat(symbol, replyId, { error: (e as Error).message || "Couldn't reach Quant.", upgrade: e instanceof ApiError && e.upgrade });
        }
      } finally {
        refreshAccount();
        patchChat(symbol, replyId, { pending: false, status: undefined });
        setBusy(false);
      }
    },
    [api, busy, symbol, timeframe, model, mode, pushChat, patchChat, addDrawing],
  );

  const stop = useCallback(() => abort.current?.abort(), []);
  return { send, stop, busy };
}
