# Jarvis

> Voice-activated AI assistant. Say "Hey Jarvis" and it does things.
> 100% local. 100% free. Zero signups required.

```
╔══════════════════════════════════════════════════════════════╗
║              ░░░  J A R V I S  ░░░                           ║
╠═══════════════════════════════╦══════════════════════════════╣
║  CONVERSATION                 ║  TOOL ACTIVITY               ║
║                               ║                              ║
║  You: open xcode              ║  ▶ open_app("Xcode")         ║
║  Jarvis: Opening Xcode...     ║    ✓ launched in 0.3s        ║
║                               ║                              ║
╠═══════════════════════════════╬══════════════════════════════╣
║  MEMORY                       ║  SYSTEM                      ║
║  user.md · projects.md        ║  ● Ollama (local)            ║
║  context.md · obsidian.md     ║  Model: llama3.2             ║
║                               ║  wake word: hey jarvis       ║
╚═══════════════════════════════╩══════════════════════════════╝
```

## Stack

| Component | Choice |
|-----------|--------|
| Wake word | OpenWakeWord (Python subprocess) — `hey_jarvis` model |
| STT | whisper.cpp — local, Apple Silicon optimized |
| LLM | Ollama → `llama3.2` (swap to Claude by setting `ANTHROPIC_API_KEY`) |
| TTS | macOS `say` (built-in), with kokoro-js as optional upgrade |
| TUI | Ink + React — same framework as Claude Code |
| Memory | `~/.jarvis/memory/*.md` — plain Markdown files |
| Obsidian | Direct vault file access |

## Prerequisites

```bash
# Local LLM
brew install ollama
ollama pull llama3.2
ollama serve   # keep running in a separate terminal

# Speech-to-text
brew install whisper-cpp

# Download the Whisper model
mkdir -p ~/.jarvis/models
cd ~/.jarvis/models && whisper-cli --download-model base.en
# If that fails, download manually:
# curl -L "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin" \
#      -o ~/.jarvis/models/ggml-base.en.bin

# Audio capture
brew install sox

# Wake word
pip3 install openwakeword pyaudio
python3 -c "from openwakeword.utils import download_models; download_models(['hey_jarvis'])"

# Node.js deps
npm install
```

## Running

```bash
npm run build

# Voice mode (full dashboard)
node dist/index.js --voice

# Text mode (no voice, for testing)
node dist/index.js --text "open safari"
```

## Using Claude instead of Ollama

Copy `.env.example` to `.env` and add your API key:

```bash
cp .env.example .env
# edit .env and set ANTHROPIC_API_KEY=sk-ant-...
```

Jarvis will automatically switch from Ollama to Claude on startup.

## Memory

Jarvis loads these files as its system prompt on every query:

```
~/.jarvis/memory/
  user.md        # Who you are, preferences, working style
  projects.md    # Active projects, paths, tech stacks
  context.md     # Recent session context, current focus
  obsidian.md    # Vault path, task format, note conventions
```

Edit any file directly — changes take effect on the next query.

## Tools

| Tool | What it does |
|------|-------------|
| `open_app` | Opens a macOS application |
| `search_web` | DuckDuckGo search (no API key needed) |
| `read_file` | Reads a file (sensitive paths gated) |
| `launch_claude_code` | Spawns a Claude Code session |
| `obsidian` | Reads/searches your Obsidian vault |

## Project Structure

```
src/
├── index.ts              # Entry point + CLI flags
├── agent-loop.ts         # Streaming agent loop
├── config.ts             # Ollama ↔ Anthropic switching
├── memory.ts             # Load/save ~/.jarvis/memory/*.md
├── tools/                # Tool implementations
├── voice/
│   ├── wake-word.ts      # OpenWakeWord subprocess
│   ├── stt.ts            # whisper-cli wrapper
│   ├── tts.ts            # say / kokoro-js
│   ├── audio.ts          # sox audio capture
│   └── daemon.ts         # Main voice loop
└── ui/
    ├── Dashboard.tsx     # 4-panel Ink layout
    ├── ConversationPanel.tsx
    ├── ToolActivityPanel.tsx
    ├── MemoryPanel.tsx
    └── StatusBar.tsx
```
