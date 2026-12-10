"""Load the chatbot workbook into the core Forsa knowledge graph.

Usage:
    python src.py --excel "Chatbot_Keywords (4).xlsx" --dry-run
    python src.py --excel "Chatbot_Keywords (4).xlsx"
    python src.py --excel "Chatbot_Keywords (4).xlsx" --reset

Environment: MEMGRAPH_URI, MEMGRAPH_USER, MEMGRAPH_PASSWORD, FORSA_EXCEL_PATH, INGEST_BATCH_SIZE

Design rules
  * Every edge is created with MATCH on both ends, never MERGE, so a typo can
    never create a stub node. Unresolvable references abort the run before any
    write happens.
  * `normalize_keyword()` is the single source of truth for matching. The chat
    service MUST run user messages through the same function.
"""

from __future__ import annotations

import argparse
import logging
import os
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path
from typing import Any

import pandas as pd

logger = logging.getLogger("forsa_memgraph_ingest")

MEMGRAPH_URI = os.getenv("MEMGRAPH_URI", "bolt://localhost:7687")
MEMGRAPH_USER = os.getenv("MEMGRAPH_USER", "")
MEMGRAPH_PASSWORD = os.getenv("MEMGRAPH_PASSWORD", "")
DEFAULT_EXCEL = os.getenv("FORSA_EXCEL_PATH", "Chatbot_Keywords (4).xlsx")
BATCH_SIZE = int(os.getenv("INGEST_BATCH_SIZE", "500"))

PLACEHOLDER_INTENT_ID = "NO_INTENT_YET"
GENERIC_KIOSK_INTENT_ID = "S2_Q5"  # NEAREST_LOCATION: Kiosk keywords with Detail == "generic"
UNMAPPED_SECTION_ID = 0

EXPECTED_SHEETS = {
    "Intents_Keywords", "Keyword_Index", "Answers", "Terminology",
    "Merchant_Sectors", "Locations", "Awareness", "Contacts",
}

# EDITORIAL MAPPING - NOT present in the workbook. Which intents each awareness
# message should be attached to. Review with the PO. Any AW id missing here
# aborts the run instead of silently defaulting to some intent.
AWARENESS_INTENT_LINKS: dict[str, list[str]] = {
    "AW01": ["S2_Q6"],
    "AW02": ["S2_Q1", "S2_Q2"],
    "AW03": ["S7_Q1"],
    "AW04": ["S2_Q1", "S2_Q2"],
    "AW05": ["S4_Q1", "S3_Q2"],
    "AW06": ["S3_Q2"],
    "AW07": ["S1_Q2"],
    "AW08": ["S1_Q1", "S8_Q1"],
    "AW09": ["S7_Q1"],
    "AW10": ["S2_Q6"],
    "AW11": ["S2_Q1"],
    "AW12": ["S3_Q1"],
    "AW13": ["S2_Q6", "S7_Q1"],
    "AW14": ["S4_Q1", "S4_Q2"],
    "AW15": ["S2_Q1", "S2_Q2"],
}


# ---------------------------------------------------------------------------
# Text helpers
# ---------------------------------------------------------------------------
_AR_DIACRITICS = re.compile(r"[\u0617-\u061A\u064B-\u0652\u0640]")  # harakat + tatweel
_AR_CHARS = re.compile(r"[\u0600-\u06FF]")
_LATIN_CHARS = re.compile(r"[A-Za-z]")
_ARABIC_INDIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
_TRAILING_PUNCT = re.compile(r"[\s?؟!.,،:;]+$")


def clean_str(val: Any) -> str | None:
    """Cell -> stripped string with collapsed whitespace, or None."""
    if val is None or (isinstance(val, float) and pd.isna(val)):
        return None
    text = re.sub(r"\s+", " ", str(val)).strip()
    return text if text and text.lower() != "nan" else None


def split_list(raw: Any) -> list[str]:
    text = clean_str(raw)
    if not text or text == "-":
        return []
    return [p.strip() for p in re.split(r"[,،]", text) if p.strip() and p.strip() != "-"]


