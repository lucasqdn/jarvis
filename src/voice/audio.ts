import { spawn } from 'child_process'
import { tmpdir } from 'os'
import { join } from 'path'
import { logger } from '../utils/logger.js'

/**
 * Record audio from the default microphone using sox.
 * Returns the path to the recorded WAV file.
 */
export async function recordAudio(durationMs: number): Promise<string> {
  const outputPath = join(tmpdir(), `jarvis-${Date.now()}.wav`)

  return new Promise((resolve, reject) => {
    // sox -d: default input device
    // rate 16000: 16kHz (required by whisper.cpp)
    // channels 1: mono
    // trim 0 <duration>: record for duration seconds
    const durationSec = (durationMs / 1000).toFixed(1)
    const child = spawn('sox', ['-d', '-r', '16000', '-c', '1', outputPath, 'trim', '0', durationSec], {
      stdio: ['ignore', 'ignore', 'pipe'],
    })

    let stderr = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })

    child.on('error', (error) => {
      if (error.message.includes('ENOENT')) {
        reject(new Error('sox not installed. Install with: brew install sox'))
      } else {
        reject(new Error(`Audio capture failed: ${error.message}`))
      }
    })

    child.on('close', (code) => {
      if (code !== 0 && code !== null) {
        logger.warn({ code, stderr }, 'sox exited with non-zero code')
      }
      resolve(outputPath)
    })
  })
}

/**
 * Generate a temp WAV path (for tests / external use).
 */
export function tempWavPath(): string {
  return join(tmpdir(), `jarvis-${Date.now()}.wav`)
}
