# ClipWeek cheatsheet

## Setup (once)
```bash
brew install ffmpeg
git clone -b claude/sleepy-cannon-5ibplv https://github.com/hfzdnshah/workos.git
cd workos/clipweek && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
```

## Start (every time)
```bash
cd workos/clipweek && .venv/bin/python app.py
```
Open http://localhost:8787. Keep the terminal open; closing it stops the app.

## Flow
**Videos → Clips → Draft posts → Calendar → Approve → Post**

| Tab | Do |
|---|---|
| **Videos** | Drag in a long video and wait for `ready`. The **Find again** button re-picks clips. |
| **Clips** | Click a card to watch it. Fix start/end, pick caption style and shape, then **Save**. Tick platforms, then **Draft posts**. |
| **Calendar** | Drag to move a post. Click to edit. **Approve**, or **Approve all drafts this week**. |
| **Compose** | Your own photo, video or text: write once, fix each platform's version. |

## Caption styles
| Style | Look |
|---|---|
| `highlight` | Word lights up yellow (default) |
| `box` | White text on a black box |
| `normal` | White text with an outline |
| `none` | No captions |

## Shapes
| Shape | Use |
|---|---|
| `9:16` | TikTok, Reels, Shorts |
| `1:1` | Feed, or when the speaker is off-centre |
| `16:9` | YouTube, LinkedIn, X |

## Platform limits
| Platform | Characters | Needs video | Title |
|---|---|---|---|
| X | 280 | no | no |
| Threads | 500 | no | no |
| LinkedIn | 3,000 | no | no |
| Instagram | 2,200 | **yes** | no |
| TikTok | 2,200 | **yes** | no |
| YouTube Shorts | 5,000 | **yes** | **yes**, max 100 |
| Facebook | 63,206 | no | no |

Red warning = you can't approve. Fix it first.

## Post status
`draft` (grey) → `scheduled` (blue, approved) → `published` (green). `failed` (red) = check the error.

## Posting
- **Manual (free):** when a post is due, **Download clip**, then **Copy text**, post it yourself, then **Mark as posted**.
- **Automatic:** start the app with your Zernio key and approved posts go out on time.
```bash
ZERNIO_API_KEY=your_key .venv/bin/python app.py
```

## Better clip picks
**Claude (free with your Claude plan).** Run this once, inside the `clipweek` folder, with the app running:
```bash
claude mcp add clipweek -- "$PWD/.venv/bin/python" "$PWD/mcp_server.py"
```
Then ask Claude:
> Read the transcript of my latest video. Cut the 7 best moments, 30–45s each. Draft a week of posts for TikTok, Instagram and LinkedIn.

**Ollama (free, local AI).** Needs Ollama installed and running:
```bash
OLLAMA_MODEL=llama3.1 .venv/bin/python app.py
```

**More accurate transcripts** (slower):
```bash
WHISPER_MODEL=small .venv/bin/python app.py
```

## Fixes
| Problem | Fix |
|---|---|
| Page won't open | The app isn't running. Do **Start**. |
| No captions | Transcription failed. Read the error on the video card. |
| Speaker cut off | Switch to the `1:1` shape. |
| Clip starts mid-word | Change start/end in Clips, then Save. |
| Bad clip picks | Use Claude or Ollama (above), or **Find again**. |
| Video says "Interrupted" | The app restarted mid-job. Press **Find again**. |

## Rule
Start with one 10-minute video, 3 clips and 1 platform. If it's good, scale up.