def detect_script_lang(text: str, sheet_lang: str | None = None) -> str:
    """
    AR / EN / FRANCO / NEUTRAL, decided from the characters themselves.
    The workbook tags Latin tokens such as 'COD', 'OTP', '5%' as AR; trusting it
    would split one token into two Keyword nodes. A sheet tag of FRANCO is kept.
    """
    if (sheet_lang or "").upper() == "FRANCO":
        return "FRANCO"
    if _AR_CHARS.search(text):
        return "AR"
    if _LATIN_CHARS.search(text):
        return "EN"
    return "NEUTRAL"  # digits / symbols only: '3000', '5%', '16845'


def normalize_keyword(text: str) -> str:
    """
    Deterministic match key. Language-agnostic on purpose (one pass handles AR,
    EN, Franco and mixed text).
      NFKC, lowercase, Arabic-Indic digits -> ASCII, strip harakat/tatweel,
      alef variants -> ا, ى -> ي, ة -> ه, drop trailing ?/؟/!/., collapse spaces.
    Franco digit letters (3, 7, 2, 5, 9 ...) are deliberately left untouched:
    they are ambiguous and must be handled by the language-detection layer.
    """
    t = unicodedata.normalize("NFKC", text).lower().translate(_ARABIC_INDIC_DIGITS)
    t = _AR_DIACRITICS.sub("", t)
    t = re.sub(r"[إأآٱ]", "ا", t)
    t = t.replace("ى", "ي").replace("ة", "ه")
    t = re.sub(r"\s+", " ", t).strip()
    return _TRAILING_PUNCT.sub("", t)


def read_sheet(xls: pd.ExcelFile, name: str) -> pd.DataFrame:
    return pd.read_excel(xls, name, dtype=str)


# ---------------------------------------------------------------------------
# Workbook -> payload
# ---------------------------------------------------------------------------
def location_type(title_en: str) -> str:
    t = title_en.lower()
    for prefix, label in [
        ("booth", "Booth"), ("carrefour", "Carrefour"), ("drive finance", "Drive Finance Branch"),
        ("gb drive", "GB Drive Showroom"), ("service center", "Service Center"), ("merchant", "Merchant"),
    ]:
        if t.startswith(prefix):
            return label
    raise ValueError(f"Unknown location type for title: {title_en!r}")


