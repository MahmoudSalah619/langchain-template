import type { ReplyLanguage } from "./identity";

/**
 * Language handling from US-CB-01, in code rather than left to the model:
 * - which language a customer message is in (English, Arabic, Franco-Arabic, other, or no words at all),
 * - which language the reply must be in (Franco-Arabic → Arabic script, undecided → Arabic),
 * - which script a reply is actually written in, for the reply guard and the evals.
 *
 * The rules are simple and explainable on purpose. They don't catch every case (French is read as English, a
 * word like "salam" is read as Franco-Arabic): the prompt covers what they miss. Keep tests/language.test.ts
 * in step when changing them, and add real customer messages to it (Notes & Open Questions #3).
 */

export type DetectedLanguage = "en" | "ar" | "franco" | "unsupported" | "unclear";

const ARABIC_LETTER = /(?=\p{L})\p{Script=Arabic}/u;
const LATIN_LETTER = /(?=\p{L})\p{Script=Latin}/u;
const ANY_LETTER = /\p{L}/u;

/** Digits used for Arabic sounds (2 ء, 3 ع, 5 خ, 6 ط, 7 ح, 8 غ/ق, 9 ص) next to a letter: a3mel, 7aga, el2a2sat. */
const FRANCO_DIGIT = /\p{L}[2356789]|[2356789]\p{L}/u;

/** Common Egyptian Franco-Arabic words. No English look-alikes ("men", "fe" are left out on purpose). */
const FRANCO_WORDS = new Set(
  (
    "ezay ezzay izay ezai ezzai eih eh eah leh leeh lih fein fen feen emta emtaa imta kam bkam bekam " +
    "ana enta enty enti ehna e7na howa hwa heya hya homma ento " +
    "msh mesh mish mosh mafeesh mafish fe2 aywa aiwa la2 lae " +
    "3ayez 3awez 3ayz 3ayza 3awza 3andi 3andy 3ala 3la 3an " +
    "momken mumkin momkn ya3ni yaany keda kda kdah delwa2ty dlw2ty bardo bardu tayeb tyb " +
    "el al w we wala walla bta3 beta3 bta3t beta3t 7aga 7aja 3shan 3ashan alshan " +
    "salam ahlan shokran shukran mesa sabah izayak ezayak izayek ezayek 3amel 3amla " +
    "a3mel a3ml ad2a ada2 adfa3 asadded asded el2est el2a2sat elfatora fatora " +
    "tafa3ol tfa3ol el7esab 7esab 7sab felos flos ma3lesh m3lsh"
  ).split(/\s+/),
);

/** Common English words. A message with more of these than Franco markers is English. */
const ENGLISH_WORDS = new Set(
  (
    "the a an is are was were be been am i you we they he she it my your our their me us them " +
    "what how when where why which who whom whose can could would should will shall do does did " +
    "have has had to of in on at for from with by about into over after before and or but not no yes " +
    "this that these those there here please thanks thank hi hello hey get pay paid need want know " +
    "if any some more most much many long time month months day days"
  ).split(/\s+/),
);

type WordScript = "ar" | "latin" | "other" | null;

function scriptOf(word: string): WordScript {
  let ar = 0;
  let latin = 0;
  let other = 0;
  for (const ch of word) {
    if (!ANY_LETTER.test(ch)) continue;
    if (ARABIC_LETTER.test(ch)) ar++;
    else if (LATIN_LETTER.test(ch)) latin++;
    else other++;
  }
  if (!ar && !latin && !other) return null;
  if (other > ar && other > latin) return "other";
  return ar >= latin ? "ar" : "latin";
}

