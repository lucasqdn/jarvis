import { unlink } from 'fs/promises'
import { query } from '../agent-loop.js'
import { getProvider } from '../config.js'
import { loadMemory, saveMemoryFile } from '../memory.js'
import { tools } from '../tools/index.js'
import type { DaemonState, Message } from '../types.js'
import { logger } from '../utils/logger.js'
import { recordAudio } from './audio.js'
import { transcribe } from './stt.js'
import { speak } from './tts.js'
import { listenForWakeWord } from './wake-word.js'

export type { DaemonState }

function buildSystemPrompt(memory: string): string {
  return [
    'You are Jarvis, a voice-activated AI assistant running on the user\'s Mac.',
    'Keep responses concise — they will be spoken aloud.',
    'You have tools to open apps, search the web, read files, and interact with Obsidian.',
    memory ? `\n## User Context\n\n${memory}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export type DaemonEventHandler = {
  onWakeWord?: () => void
  onListening?: () => void
  onTranscript?: (text: string) => void
  onStream?: (text: string) => void
  onToolCall?: (toolName: string, success: boolean) => void
  onSpeaking?: () => void
  onIdle?: () => void
  onError?: (error: Error) => void
}

/**
 * Main voice daemon loop.
 * Runs forever: listen → transcribe → agent → speak → repeat.
 * Pass event handlers to integrate with TUI.
 */
export async function daemonLoop(handlers: DaemonEventHandler = {}): Promise<never> {
  const provider = getProvider()

  logger.info({ model: provider.model }, 'Jarvis voice daemon starting')

  for await (const _ of listenForWakeWord()) {
    handlers.onWakeWord?.()

    let audioPath: string | null = null

    try {
      // Record up to 15 seconds of audio
      handlers.onListening?.()
      logger.info('Recording...')
      audioPath = await recordAudio(15_000)

      // Transcribe
      logger.info('Transcribing...')
      const transcript = await transcribe(audioPath)

      if (!transcript.trim()) {
        logger.info('Empty transcript — skipping')
        handlers.onIdle?.()
        continue
      }

      handlers.onTranscript?.(transcript)
      logger.info({ transcript }, 'Transcribed')

      // Reload memory each turn (allows live updates)
      const memory = await loadMemory()
      const systemPrompt = buildSystemPrompt(memory)

      const messages: Message[] = [{ type: 'user', content: transcript }]
      let fullResponse = ''

      // Run agent loop
      for await (const event of query({
        messages,
        systemPrompt,
        tools,
        model: provider.model,
      })) {
        switch (event.type) {
          case 'stream':
            fullResponse += event.text
            handlers.onStream?.(event.text)
            break

          case 'tool_call':
            handlers.onToolCall?.(event.toolName, event.result.success)
            break

          case 'complete':
            break

          case 'error':
            logger.error({ message: event.message }, 'Agent error during voice turn')
            if (event.fatal) throw new Error(event.message)
            break
        }
      }

      // Speak the response
      if (fullResponse.trim()) {
        handlers.onSpeaking?.()
        await speak(fullResponse)
      }

      // Save context to memory
      await saveMemoryFile(
        'context.md',
        `# Current Context\n\nLast query: ${transcript}\nLast response: ${fullResponse.slice(0, 200)}\n`,
      ).catch((err: unknown) => logger.warn({ err }, 'Failed to save context'))
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      logger.error({ error: err.message }, 'Voice turn failed — continuing')
      handlers.onError?.(err)
    } finally {
      // Clean up audio file
      if (audioPath) {
        await unlink(audioPath).catch(() => {})
      }
      handlers.onIdle?.()
    }
  }

  // This line is unreachable but satisfies TypeScript's never return type
  throw new Error('Wake word generator ended unexpectedly')
}
