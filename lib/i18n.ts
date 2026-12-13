/**
 * The chat page's own text in English and Arabic (the navbar's EN / عربي button switches between them).
 * The agent's greeting and suggestions, in both languages, come from identity.ts.
 * Text that comes from the server (status lines, receipts, errors) stays in whatever language the server sends.
 */
export type Lang = "en" | "ar";

const arCount = (n: number) => (n === 1 ? "رسالة واحدة" : n === 2 ? "رسالتين" : `${n} رسائل`);

export const STRINGS = {
  en: {
    newChat: "New chat",
    startNewChat: "Start a new chat",
    messageLabel: "Message",
    placeholder: (name: string) => `Message ${name}…`,
    placeholderLimit: "Start a new chat to keep going",
    thinking: "Thinking…",
    send: "Send",
    stop: "Stop",
    language: "Language",
    toDark: "Switch to dark mode",
    toLight: "Switch to light mode",
    chatWith: (name: string) => `Chat with ${name}`,
    limitReached: "This chat has reached its length limit. Start a new chat to keep going.",
    limitNear: (n: number) =>
      `This chat is getting long. You can send ${n} more message${n === 1 ? "" : "s"} here, so for anything new, start a new chat.`,
    switched: (theme: "light" | "dark") => `Switched to ${theme} mode`,
  },
  ar: {
    newChat: "محادثة جديدة",
    startNewChat: "ابدأ محادثة جديدة",
    messageLabel: "الرسالة",
    placeholder: (name: string) => `اكتب رسالة إلى ${name}…`,
    placeholderLimit: "ابدأ محادثة جديدة للمتابعة",
    thinking: "جارٍ التفكير…",
    send: "إرسال",
    stop: "إيقاف",
    language: "اللغة",
    toDark: "التبديل إلى الوضع الداكن",
    toLight: "التبديل إلى الوضع الفاتح",
    chatWith: (name: string) => `محادثة مع ${name}`,
    limitReached: "وصلت هذه المحادثة إلى الحد الأقصى لطولها. ابدأ محادثة جديدة للمتابعة.",
    limitNear: (n: number) => `أصبحت هذه المحادثة طويلة. يمكنك إرسال ${arCount(n)} أخرى هنا، وللموضوعات الجديدة ابدأ محادثة جديدة.`,
    switched: (theme: "light" | "dark") => `تم التبديل إلى الوضع ${theme === "dark" ? "الداكن" : "الفاتح"}`,
  },
} as const;