const words = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    // URLs and emails say nothing about the language.
    .replace(/\bhttps?:\/\/\S+|\S+@\S+\.\S+/g, " ")
    .split(/[\s.,!?؟،;:()[\]{}"'«»<>/\\|*_~`+=-]+/u)
    .filter(Boolean);

/** Whether Latin-script words are Franco-Arabic rather than English. */
function looksFranco(latinWords: string[]): boolean {
  let franco = 0;
  let english = 0;
  for (const w of latinWords) {
    if (FRANCO_DIGIT.test(w) || FRANCO_WORDS.has(w)) franco++;
    else if (ENGLISH_WORDS.has(w)) english++;
  }
  return franco > 0 && franco >= english;
}

/** The letters of a word, without digits or marks. */
const lettersOf = (w: string) => [...w].filter((ch) => ANY_LETTER.test(ch)).join("");

/**
 * Words that carry no meaning on their own, in any script: a single letter ("g", "ا"), one letter repeated
 * ("gggg", "ههههه"), or a Latin string of 4+ letters with no vowel and no digit ("sdfgh"). Franco-Arabic words
 * without vowels are short ("msh") or have digits ("dlw2ty"), so they pass.
 */
function meaningless(word: string): boolean {
  const letters = lettersOf(word);
  if (letters.length <= 1) return true;
  if (new Set(letters).size === 1) return true;
  return /^[a-z]{4,}$/.test(word) && !/[aeiouy]/.test(word);
}

/**
 * The language of one customer message (US-CB-01 AC 2–7, 11, 12).
 *
 * "unclear" is AC 12: no meaningful text at all. Empty, only emojis, symbols or numbers, or only meaningless
 * words ("g", "gggg", "sdfgh"). That is different from out of scope, which is an understandable request that
 * isn't about Forsa ("write me a poem"). Gibberish these rules miss ("asdkj qwe") is caught by the scope guard,
 * which can answer UNCLEAR.
 */
export function detectLanguage(text: string): DetectedLanguage {
  const byScript = { ar: [] as string[], latin: [] as string[], other: [] as string[] };
  for (const w of words(text)) {
    const s = scriptOf(w);
    if (s) byScript[s].push(w);
  }
  const [ar, latin, other] = [byScript.ar.length, byScript.latin.length, byScript.other.length];
  if (!ar && !latin && !other) return "unclear";
  if ([...byScript.ar, ...byScript.latin, ...byScript.other].every(meaningless)) return "unclear";
  if (other > ar + latin) return "unsupported";
  // AC 7: the majority wins; a tie can't be decided, so Arabic (BR 18).
  if (ar >= latin) return "ar";
  return looksFranco(byScript.latin) ? "franco" : "en";
}

/** The reply language for a detected message language, or null when the message has none. */
export function replyLanguageOf(detected: DetectedLanguage): ReplyLanguage | null {
  if (detected === "en") return "en";
  if (detected === "ar" || detected === "franco") return "ar";
  return null;
}

/**
 * The language to reply in, given the customer's messages (oldest first). The latest message decides (BR 4, 8, 9).
 * A message with no language of its own (only emojis, or an unsupported language) is answered in the language of
 * the customer's previous message, then the app's language, then Arabic.
 */
export function replyLanguage(userTexts: string[], appLanguage?: ReplyLanguage): ReplyLanguage {
  for (let i = userTexts.length - 1; i >= 0; i--) {
    const lang = replyLanguageOf(detectLanguage(userTexts[i]));
    if (lang) return lang;
  }
  return appLanguage ?? "ar";
}

/**
 * The script a reply is mostly written in, by letters. Code, links and quoted app labels in parentheses
 * ("(Wallet)") are ignored, since Arabic answers keep those in English. Null when there are no letters.
 */
export function replyScript(reply: string): ReplyLanguage | null {
  const text = reply
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/\bhttps?:\/\/\S+/g, " ")
    .replace(/\([^()\n]*\)/g, " ");
  let ar = 0;
  let latin = 0;
  for (const ch of text) {
    if (ARABIC_LETTER.test(ch)) ar++;
    else if (LATIN_LETTER.test(ch)) latin++;
  }
  if (!ar && !latin) return null;
  return ar >= latin ? "ar" : "en";
}

export const LANGUAGE_NAMES: Record<ReplyLanguage, string> = { en: "English", ar: "Arabic (Arabic script)" };
