import os, shutil, pytest
from engine import render, captions, speech
from engine import storyboard

HERE = os.path.dirname(__file__)
import json
PEN = storyboard.validate(json.load(open(os.path.join(HERE, "..", "pen_plan.json"))))
GENERIC = storyboard.validate({"scenes": [{"subject": "Orbit", "action": "x", "assets": [{"name": "planet", "motion": "spin"}, "moon"],
                                           "camera": "orbit", "line": "A moon circles the planet slowly"}] * 3})

def test_pen_cutaway_chosen_only_for_pen_asset_names():
    assert render.is_pen_plan(PEN) is True
    assert render.is_pen_plan(GENERIC) is False

def test_pen_and_generic_frames_render_full_size():
    for plan, fn in ((PEN, render.frame_pen), (GENERIC, render.frame_generic)):
        sc = plan["scenes"][0]; words = sc["line"].split()
        timed = [(w, i * 0.3, i * 0.3 + 0.3) for i, w in enumerate(words)]
        img = fn(sc, 1.0, 4.0, 1.0, 0, 3, timed, words)
        assert img.size == (1080, 1920)
        # frames must differ over time (mechanism moves)
        img2 = fn(sc, 2.0, 4.0, 2.0, 0, 3, timed, words)
        assert img.tobytes() != img2.tobytes()

def test_pen_state_press_sequence():
    p0, r0, rot0 = render.pen_state(0.05); p1, r1, rot1 = render.pen_state(0.28); p2, r2, rot2 = render.pen_state(0.5)
    assert (p0, r0) == (0, 0) and p1 == 1 and r1 == 1 and rot1 > 0.7 and render.pen_state(0.35)[2] == 1    # press: plunger down, refill/tip out, cam notch
    assert p2 < 0.5 and r2 > 0.7                                          # latched: plunger back up, tip stays out
    assert render.pen_state(1.0)[1] == 0                                  # second click retracts

@pytest.mark.skipif(not speech.available(), reason="needs espeak-ng")
def test_word_times_follow_measured_audio(tmp_path):
    line = "Every time you click a pen, a tiny machine wakes up inside it."
    w = str(tmp_path / "s.wav"); dur = speech.synth(line, w)
    segs, total = captions.speech_segments(w)
    t = captions.word_times(line, w)
    assert [x[0] for x in t] == line.split()
    assert all(a <= b for _, a, b in t) and all(t[i][2] <= t[i + 1][1] + 1e-6 for i in range(len(t) - 1))
    assert abs(t[0][1] - segs[0][0]) < 0.02 and abs(t[-1][2] - segs[-1][1]) < 0.02   # pinned to measured speech span
    assert t[-1][2] <= dur + 1e-6
    if len(segs) == 2:                                                     # comma pause lands between "pen," and "a"
        assert t[5][2] <= segs[0][1] + 1e-6 and t[6][1] >= segs[1][0] - 1e-6
