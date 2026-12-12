"""Storyboard contract: inert JSON, validated, never evaluated."""
import json, re

CAMERAS = {"push_in", "pull_out", "pan", "orbit", "static"}
SCENE_KEYS = ("subject", "action", "assets", "camera", "line")
MAX_SCENES, MIN_SCENES = 6, 3

class InvalidPlan(ValueError):
    pass

def parse_model_output(text):
    """Tolerant extraction of a JSON object from model text (fences, trailing text/commas)."""
    if not isinstance(text, str) or not text.strip():
        raise InvalidPlan("empty model output")
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise InvalidPlan("no JSON object found")
    raw = re.sub(r",\s*([}\]])", r"\1", m.group(0))
    try:
        return json.loads(raw)
    except json.JSONDecodeError as e:
        raise InvalidPlan(f"bad JSON: {e}")

ALIASES = {"scenes": ("scenes", "shots", "storyboard"), "line": ("line", "narration", "voiceover", "text"),
           "camera": ("camera", "camera_move"), "assets": ("assets", "layers", "objects")}

def _pick(d, key):
    for k in ALIASES.get(key, (key,)):
        if k in d:
            return d[k]
    return d.get(key)

def validate(plan):
    if not isinstance(plan, dict):
        raise InvalidPlan("plan is not an object")
    scenes = _pick(plan, "scenes")
    if not isinstance(scenes, list) or not (MIN_SCENES <= len(scenes) <= MAX_SCENES):
        raise InvalidPlan(f"need {MIN_SCENES}-{MAX_SCENES} scenes")
    out = []
    for i, s in enumerate(scenes):
        if not isinstance(s, dict):
            raise InvalidPlan(f"scene {i} not an object")
        line = _pick(s, "line")
        if not isinstance(line, str) or len(line.split()) < 4:
            raise InvalidPlan(f"scene {i} narration missing/too short")
        cam = str(_pick(s, "camera") or "push_in").lower()
        if cam not in CAMERAS:
            cam = "push_in"
        assets = _pick(s, "assets")
        if not isinstance(assets, list) or not assets:
            raise InvalidPlan(f"scene {i} has no moving assets")
        clean = []
        for a in assets[:8]:
            if isinstance(a, str):
                a = {"name": a, "motion": "slide"}
            if not isinstance(a, dict) or not a.get("name"):
                raise InvalidPlan(f"scene {i} bad asset")
            clean.append({"name": str(a["name"])[:40], "motion": str(a.get("motion", "slide"))[:20]})
        out.append({"subject": str(s.get("subject", ""))[:80], "action": str(s.get("action", ""))[:120],
                    "assets": clean, "camera": cam, "line": line.strip()[:300]})
    return {"title": str(plan.get("title", "Untitled"))[:80], "scenes": out}