def load_payload(excel_path: str) -> dict[str, Any]:
    path = Path(excel_path)
    if not path.exists():
        raise FileNotFoundError(f"Workbook not found: {path.resolve()}")
    xls = pd.ExcelFile(path, engine="openpyxl")
    missing = EXPECTED_SHEETS - set(xls.sheet_names)
    if missing:
        raise ValueError(f"Missing sheets: {sorted(missing)}")

    # --- Intents + Answers (strict 1:1) -----------------------------------
    df_qa = pd.merge(
        read_sheet(xls, "Intents_Keywords"),
        read_sheet(xls, "Answers")[["Intent ID", "Answer (EN)", "Answer (AR)"]],
        on="Intent ID", how="outer", validate="one_to_one", indicator=True,
    )
    if (df_qa["_merge"] != "both").any():
        bad = df_qa.loc[df_qa["_merge"] != "both", "Intent ID"].tolist()
        raise ValueError(f"Intent IDs present in only one of Intents_Keywords/Answers: {bad}")

    sections: dict[int, dict[str, Any]] = {}
    intents: list[dict[str, Any]] = []
    for _, r in df_qa.iterrows():
        sid = int(r["Section #"])
        sections[sid] = {"section_id": sid, "name_en": clean_str(r["Section (EN)"]),
                         "name_ar": clean_str(r["Section (AR)"])}
        iid = clean_str(r["Intent ID"])
        intents.append({
            "intent_id": iid, "intent_code": clean_str(r["Intent Code"]), "section_id": sid,
            "question_en": clean_str(r["Question (EN)"]), "question_ar": clean_str(r["Question (AR)"]),
            "answer_en": str(r["Answer (EN)"]).strip() if pd.notna(r["Answer (EN)"]) else None,
            "answer_ar": str(r["Answer (AR)"]).strip() if pd.notna(r["Answer (AR)"]) else None,
            "is_placeholder": False,
        })

    # Placeholder for terminology that has no Q&A yet (workbook Notes).
    sections[UNMAPPED_SECTION_ID] = {"section_id": UNMAPPED_SECTION_ID,
                                     "name_en": "Unmapped (no Q&A yet)", "name_ar": "غير مرتبط بسؤال بعد"}
    intents.append({
        "intent_id": PLACEHOLDER_INTENT_ID, "intent_code": PLACEHOLDER_INTENT_ID,
        "section_id": UNMAPPED_SECTION_ID, "question_en": None, "question_ar": None,
        "answer_en": None, "answer_ar": None, "is_placeholder": True,
    })

    # --- Terminology -------------------------------------------------------
    terminology = [{
        "term_en": clean_str(r["Terminology (EN)"]), "term_ar": clean_str(r["Terminology (AR)"]),
        "definition_en": clean_str(r["Definition (EN)"]), "definition_ar": clean_str(r["Definition (AR)"]),
        "customer_phrases_en": split_list(r["Customer Phrases (EN)"]),
        "customer_phrases_ar": split_list(r["Customer Phrases (AR)"]),
        "usage_scenario": clean_str(r["Usage Scenario"]),
        "mapped_intent_id": clean_str(r["Mapped Intent ID"]) or PLACEHOLDER_INTENT_ID,
    } for _, r in read_sheet(xls, "Terminology").iterrows()]

    # --- Merchant sectors (keywords live ONLY in Keyword nodes) ------------
    sectors = [{
        "sector_id": int(r["Sector ID"]), "name_en": clean_str(r["Sector (EN)"]),
        "name_ar": clean_str(r["Sector (AR)"]), "mapped_intent_id": "S8_Q3",
    } for _, r in read_sheet(xls, "Merchant_Sectors").iterrows()]

    # --- Locations ---------------------------------------------------------
    locations = []
    for _, r in read_sheet(xls, "Locations").iterrows():
        title_en = clean_str(r["Title (EN)"])
        locations.append({
            "kiosk_id": int(r["Kiosk ID"]), "location_type": location_type(title_en),
            "title_ar": clean_str(r["Title (AR)"]), "title_en": title_en,
            "city_ar": clean_str(r["City (AR)"]), "city_en": clean_str(r["City (EN) *"]),
            "area_ar": clean_str(r["Area (AR)"]),  # Kiosk 273 (Luxor) has none
            "address_ar": clean_str(r["Address (AR)"]), "address_en": clean_str(r["Address (EN)"]),
            "hours_ar": clean_str(r["Hours (AR)"]), "hours_en": clean_str(r["Hours (EN)"]),
            "lat": float(r["Lat"]), "lng": float(r["Lng"]),
            "google_maps_url": clean_str(r["Google Maps"]), "mapped_intent_id": GENERIC_KIOSK_INTENT_ID,
        })

    # --- Awareness ---------------------------------------------------------
    awareness = []
    for _, r in read_sheet(xls, "Awareness").iterrows():
        aid = clean_str(r["ID"])
        if aid not in AWARENESS_INTENT_LINKS:
            raise ValueError(f"No intent mapping defined in AWARENESS_INTENT_LINKS for {aid}")
        awareness.append({
            "awareness_id": aid, "topic": clean_str(r["Topic"]),
            "message_en": clean_str(r["Message (EN)"]), "message_ar": clean_str(r["Message (AR)"]),
            "risks_en": clean_str(r["Risks (EN)"]), "risks_ar": clean_str(r["Risks (AR)"]),
            "usage_scenario": clean_str(r["Usage Scenario"]),
            "related_intent_ids": AWARENESS_INTENT_LINKS[aid],
        })

    # --- Contacts ----------------------------------------------------------
    contacts = [{
        "hotline": clean_str(r["hotline"]), "address_ar": clean_str(r["ar"]),
        "address_en": clean_str(r["en"]), "address_franco": clean_str(r["franco"]),
        "support_email": clean_str(r["support_email"]), "website": clean_str(r["website"]),
        "mapped_intent_id": "S7_Q1",
    } for _, r in read_sheet(xls, "Contacts").iterrows()]

    keywords, keyword_edges = build_keyword_graph(
        read_sheet(xls, "Keyword_Index"), intents, terminology, sectors, locations, awareness, contacts)

    payload: dict[str, Any] = {
        "sections": sorted(sections.values(), key=lambda s: s["section_id"]),
        "intents": intents, "terminology": terminology, "sectors": sectors,
        "locations": locations, "awareness": awareness, "contacts": contacts,
        "keywords": keywords, "keyword_edges": keyword_edges,
    }
    verify_payload(payload)
    return payload


