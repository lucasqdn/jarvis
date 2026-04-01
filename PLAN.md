# Jarvis AI Agent — Implementation Plan

> Voice-activated AI assistant. Say "Hey Jarvis" and it does things.
> 100% local. 100% free. Zero signups required.

---

## Stack

| Component | Choice | Why |
|---|---|---|
| Wake word | OpenWakeWord (Python subprocess) | Pre-trained `hey_jarvis` model, fully local, no signup |
| STT | whisper.cpp | Local, Apple Silicon optimized, free |
| LLM | Ollama → `llama3.2` | Local, free, OpenAI-compatible API |
| TTS | `kokoro-js` (npm, ONNX) | Native Node.js, local, near-ElevenLabs quality, free |
| TUI | Ink + figlet | Same framework Claude Code uses, multi-panel dashboard |
| Memory | `~/.jarvis/memory/*.md` | Markdown files, split by domain |
| Obsidian | Direct vault file access | Vault at `~/Documents/Obsidian/Dashboard` |

**LLM is designed to swap**: set `ANTHROPIC_API_KEY` in `.env` and it switches from Ollama to Claude automatically.

---

## Prerequisites

Install these before running Jarvis:

```bash
# Local LLM
brew install ollama
ollama pull llama3.2

# Speech-to-text
brew install whisper-cpp

# Audio capture
brew install sox

# Wake word (requires Python)
pip3 install openwakeword

# Node.js (if not already)
brew install node
```

---

## Project Structure

```
jarvis/
├── PLAN.md                        # This file
├── package.json
├── tsconfig.json
├── .env.example                   # ANTHROPIC_API_KEY (optional, future use)
├── src/
│   ├── index.ts                   # Entry point + Ink TUI bootstrap
│   ├── agent-loop.ts              # AsyncGenerator agent loop (QueryEngine pattern)
│   ├── config.ts                  # Provider switching: Ollama ↔ Anthropic
│   ├── memory.ts                  # Load/save ~/.jarvis/memory/*.md
│   ├── tools/
│   │   ├── index.ts               # Tool registry + buildTool() helper
│   │   ├── OpenAppTool.ts         # open -a "AppName"
│   │   ├── SearchWebTool.ts       # DuckDuckGo (no API key)
│   │   ├── ReadFileTool.ts        # fs read, sensitive-path gating
│   │   ├── LaunchClaudeCodeTool.ts  # spawn claude subprocess
│   │   └── ObsidianTool.ts        # read/search vault, pull tasks
│   ├── voice/
│   │   ├── wake-word.ts           # OpenWakeWord Python subprocess listener
│   │   ├── stt.ts                 # whisper.cpp subprocess wrapper
│   │   ├── tts.ts                 # kokoro-js wrapper
│   │   └── audio.ts               # sox audio capture
│   ├── ui/
│   │   ├── Dashboard.tsx          # Main Ink layout
│   │   ├── ConversationPanel.tsx  # Live conversation feed
│   │   ├── ToolActivityPanel.tsx  # Tool calls in real time
│   │   ├── MemoryPanel.tsx        # Current memory state
│   │   └── StatusBar.tsx          # Model, mode, uptime
│   └── utils/
│       ├── logger.ts              # pino logger (no console.log)
│       └── retry.ts               # Exponential backoff (3 retries)
└── tests/
    ├── agent-loop.test.ts
    ├── tools/
    │   ├── OpenAppTool.test.ts
    │   ├── SearchWebTool.test.ts
    │   ├── ReadFileTool.test.ts
    │   └── ObsidianTool.test.ts
    └── voice/
        ├── stt.test.ts
        └── tts.test.ts
```

---

## Memory Layout

```
~/.jarvis/memory/
  ├── user.md        # Who you are, preferences, working style
  ├── projects.md    # Active projects, paths, tech stacks
  ├── context.md     # Recent session context, current focus
  └── obsidian.md    # Vault path, task format, note conventions
```

All files are loaded and concatenated as the system prompt prefix on every query. Each file is independently updatable so Jarvis doesn't rewrite everything on each save.

---

## Obsidian Integration

**Vault path:** `~/Documents/Obsidian/Dashboard`

**ObsidianTool capabilities:**
- Pull open tasks from any note or the full vault
- Search notes by keyword
- Read a specific note by name
- Create a new note
- Append to an existing note (e.g. daily note)

**Task format:** TBD — will auto-detect both plain `- [ ] task` and Tasks plugin format `- [ ] task 📅 2024-01-15` and return both.

---

## Agent Loop Pattern

Copied from Claude Code's `QueryEngine.ts`. Key design:

```
Immutable QueryParams (set once per query)
  messages, systemPrompt, tools, model

Mutable Cross-Iteration State (evolves each turn)
  messages[], toolResults, turnCount, retryCount

On transient API error → silent retry up to 3x (user never sees the blip)
On tool call → dispatch tool, inject result, continue loop
On text response → stream to TUI + TTS
```

---

## Tool Interface

