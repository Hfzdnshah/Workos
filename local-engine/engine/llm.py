import json, httpx
from . import config


def models():
    r = httpx.get(config.OLLAMA_URL + "/api/tags", timeout=3); r.raise_for_status()
    return [m["name"] for m in r.json().get("models", [])]


def chat(prompt, model=None, system=None, json_mode=False, timeout=300):
    """Local Ollama only. Raises if Ollama is down or the model is missing (no silent paid fallback)."""
    try: have = models()
    except httpx.HTTPError as e:
        raise RuntimeError(f"Ollama is not running at {config.OLLAMA_URL} (install from ollama.com, then `ollama serve` and `ollama pull llama3.2:3b`): {e or type(e).__name__}")
    if not have: raise RuntimeError("Ollama is running but has no models (ollama pull <model>)")
    model = model if model in have else have[0]
    body = {"model": model, "stream": False, "messages": ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": prompt}]}
    if json_mode: body["format"] = "json"
    r = httpx.post(config.OLLAMA_URL + "/api/chat", json=body, timeout=timeout); r.raise_for_status()
    txt = r.json()["message"]["content"]
    if not json_mode: return txt
    try: return json.loads(txt)
    except ValueError: raise RuntimeError("the local model did not return valid JSON; try again or pick a larger model")


def rerank_clips(cands, model=None):
    """Ask the local LLM for a title + reason per candidate. Returns the candidates annotated, or raises."""
    listing = "\n".join(f"[{i}] ({c['end'] - c['start']:.0f}s) {c['text'][:500]}" for i, c in enumerate(cands))
    out = chat('For each numbered transcript excerpt, return JSON {"clips":[{"i":int,"title":str,"reason":str,"llm_rank":int}]}. '
               "reason = one factual sentence on why it works as a short clip, based ONLY on the text. llm_rank 1=best.\n" + listing,
               model, json_mode=True)
    for item in out.get("clips", []):
        i = item.get("i")
        if isinstance(i, int) and 0 <= i < len(cands):
            cands[i]["title"] = str(item.get("title", ""))[:120]
            cands[i]["llm_reason"] = str(item.get("reason", ""))[:300]
            cands[i]["llm_rank"] = item.get("llm_rank")
    return cands
