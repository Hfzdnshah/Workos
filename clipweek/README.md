# ClipWeek: one long video → a week of posts (local, free)

A local tool modelled on PostMax: upload a long video, and it transcribes it, picks the best moments, cuts captioned vertical clips, drafts a post for each platform, and puts them on a calendar. Nothing goes out until you approve it.

## Run
**First time:** get the app, then start it.
```bash
git clone -b claude/sleepy-cannon-5ibplv https://github.com/hfzdnshah/workos.git
```
```bash
workos/clipweek/start.sh
```
**After that (Mac):** double-click `start.command` in the `clipweek` folder.

It installs what's missing (ffmpeg, Python packages) the first time, starts the app and opens your browser. Close the window to stop it.

## Optional settings (environment variables)
| Variable | Effect |
|---|---|
| `WHISPER_MODEL=small` | More accurate transcripts but slower (`tiny`, `base`, `small`, `medium`) |
| `OLLAMA_MODEL=llama3.1` | A free local AI picks the moments and writes the posts (needs [Ollama](https://ollama.com) running). Without it, simple rules do the job. |
| `ZERNIO_API_KEY=...` | Approved posts publish automatically at their time through Zernio. Without it, you're in **manual mode**: when a post is due, download the clip, copy the text and post it yourself. |

## Use Claude as the AI (free with your Claude plan)
With the app running:
```bash
claude mcp add clipweek -- "$PWD/.venv/bin/python" "$PWD/mcp_server.py"
```
Then ask Claude: *"Read the transcript of my latest video, cut the 7 best 30–45s moments, and draft a week of posts for X, LinkedIn and TikTok."* Claude only creates drafts. You approve them in the calendar.

## Flow
Videos (upload) → Clips (trim, caption style: highlight/box/normal/none, 9:16 / 1:1 / 16:9) → Draft posts → Calendar (drag to reschedule, approve) → publish.

## Limits (be honest with yourself)
- Moment picking without an AI is a rough guess (hook words, questions, numbers, loudness). Use Ollama or Claude through MCP for real picks.
- The 9:16 crop is a centre crop with no face tracking, so a speaker off-centre in a wide shot can get cut off. Fix it with the 1:1 or 16:9 option.
- Automatic publishing needs a Zernio account (paid service). Everything else is free and stays on your computer.
