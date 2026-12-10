import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectLanguage, replyLanguage, replyScript } from "../lib/agent/language";
import { noticeText } from "../lib/agent/identity";

/** US-CB-01 language rules. Add real customer messages here as they come in (Notes & Open Questions #3). */
describe("detectLanguage", () => {
  const cases: [string, ReturnType<typeof detectLanguage>][] = [
    // AC 3: English
    ["What is Forsa?", "en"],
    ["How do I pay my installment with InstaPay?", "en"],
    ["Hi", "en"],
    ["Can I use my 5G phone to pay?", "en"],
    // AC 4: Arabic, including Egyptian Arabic and Arabic-Indic digits
    ["ما هي فرصة؟", "ar"],
    ["عايز أعرف أدفع القسط إزاي", "ar"],
    ["القسط ٢٠٠٠ جنيه", "ar"],
    // AC 5: Franco-Arabic
    ["ezay a3mel account?", "franco"],
    ["tab w law et2a5art fel daf3 eh elly hay7sal?", "franco"],
    ["momken asadded el masarif ezay?", "franco"],
    ["ahlan", "franco"],
    // AC 7: mixed, the majority wins; a tie is Arabic
    ["How can I pay my monthly قسط using Fawry?", "en"],
    ["إزاي أدفع القسط الشهري عن طريق Fawry؟", "ar"],
    ["Fawry فوري", "ar"],
    // AC 11: other scripts
    ["我怎样才能激活我的账户？", "unsupported"],
    ["Как активировать мой аккаунт?", "unsupported"],
    // AC 12: no words at all
    ["", "unclear"],
    ["   ", "unclear"],
    ["😊👍🙏", "unclear"],
    ["123456", "unclear"],
    ["??!!", "unclear"],
    ["https://forsa.com.eg", "unclear"],
    // AC 12 "any unclear message": only meaningless words. Not out of scope: there's no request at all.
    ["g", "unclear"],
    [" g ", "unclear"],
    ["g h k", "unclear"],
    ["ا", "unclear"],
    ["gggg", "unclear"],
    ["ههههههه", "unclear"],
    ["sdfghj", "unclear"],
    ["g?", "unclear"],
    // Short real messages are not unclear
    ["hi", "en"],
    ["ok", "en"],
    ["no", "en"],
    ["لا", "ar"],
    ["ايوه", "ar"],
    ["msh fahem", "franco"],
    ["thx", "en"],
    ["Is Forsa available in Aswan? g", "en"],
  ];
  for (const [text, want] of cases) it(`${JSON.stringify(text)} → ${want}`, () => assert.equal(detectLanguage(text), want));
});

describe("replyLanguage", () => {
  it("follows the latest message (BR 4, 8, 9)", () => {
    assert.equal(replyLanguage(["What is Forsa?", "طيب والرسوم؟"]), "ar");
    assert.equal(replyLanguage(["ما هي فرصة؟", "And the fees?"]), "en");
  });
  it("answers Franco-Arabic in Arabic (BR 7)", () => assert.equal(replyLanguage(["What is Forsa?", "ezay a3mel account?"]), "ar"));
  it("uses the previous message, then the app language, then Arabic for a message with no language", () => {
    assert.equal(replyLanguage(["What is Forsa?", "👍"]), "en");
    assert.equal(replyLanguage(["👍"], "en"), "en");
    assert.equal(replyLanguage(["👍"]), "ar");
    assert.equal(replyLanguage(["Как дела?"], "en"), "en");
  });
});

describe("replyScript", () => {
  it("reads the main script of a reply", () => {
    assert.equal(replyScript("You can pay through the Forsa app."), "en");
    assert.equal(replyScript("يمكنك السداد من خلال تطبيق فرصة."), "ar");
  });
  it("ignores app labels in parentheses, links and code in Arabic replies", () => {
    assert.equal(replyScript("افتح التطبيق ثم اختر (Wallet) ثم (Financial Dues) و[Forsa](https://forsa.com.eg)."), "ar");
  });
  it("reads Franco-Arabic as Latin script, so a Franco reply fails the Arabic check", () => {
    assert.equal(replyScript("momken tedfa3 men el app"), "en");
  });
  it("has no script for a reply without letters", () => assert.equal(replyScript("16845"), null));
});

describe("noticeText", () => {
  it("shows the title, subtitle and the eight topics in the reply language (AC 11, 12)", () => {
    const en = noticeText("unclear", "en");
    assert.match(en, /Message not clear/);
    assert.match(en, /8\. Shopping & Merchants/);
    assert.equal(replyScript(noticeText("unsupported", "ar")), "ar");
  });
  it("has no topic list for Chat unavailable (AC 13)", () => assert.doesNotMatch(noticeText("unavailable", "en"), /About Forsa/));
});
