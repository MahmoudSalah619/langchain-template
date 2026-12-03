"use client";

import { useEffect, useRef, useState } from "react";
import { AGENT } from "@/lib/agent/identity";
import { CHAT_LIMITS, LIMIT_REACHED_TEXT } from "@/lib/agent/limits";
import { MessageText } from "./message-text";
import { stripFakeReceipts, useChat } from "./use-chat";

/** The full-page chat. To embed the agent in another app instead, reuse useChat() with your own layout. */
export function Chat() {
  const [input, setInput] = useState("");
  const { messages, status, busy, send, stop, reset, turnsLeft } = useChat();
  const limitReached = turnsLeft === 0;
  // Shown once the reply has finished, so it never interrupts a streaming answer.
  const showLimitNotice = !busy && messages.length > 0 && turnsLeft <= CHAT_LIMITS.warnWhenTurnsLeft;
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  useEffect(() => inputRef.current?.focus(), []);

  const submit = (text = input) => {
    if (!text.trim() || busy || limitReached) return;
    send(text);
    setInput("");
  };

  return (
    <section aria-label={`Chat with ${AGENT.name}`} className="mx-auto flex h-dvh w-full max-w-3xl flex-col">
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent font-semibold text-white" aria-hidden>
          {AGENT.name[0]}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="font-semibold leading-tight">{AGENT.name}</h1>
          <p className="text-xs text-muted">{AGENT.owner}</p>
        </div>
        {messages.length > 0 && (
          <button onClick={reset} className="rounded-full px-3 py-1 text-xs text-muted hover:bg-surface hover:text-foreground">
            New chat
          </button>
        )}
      </header>

      <div ref={listRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-6 text-sm" aria-live="polite">
        {messages.length === 0 ? (
          <div className="pt-8">
            <p className="text-lg font-medium">{AGENT.greeting}</p>
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              {AGENT.suggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => submit(s)}
                  className="rounded-xl border border-line px-3 py-2.5 text-left transition-colors hover:border-foreground"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-foreground px-3.5 py-2.5 text-background">
                <p className="whitespace-pre-wrap break-words">{m.content}</p>
              </div>
            ) : m.content ? (
              <div
                key={m.id}
                className={`mr-auto max-w-[85%] rounded-2xl rounded-bl-md px-3.5 py-2.5 ${
                  m.error ? "bg-red-500/10 text-red-600" : m.denied ? "border border-line" : "bg-surface"
                }`}
              >
                <MessageText text={stripFakeReceipts(m.content)} />
                {m.receipts?.length ? (
                  <ul className="mt-2 space-y-1 border-t border-line pt-2">
                    {m.receipts.map((r, i) => (
                      <li key={i} className="flex items-center gap-1.5 text-xs text-emerald-600">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden>
                          <path d="m5 12 5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        {r}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null,
          )
        )}
        {status && (
          <p className="flex items-center gap-2 text-xs text-muted">
            <span className="flex gap-1" aria-hidden>
              {[0, 1, 2].map((i) => (
                <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted" style={{ animationDelay: `${i * 120}ms` }} />
              ))}
            </span>
            {status}
          </p>
        )}
        {showLimitNotice && (
          <div role="status" className="rounded-2xl border border-line px-3.5 py-3 text-xs text-muted">
            <p>
              {limitReached
                ? LIMIT_REACHED_TEXT
                : `This chat is getting long. You can send ${turnsLeft} more message${turnsLeft === 1 ? "" : "s"} here, so for anything new, start a new chat.`}
            </p>
            <button
              onClick={() => {
                reset();
                inputRef.current?.focus();
              }}
              className="mt-2 rounded-full border border-line px-3 py-1 font-medium text-foreground hover:border-foreground"
            >
              Start a new chat
            </button>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex items-end gap-2 border-t border-line p-3"
      >
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          maxLength={CHAT_LIMITS.maxMessageChars}
          disabled={limitReached}
          placeholder={limitReached ? "Start a new chat to keep going" : `Message ${AGENT.name}…`}
          aria-label="Message"
          className="input max-h-40 min-h-[44px] flex-1 resize-none py-2.5 disabled:cursor-not-allowed disabled:opacity-60"
        />
        {busy ? (
          <button type="button" onClick={stop} aria-label="Stop" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line hover:bg-surface">
            <span className="h-3 w-3 rounded-sm bg-foreground" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim() || limitReached}
            aria-label="Send"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-opacity disabled:opacity-30"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
              <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
      </form>
    </section>
  );
}