def build_keyword_graph(df_ki, intents, terminology, sectors, locations, awareness, contacts):
    """
    Keyword_Index -> (unique Keyword nodes, MATCHES edges grouped by target label).
    Targets are resolved here in Python so that a bad reference aborts the run
    instead of creating a stub node in the database.
    """
    intent_ids = {i["intent_id"] for i in intents}
    term_ids = {t["term_en"] for t in terminology}
    sector_by_name = {s["name_en"]: s["sector_id"] for s in sectors}
    kiosk_by_title = {l["title_en"]: l["kiosk_id"] for l in locations}
    award_ids = {a["awareness_id"] for a in awareness}
    hotlines = {c["hotline"] for c in contacts}
    if len(hotlines) != 1:
        raise ValueError(f"Expected exactly one hotline in Contacts, found {sorted(hotlines)}")
    hotline = next(iter(hotlines))

    nodes: dict[str, dict[str, Any]] = {}
    edges: dict[tuple[str, str, Any], dict[str, Any]] = {}
    errors: list[str] = []

    for n, r in enumerate(df_ki.itertuples(index=False), start=2):  # n = Excel row number
        raw = clean_str(r.Keyword)
        if not raw:
            continue
        source = clean_str(r.Source)
        detail = clean_str(r.Detail)
        intent_id = clean_str(r._2)  # "Intent ID"
        key = normalize_keyword(raw)
        if not key:
            errors.append(f"Keyword_Index row {n}: {raw!r} normalizes to empty")
            continue

        node = nodes.setdefault(key, {"norm_key": key, "lang": detect_script_lang(raw, clean_str(r.Lang)),
                                      "raw": raw, "variants": []})
        if raw not in node["variants"]:
            node["variants"].append(raw)

        if source == "Q&A":
            label, target = "Intent", intent_id
            ok = target in intent_ids
        elif source == "Terminology":
            label, target = "Terminology", detail
            ok = target in term_ids
        elif source == "Sector":
            label, target = "MerchantSector", sector_by_name.get(detail)
            ok = target is not None
        elif source == "Kiosk":
            if detail == "generic":  # applies to every kiosk -> the intent itself
                label, target, ok = "Intent", GENERIC_KIOSK_INTENT_ID, True
            else:
                label, target = "Location", kiosk_by_title.get(detail)
                ok = target is not None
        elif source == "Awareness":
            label, target = "AwarenessTopic", intent_id  # the AWxx id lives in "Intent ID"
            ok = target in award_ids
        elif source == "Contacts":
            label, target, ok = "ContactInfo", hotline, True
        else:
            errors.append(f"Keyword_Index row {n}: unknown Source {source!r}")
            continue
        if not ok:
            errors.append(f"Keyword_Index row {n}: cannot resolve {source} target {detail or intent_id!r} for {raw!r}")
            continue

        e = edges.setdefault((key, label, target), {"norm_key": key, "target": target, "label": label,
                                                    "sources": [], "variants": []})
        if source not in e["sources"]:
            e["sources"].append(source)
        if raw not in e["variants"]:
            e["variants"].append(raw)

    if errors:
        raise ValueError("Keyword_Index integrity errors:\n  " + "\n  ".join(errors[:25]) +
                         (f"\n  ... and {len(errors) - 25} more" if len(errors) > 25 else ""))

    by_label: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for e in edges.values():
        by_label[e["label"]].append(e)
    return list(nodes.values()), dict(by_label)


