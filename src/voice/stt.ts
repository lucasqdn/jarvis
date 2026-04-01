import { execFile } from 'child_process'
import { unlink } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import { promisify } from 'util'
import { logger } from '../utils/logger.js'

const execFileAsync = promisify(execFile)

// Default model path — user can override via env var
const DEFAULT_MODEL = process.env['WHISPER_MODEL'] ?? join(homedir(), '.jarvis', 'models', 'ggml-base.en.bin')

/**
 * Transcribe an audio file using whisper.cpp.
 * Returns the transcribed text.
 */
export async function transcribe(audioPath: string): Promise<string> {
  const outputBase = audioPath.replace(/\.wav$/, '')

  try {
    await execFileAsync('whisper-cpp', [
      '-m', DEFAULT_MODEL,
      '-f', audioPath,
      '--output-txt',
      '--output-file', outputBase,
      '--language', 'en',
      '--no-timestamps',
    ], { timeout: 30_000 })

    // whisper.cpp writes <outputBase>.txt
    const { readFile } = await import('fs/promises')
    const text = await readFile(`${outputBase}.txt`, 'utf-8')

    // Cleanup output file
    await unlink(`${outputBase}.txt`).catch(() => {})

    return text.trim()
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)

    if (msg.includes('ENOENT') && msg.includes('whisper-cpp')) {
      throw new Error('whisper-cpp not installed. Install with: brew install whisper-cpp')
    }
    if (msg.includes('No such file') && msg.includes(DEFAULT_MODEL)) {
      throw new Error(
        `Whisper model not found at ${DEFAULT_MODEL}.\n` +
        'Download with: whisper-cpp --download-model base.en',
      )
    }

    logger.error({ audioPath, error: msg }, 'Transcription failed')
    throw new Error(`Transcription failed: ${msg}`)
  }
}
