# Real unit tests of the validator (no provider mocked, no network).
import sys, os; sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
import json, pytest
from engine import storyboard as s
good = json.load(open(os.path.join(os.path.dirname(__file__), "..", "pen_plan.json")))

def test_valid(): assert len(s.validate(good)["scenes"]) == 4
def test_fenced_trailing_comma():
    txt = "Sure!\n```json\n" + json.dumps(good).replace('"camera":"pan"', '"camera":"pan",') .replace(',"line"', ',"line"') + "\n```\nbye"
    assert s.validate(s.parse_model_output(txt))["title"]
def test_aliases():
    p = {"shots": [{"layers": ["gear"], "narration": "a b c d e f", "camera": "weird"}] * 3}
    assert s.validate(p)["scenes"][0]["camera"] == "push_in"
def test_empty_and_garbage():
    for bad in ("", "no json", "{bad"): 
        with pytest.raises(s.InvalidPlan): s.parse_model_output(bad)
def test_caption_only_rejected():
    p = {"scenes": [{"line": "words words words words", "assets": []}] * 3}
    with pytest.raises(s.InvalidPlan): s.validate(p)
def test_too_few(): 
    with pytest.raises(s.InvalidPlan): s.validate({"scenes": good["scenes"][:1]})