def verify_payload(p: dict[str, Any]) -> None:
    """Cross-reference checks that run before anything is written."""
    errs: list[str] = []
    intent_ids = {i["intent_id"] for i in p["intents"]}
    section_ids = {s["section_id"] for s in p["sections"]}

    for name, rows, key in [("Intent", p["intents"], "intent_id"), ("Terminology", p["terminology"], "term_en"),
                            ("MerchantSector", p["sectors"], "sector_id"), ("Location", p["locations"], "kiosk_id"),
                            ("Location title", p["locations"], "title_en"), ("Awareness", p["awareness"], "awareness_id")]:
        vals = [r[key] for r in rows]
        if len(vals) != len(set(vals)):
            errs.append(f"Duplicate {name} key values")
    errs += [f"Intent {i['intent_id']}: unknown section {i['section_id']}" for i in p["intents"]
             if i["section_id"] not in section_ids]
    for coll, key in [("terminology", "mapped_intent_id"), ("sectors", "mapped_intent_id"),
                      ("locations", "mapped_intent_id"), ("contacts", "mapped_intent_id")]:
        errs += [f"{coll}: unknown intent {r[key]}" for r in p[coll] if r[key] not in intent_ids]
    for a in p["awareness"]:
        errs += [f"Awareness {a['awareness_id']}: unknown intent {x}" for x in a["related_intent_ids"]
                 if x not in intent_ids]
    if errs:
        raise ValueError("Payload integrity errors:\n  " + "\n  ".join(errs))


# ---------------------------------------------------------------------------
# Cypher
# ---------------------------------------------------------------------------
# (label, key property) - every key is both unique and indexed, so the MATCH in
# the edge queries is an index lookup rather than a scan.
KEYS = [
    ("Section", "section_id"), ("Intent", "intent_id"), ("Terminology", "term_en"),
    ("MerchantSector", "sector_id"), ("Location", "kiosk_id"), ("AwarenessTopic", "awareness_id"),
    ("ContactInfo", "hotline"), ("Keyword", "norm_key"),
]
SCHEMA_QUERIES = (
    [f"CREATE CONSTRAINT ON (n:{l}) ASSERT n.{p} IS UNIQUE;" for l, p in KEYS]
    + ["CREATE INDEX ON :Intent(intent_code);", "CREATE INDEX ON :Keyword(lang);",
       "CREATE INDEX ON :Location(city_en);", "CREATE INDEX ON :Location(city_ar);"]
)

# Key property per target label (fixed whitelist -> safe to format into Cypher).
TARGET_KEY = {"Intent": "intent_id", "Terminology": "term_en", "MerchantSector": "sector_id",
              "Location": "kiosk_id", "AwarenessTopic": "awareness_id", "ContactInfo": "hotline"}


def chunked(items: list, size: int):
    for i in range(0, len(items), size):
        yield items[i:i + size]