Every Jarvis skill follows the same interface (copied from Claude Code's `buildTool()` pattern):

```typescript
buildTool({
  name: 'open_app',
  description: 'Opens a macOS application by name. Use when the user asks to open, launch, or start an app.',
  schema: z.object({ appName: z.string() }),
  dangerous: false,
  call: async ({ appName }) => { ... }
})
```

Claude reads the `description` to decide which tool to call. Write descriptions like you're training a model — because you are.

**Dangerous tools** (bash with destructive commands) require a terminal confirmation prompt before executing.

---

## TUI Layout (Tony Stark style)

```
╔══════════════════════════════════════════════════════════════╗
║  ░░░  J A R V I S  ░░░          llama3.2 · listening · 4:32 ║
╠═══════════════════════════════╦══════════════════════════════╣
║  CONVERSATION                 ║  TOOL ACTIVITY               ║
║                               ║                              ║
║  You: open xcode              ║  ▶ open_app("Xcode")         ║
║  Jarvis: Opening Xcode...     ║    ✓ launched in 0.3s        ║
║                               ║                              ║
║  You: pull my tasks           ║  ▶ obsidian_read_tasks()     ║
║  Jarvis: You have 3 open...   ║    ✓ 3 tasks found           ║
║                               ║                              ║
╠═══════════════════════════════╬══════════════════════════════╣
║  MEMORY                       ║  SYSTEM                      ║
║  user.md · projects.md        ║  Ollama: ✓ running           ║
║  context.md · obsidian.md     ║  whisper.cpp: ✓ ready        ║
║                               ║  kokoro: ✓ model loaded      ║
║  Focus: auth system rewrite   ║  wake word: ✓ listening      ║
╚═══════════════════════════════╩══════════════════════════════╝
```

---

## Phases

### Phase 1 — Foundation (build first, voice-free)
Text-in, text-out. Validate the agent loop works before adding voice complexity.

- [ ] Project setup (package.json, tsconfig.json, .env.example)
- [ ] Config (Ollama ↔ Anthropic provider switching)
- [ ] Agent loop (AsyncGenerator, streaming, 3x retry)
- [ ] Tool interface + registry (buildTool helper)
- [ ] Memory system (load/save ~/.jarvis/memory/*.md)
- [ ] CLI entry: `node dist/index.js --text "open safari"` (no voice yet)
- [ ] Tests: agent loop, memory (80%+ coverage)

### Phase 2 — Tools
- [ ] OpenAppTool (`open -a`)
- [ ] SearchWebTool (DuckDuckGo, no API key)
- [ ] ReadFileTool (with sensitive-path gating)
- [ ] LaunchClaudeCodeTool (spawn `claude` subprocess)
- [ ] ObsidianTool (vault at `~/Documents/Obsidian/Dashboard`)
- [ ] Tests: all tools (80%+ coverage)

### Phase 3 — Voice Layer
- [ ] Audio capture (sox)
- [ ] STT (whisper.cpp subprocess)
- [ ] TTS (kokoro-js)
- [ ] Wake word (OpenWakeWord Python subprocess, `hey_jarvis` model)
- [ ] Daemon loop: listen → transcribe → agent loop → speak → listen
- [ ] Tests: voice pipeline (75%+ coverage)

### Phase 4 — TUI Dashboard
- [ ] Ink dashboard layout (4-panel Tony Stark style)
- [ ] ConversationPanel (streaming text)
- [ ] ToolActivityPanel (live tool calls)
- [ ] MemoryPanel (loaded files)
- [ ] StatusBar (model, mode, uptime)

### Phase 5 — Polish
- [ ] pino logger throughout (no console.log)
- [ ] Retry utility (exponential backoff)
- [ ] Graceful shutdown (SIGINT/SIGTERM handlers)
- [ ] README with setup instructions
- [ ] Integration tests: full voice → tool → response flow

---

## Risks

| Risk | Severity | Mitigation |
|---|---|---|
| Bash tool command injection | Critical | Dangerous command blocklist, confirmation prompt before destructive ops |
| API key in git | Critical | .gitignore .env, validate at startup |
| whisper.cpp latency too high | Medium | Use `tiny` or `base` model; `base.en` is fast on Apple Silicon |
| OpenWakeWord false positives | Medium | Require phrase to include "jarvis"; low sensitivity setting |
| Ollama not running | Low | Check at startup, print clear error with `ollama serve` instruction |
| kokoro-js model download on first run | Low | ~350MB download; show progress, cache in ~/.jarvis/models/ |
| Obsidian vault path changes | Low | Store in obsidian.md memory file, ask user to update if not found |

---

## Open Questions

- [ ] Obsidian task format: plain `- [ ]` or Tasks plugin with emoji dates? (TBD)
- [ ] Web search: DuckDuckGo scraping or add a free API key later (SerpAPI free tier)?
- [ ] Should Jarvis confirm before reading files outside home directory?
- [ ] Voice language: English only or multilingual?

---

## Future Ideas (not in current scope)

- Calendar integration (Google Calendar API or Apple Calendar via AppleScript)
- iMessage / Slack sending
- Home automation (HomeKit via AppleScript)
- Per-project memory files (like CLAUDE.md) loaded when in a specific directory
- Swap LLM to Claude when Anthropic API key is added
- Electron wrapper for always-on-top mini dashboard
