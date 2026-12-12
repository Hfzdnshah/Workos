import sys, json, time
from engine import pipeline

if __name__ == "__main__":      # guard: render workers are spawned and re-import this module
    plan = json.load(open(sys.argv[1])); t = time.time()
    mp4, d = pipeline.run(plan, sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "video")
    print(mp4, [round(x, 2) for x in d], f"{time.time()-t:.1f}s")