def ingest(driver, p: dict[str, Any], reset: bool) -> None:
    def write(session, query: str, rows: list[dict[str, Any]], what: str) -> None:
        for batch in chunked(rows, BATCH_SIZE):
            session.execute_write(lambda tx, q=query, b=batch: tx.run(q, rows=b).consume())
        logger.info("%-34s %5d", what, len(rows))

    with driver.session() as s:
        if reset:
            logger.warning("--reset: deleting ALL nodes and relationships")
            s.run("MATCH (n) DETACH DELETE n").consume()

        for stmt in SCHEMA_QUERIES:
            try:
                s.run(stmt).consume()
            except Exception as exc:  # re-runs hit "already exists"
                if "already exists" not in str(exc).lower():
                    logger.warning("Schema statement skipped (%s): %s", stmt, exc)

        # ---- nodes --------------------------------------------------------
        write(s, "UNWIND $rows AS row MERGE (n:Section {section_id: row.section_id}) "
                 "SET n.name_en=row.name_en, n.name_ar=row.name_ar", p["sections"], "Section")
        write(s, """UNWIND $rows AS row MERGE (n:Intent {intent_id: row.intent_id})
                    SET n.intent_code=row.intent_code, n.question_en=row.question_en, n.question_ar=row.question_ar,
                        n.answer_en=row.answer_en, n.answer_ar=row.answer_ar,
                        n.is_placeholder=row.is_placeholder""",
              p["intents"], "Intent")
        write(s, """UNWIND $rows AS row MERGE (n:Terminology {term_en: row.term_en})
                    SET n.term_ar=row.term_ar, n.definition_en=row.definition_en, n.definition_ar=row.definition_ar,
                        n.customer_phrases_en=row.customer_phrases_en, n.customer_phrases_ar=row.customer_phrases_ar,
                        n.usage_scenario=row.usage_scenario""", p["terminology"], "Terminology")
        write(s, "UNWIND $rows AS row MERGE (n:MerchantSector {sector_id: row.sector_id}) "
                 "SET n.name_en=row.name_en, n.name_ar=row.name_ar", p["sectors"], "MerchantSector")
        write(s, """UNWIND $rows AS row MERGE (n:Location {kiosk_id: row.kiosk_id})
                    SET n.location_type=row.location_type, n.title_ar=row.title_ar, n.title_en=row.title_en,
                        n.city_ar=row.city_ar, n.city_en=row.city_en, n.area_ar=row.area_ar,
                        n.address_ar=row.address_ar, n.address_en=row.address_en, n.hours_ar=row.hours_ar,
                        n.hours_en=row.hours_en, n.lat=row.lat, n.lng=row.lng, n.google_maps_url=row.google_maps_url""",
              p["locations"], "Location")
        write(s, """UNWIND $rows AS row MERGE (n:AwarenessTopic {awareness_id: row.awareness_id})
                    SET n.topic=row.topic, n.message_en=row.message_en, n.message_ar=row.message_ar,
                        n.risks_en=row.risks_en, n.risks_ar=row.risks_ar, n.usage_scenario=row.usage_scenario""",
              p["awareness"], "AwarenessTopic")
        write(s, """UNWIND $rows AS row MERGE (n:ContactInfo {hotline: row.hotline})
                    SET n.address_ar=row.address_ar, n.address_en=row.address_en, n.address_franco=row.address_franco,
                        n.support_email=row.support_email, n.website=row.website""", p["contacts"], "ContactInfo")
        write(s, """UNWIND $rows AS row MERGE (n:Keyword {norm_key: row.norm_key})
                    SET n.lang=row.lang, n.raw=row.raw, n.variants=row.variants""", p["keywords"], "Keyword")

        # ---- edges (MATCH both ends, MERGE only the relationship) --------
        write(s, """UNWIND $rows AS row MATCH (i:Intent {intent_id: row.intent_id}) MATCH (s:Section {section_id: row.section_id})
                    MERGE (i)-[:BELONGS_TO_SECTION]->(s)""", p["intents"], "BELONGS_TO_SECTION")
        for coll, label, key in [("terminology", "Terminology", "term_en"), ("sectors", "MerchantSector", "sector_id"),
                                 ("locations", "Location", "kiosk_id"), ("contacts", "ContactInfo", "hotline")]:
            rel = "SUPPORTS_INTENT" if label == "MerchantSector" else "MAPS_TO_INTENT"
            write(s, f"UNWIND $rows AS row MATCH (a:{label} {{{key}: row.{key}}}) "
                     f"MATCH (i:Intent {{intent_id: row.mapped_intent_id}}) MERGE (a)-[:{rel}]->(i)",
                  p[coll], f"{label}-[{rel}]")
        aw_rows = [{"awareness_id": a["awareness_id"], "intent_id": i}
                   for a in p["awareness"] for i in a["related_intent_ids"]]
        write(s, """UNWIND $rows AS row MATCH (a:AwarenessTopic {awareness_id: row.awareness_id})
                    MATCH (i:Intent {intent_id: row.intent_id}) MERGE (a)-[:TRIGGERS_ON_INTENT]->(i)""",
              aw_rows, "TRIGGERS_ON_INTENT")

        for label, rows in p["keyword_edges"].items():
            key = TARGET_KEY[label]
            write(s, f"UNWIND $rows AS row MATCH (k:Keyword {{norm_key: row.norm_key}}) "
                     f"MATCH (t:{label} {{{key}: row.target}}) MERGE (k)-[r:MATCHES]->(t) "
                     f"SET r.sources=row.sources, r.variants=row.variants", rows, f"Keyword-[MATCHES]->{label}")

