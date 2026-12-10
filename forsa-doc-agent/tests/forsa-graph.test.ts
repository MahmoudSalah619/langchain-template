import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { candidateKeys, normalizeKeyword } from "../lib/graph/forsa";

/**
 * normalizeKeyword must match normalize_keyword() in docs/chat/src.py exactly: Keyword.norm_key in Memgraph was
 * built with the Python one. Expected values below were produced by the Python function. (It was also checked
 * against all 1,634 workbook keywords when ported; redo that after changing either side.)
 */
describe("normalizeKeyword (parity with src.py)", () => {
  const cases: [string, string][] = [
    ["إزاي أدفع القسط؟", "ازاي ادفع القسط"],
    ["ٱلْقِسْطُ ١٢٣", "القسط 123"],
    ["مكتبة   الأسرة!!", "مكتبه الاسره"],
    ["Café ÉTÉ", "café été"],
    ["فرصةٌ ى", "فرصه ي"],
    ["What is Forsa?", "what is forsa"],
    ["16845", "16845"],
    ["5%", "5%"],
    ["ezay a3mel account?", "ezay a3mel account"],
  ];
  for (const [raw, key] of cases) it(JSON.stringify(raw), () => assert.equal(normalizeKeyword(raw), key));
});

describe("candidateKeys", () => {
  it("makes word n-grams, so multi-word keywords match inside a sentence", () => {
    const keys = candidateKeys("ازاي ادفع القسط بالفيزا؟");
    for (const k of ["ازاي", "ادفع القسط", "ازاي ادفع القسط بالفيزا"]) assert.ok(keys.includes(k), k);
  });
  it("also tries single Arabic words without a glued prefix", () => {
    const keys = candidateKeys("والرسوم بالفيزا");
    assert.ok(keys.includes("رسوم") && keys.includes("فيزا"));
  });
  it("normalizes like the index (alef, taa marbuta, Arabic-Indic digits)", () => {
    const keys = candidateKeys("أقرب نقطة تفعيل ١٦٨٤٥");
    assert.ok(keys.includes("اقرب نقطه تفعيل") && keys.includes("16845"));
  });
  it("ignores the brand name, which every question mentions", () => {
    assert.ok(!candidateKeys("What is Forsa? ما هي فرصة").some((k) => k === "forsa" || k === "فرصه"));
  });
  it("has nothing to look up in an empty message", () => assert.deepEqual(candidateKeys(" ?! "), []));
});
