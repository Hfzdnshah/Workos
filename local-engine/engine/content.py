"""Content Factory (Phase 8B) prompt + safety layer. Generation runs on local Ollama only."""
import json, re
from . import llm

LANGS = {"ms": "Bahasa Melayu (Malaysia, casual social-media tone)", "en": "English", "id": "Bahasa Indonesia"}
FRAMEWORKS = {"PAS": "Problem-Agitate-Solution", "AIDA": "Attention-Interest-Desire-Action",
              "story": "Storytelling (setup, conflict, resolution)", "curiosity": "Curiosity gap (tease, delay, payoff)"}
PLATFORMS = {"tiktok": "TikTok script (hook in first 2s, 15-45s, on-screen text cues)",
             "reels": "Instagram Reels script (hook, beats, CTA, caption)",
             "shorts": "YouTube Shorts script (hook, beats, loop ending, title)",
             "threads": "Threads multi-part post (3-6 numbered parts, each <500 chars)",
             "facebook": "Facebook post (short story + CTA)"}
DISCLOSURE = {"ms": "#iklan Pautan affiliate: saya mungkin menerima komisen jika anda membeli melalui pautan ini.",
              "en": "#ad Affiliate link: I may earn a commission if you buy through this link.",
              "id": "#iklan Tautan afiliasi: saya mungkin mendapat komisi jika Anda membeli lewat tautan ini."}


def build_prompt(req):
    prod = req.get("product") or {}
    facts = {k: v for k, v in prod.items() if v not in (None, "", [])}
    return (
        f"Write {PLATFORMS[req['platform']]} in {LANGS[req.get('lang', 'en')]}.\n"
        f"Mode: {req.get('mode', 'organic')}. Framework: {FRAMEWORKS[req.get('framework', 'AIDA')]}.\n"
        f"Brand voice: {json.dumps(req.get('brand_voice') or {}, ensure_ascii=False)}\n"
        f"Topic/angle: {req.get('topic', '')}\n"
        f"VERIFIED PRODUCT FACTS (the ONLY facts you may state): {json.dumps(facts, ensure_ascii=False)}\n"
        "STRICT RULES: never invent prices, discounts, reviews, ratings, stock, specs or testimonials. If a fact is not listed, "
        "do not mention it. No guaranteed-results claims. Do not add a disclosure line (the system adds it).\n"
        f"Give {req.get('hooks', 3)} alternative hooks first. Return JSON: "
        '{"hooks":[str],"body":str,"cta":str,"caption":str,"hashtags":[str]}')


_RISKY = re.compile(r"(RM|\$|USD|Rp)\s?\d|\d+\s?%\s?(off|diskaun|discount)|\b\d(\.\d)?\s?(stars?|bintang)\b|\b\d+[kK]?\+?\s?(reviews?|ulasan)\b", re.I)


def audit(text, product):
    """Flag price/discount/review claims that are not in the supplied product facts."""
    allowed = json.dumps(product or {}, ensure_ascii=False)
    return [m.group(0) for m in _RISKY.finditer(text) if m.group(0).strip() not in allowed]


def generate(req):
    out = llm.chat(build_prompt(req), req.get("model"), json_mode=True)
    blob = json.dumps(out, ensure_ascii=False)
    out["unverified_claims"] = audit(blob, req.get("product"))
    if req.get("mode") == "affiliate":
        out["disclosure"] = DISCLOSURE[req.get("lang", "en")]
    out["engine"] = "ollama (local)"
    return out