# ---------------------------------------------------------------------------
# Post-load validation
# ---------------------------------------------------------------------------
def expected_counts(p: dict[str, Any]) -> dict[str, int]:
    return {
        "Section": len(p["sections"]), "Intent": len(p["intents"]), "Terminology": len(p["terminology"]),
        "MerchantSector": len(p["sectors"]), "Location": len(p["locations"]),
        "AwarenessTopic": len(p["awareness"]), "ContactInfo": len(p["contacts"]),
        "Keyword": len(p["keywords"]),
    }


def validate_graph(driver, p: dict[str, Any]) -> None:
    problems: list[str] = []
    with driver.session() as s:
        actual = {r["label"]: r["c"] for r in s.run(
            "MATCH (n) RETURN labels(n)[0] AS label, count(n) AS c").data()}
        for label, exp in expected_counts(p).items():
            got = actual.get(label, 0)
            logger.info("  %-22s expected %5d  actual %5d", label, exp, got)
            if got != exp:
                problems.append(f"{label}: expected {exp}, found {got} (stub or missing nodes)")
        extra = set(actual) - set(expected_counts(p))
        if extra:
            problems.append(f"Unexpected labels: {sorted(extra)}")

        orphans = s.run("""MATCH (n) OPTIONAL MATCH (n)-[r]-() WITH n, count(r) AS d WHERE d = 0
                           RETURN labels(n)[0] AS label, count(n) AS c""").data()
        problems += [f"{o['c']} orphan {o['label']} node(s)" for o in orphans]

        no_answer = s.run("""MATCH (i:Intent) WHERE NOT i.is_placeholder AND (i.answer_en IS NULL OR i.answer_ar IS NULL)
                             RETURN i.intent_id AS id""").data()
        problems += [f"Intent {r['id']} has no EN/AR answer" for r in no_answer]

        no_kw = s.run("""MATCH (i:Intent) WHERE NOT i.is_placeholder AND NOT ()-[:MATCHES]->(i)
                         RETURN i.intent_id AS id""").data()
        problems += [f"Intent {r['id']} has no direct keywords" for r in no_kw]

    if problems:
        raise RuntimeError("Validation FAILED:\n  " + "\n  ".join(problems))
    logger.info("Validation PASSED: counts match, no orphans, all real intents answered and keyworded.")


# ---------------------------------------------------------------------------
def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--excel", default=DEFAULT_EXCEL)
    ap.add_argument("--dry-run", action="store_true", help="build + verify the payload, do not touch Memgraph")
    ap.add_argument("--reset", action="store_true", help="delete every node first (clean reload)")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)-7s | %(message)s", datefmt="%H:%M:%S")

    payload = load_payload(args.excel)
    n_edges = sum(len(v) for v in payload["keyword_edges"].values())
    logger.info("Payload OK: %s", {k: v for k, v in expected_counts(payload).items()})
    logger.info("Keyword edges: %d %s", n_edges, {k: len(v) for k, v in payload["keyword_edges"].items()})
    if args.dry_run:
        return 0

    from neo4j import GraphDatabase  # imported late so --dry-run needs no driver

    driver = GraphDatabase.driver(MEMGRAPH_URI, auth=(MEMGRAPH_USER, MEMGRAPH_PASSWORD) if MEMGRAPH_USER else None)
    try:
        driver.verify_connectivity()
        logger.info("Connected to %s", MEMGRAPH_URI)
        ingest(driver, payload, args.reset)
        validate_graph(driver, payload)
    finally:
        driver.close()
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, FileNotFoundError, RuntimeError) as exc:
        logger.error("%s", exc)
        sys.exit(1)