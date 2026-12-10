"use client";

import { useEffect, useRef, useState } from "react";
import { SiteHeader } from "@/components/site-header";
import { AGENT, TOPICS, type ReplyLanguage } from "@/lib/agent/identity";
import { CHAT_LIMITS, LIMIT_REACHED_TEXT } from "@/lib/agent/limits";
import { MessageText, directionOf } from "./message-text";
import { stripFakeReceipts, useChat } from "./use-chat";

/** The page's own words, in both languages the header can switch between. Arabic texts need the PO's sign-off. */
const UI = {
  en: {
    name: AGENT.name,
    owner: AGENT.owner,
    newChat: "New chat",
    placeholder: `Message ${AGENT.name}…`,
    limitPlaceholder: "Start a new chat to keep going",
    limitReached: LIMIT_REACHED_TEXT,
    gettingLong: (n: number) =>
      `This chat is getting long. You can send ${n} more message${n === 1 ? "" : "s"} here, so for anything new, start a new chat.`,
    startNew: "Start a new chat",
    thinking: "Thinking…",
    message: "Message",
    send: "Send",
    stop: "Stop",
  },
  ar: {
    name: "مساعد فرصة",
    owner: "فرصة",
    newChat: "محادثة جديدة",
    placeholder: "اكتب رسالتك لمساعد فرصة…",
    limitPlaceholder: "ابدأ محادثة جديدة للمتابعة",
    limitReached: "وصلت هذه المحادثة إلى الحد الأقصى. ابدأ محادثة جديدة للمتابعة.",
    gettingLong: (n: number) => `أصبحت هذه المحادثة طويلة. يمكنك إرسال ${n} رسائل أخرى هنا، ولأي موضوع جديد ابدأ محادثة جديدة.`,
    startNew: "ابدأ محادثة جديدة",
    thinking: "جارٍ التفكير…",
    message: "الرسالة",
    send: "إرسال",
    stop: "إيقاف",
  },
} satisfies Record<ReplyLanguage, unknown>;

/** The full-page chat. To embed the agent in another app instead, reuse useChat() with your own layout. */
export function Chat() {
  const [input, setInput] = useState("");
  const { messages, status, busy, send, stop, reset, turnsLeft } = useChat();
  const limitReached = turnsLeft === 0;
  // Shown once the reply has finished, so it never interrupts a streaming answer.
  const showLimitNotice = !busy && messages.length > 0 && turnsLeft <= CHAT_LIMITS.warnWhenTurnsLeft;
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // The language chosen with the header buttons. The inline script in layout.tsx already set <html lang dir>
  // from the saved choice before paint; this reads it back once the page is interactive.
  const [lang, setLang] = useState<ReplyLanguage>("en");
  useEffect(() => setLang(document.documentElement.lang === "ar" ? "ar" : "en"), []);
  const changeLang = (next: ReplyLanguage) => {
    setLang(next);
    document.documentElement.lang = next;
    document.documentElement.dir = next === "ar" ? "rtl" : "ltr";
    try {
      localStorage.setItem("lang", next);
    } catch {}
    inputRef.current?.focus();
  };
  const t = UI[lang];

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  useEffect(() => inputRef.current?.focus(), []);

  const submit = (text = input) => {
    if (!text.trim() || busy || limitReached) return;
    send(text);
    setInput("");
  };

  const newChat = () => {
    reset();
    inputRef.current?.focus();
  };

  return (
    <>
      <SiteHeader lang={lang} onLangChange={changeLang} onNewChat={newChat} newChatLabel={t.newChat} canStartNew={messages.length > 0} />
      <div className="flex min-h-0 flex-1 flex-col px-3 py-3 sm:px-4 sm:py-6">
        <section
          aria-label={`Chat with ${AGENT.name}`}
          className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-[0_8px_30px_rgba(7,32,64,0.12)]"
        >
          <header className="flex items-center gap-3 border-b border-line px-4 py-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand font-semibold text-white" aria-hidden>
              {t.name[0]}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="font-semibold leading-tight text-foreground">{t.name}</h1>
              <p className="text-xs text-muted">{t.owner}</p>
            </div>
          </header>

          <div ref={listRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-6 text-sm" aria-live="polite">
            {messages.length === 0 ? (
              <div className="pt-8">
                <p className="text-xl font-semibold">{AGENT.greetings[lang]}</p>
                <div className="mt-6 grid gap-2 sm:grid-cols-2">
                  {TOPICS.map((topic) => topic[lang]).map((s) => (
                    <button
                      key={s}
                      onClick={() => submit(s)}
                      className="rounded-xl border border-line bg-surface/60 px-3 py-2.5 text-start transition-colors hover:border-brand hover:text-accent"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="ms-auto w-fit max-w-[85%] rounded-2xl rounded-ee-md bg-brand px-3.5 py-2.5 text-white">
                    <p dir={directionOf(m.content)} className="message-text whitespace-pre-wrap break-words text-start">
                      {m.content}
                    </p>
                  </div>
                ) : m.content ? (
                  <div
                    key={m.id}
                    className={`me-auto max-w-[85%] rounded-2xl rounded-es-md px-3.5 py-2.5 ${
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
                {status === UI.en.thinking ? t.thinking : status}
              </p>
            )}
            {showLimitNotice && (
              <div role="status" className="rounded-2xl border border-line px-3.5 py-3 text-xs text-muted">
                <p>
                  {limitReached ? t.limitReached : t.gettingLong(turnsLeft)}
                </p>
                <button
                  onClick={newChat}
                  className="mt-2 rounded-full border border-brand px-3 py-1 font-medium text-accent hover:bg-brand hover:text-white"
                >
                  {t.startNew}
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
              placeholder={limitReached ? t.limitPlaceholder : t.placeholder}
              aria-label={t.message}
              dir="auto"
              className="input max-h-40 min-h-[44px] flex-1 resize-none py-2.5 disabled:cursor-not-allowed disabled:opacity-60"
            />
            {busy ? (
              <button type="button" onClick={stop} aria-label={t.stop} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line hover:bg-surface">
                <span className="h-3 w-3 rounded-sm bg-foreground" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() || limitReached}
                aria-label={t.send}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-white transition-colors hover:bg-brand-hover disabled:opacity-30"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="rtl:-scale-x-100" aria-hidden>
                  <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
          </form>
        </section>
      </div>
    </>
  );
}
