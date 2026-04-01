import { execFile } from 'child_process'
import { unlink, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { promisify } from 'util'
import { logger } from '../utils/logger.js'

const execFileAsync = promisify(execFile)

type KokoroInstance = {
  generate: (text: string, options?: { voice?: string }) => Promise<{ audio: Float32Array; sampleRate: number }>
}

let kokoroInstance: KokoroInstance | null = null

async function getKokoro(): Promise<KokoroInstance> {
  if (kokoroInstance) return kokoroInstance

  logger.info('Loading Kokoro TTS model (first run may download ~350MB)...')
  try {
    // Dynamic import so tests can mock it
    const { KokoroTTS } = await import('kokoro-js')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    kokoroInstance = await (KokoroTTS as any).from_pretrained('onnx-community/Kokoro-82M-v1.0', { dtype: 'q8' }) as KokoroInstance
    logger.info('Kokoro TTS ready')
    return kokoroInstance
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    throw new Error(
      `kokoro-js not available: ${msg}\n` +
      'Install with: npm install kokoro-js',
    )
  }
}

/**
 * Convert text to speech and play it via afplay (macOS).
 * Falls back to macOS `say` command if kokoro-js is unavailable.
 */
export async function speak(text: string, voice = 'af_heart'): Promise<void> {
  if (!text.trim()) return

  // Try kokoro-js first; fall back to macOS say
  let kokoro: KokoroInstance | null = null
  try {
    kokoro = await getKokoro()
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    logger.warn({ msg }, 'Kokoro unavailable, falling back to macOS say')
  }

  if (kokoro) {
    const result = await kokoro.generate(text, { voice })
    const wavPath = join(tmpdir(), `jarvis-tts-${Date.now()}.wav`)
    await writeWav(wavPath, result.audio, result.sampleRate)
    try {
      await execFileAsync('afplay', [wavPath])
    } catch {
      try {
        await execFileAsync('sox', [wavPath, '-d'])
      } catch (fallbackError) {
        const msg = fallbackError instanceof Error ? fallbackError.message : String(fallbackError)
        logger.warn({ msg }, 'Could not play audio — afplay and sox both failed')
      }
    }
    await unlink(wavPath).catch(() => {})
  } else {
    // macOS built-in TTS — no install required
    await execFileAsync('say', [text]).catch((err) => {
      logger.warn({ err: err.message }, 'say command failed')
    })
  }
}

/**
 * Write a Float32Array as a 16-bit PCM WAV file.
 */
async function writeWav(path: string, samples: Float32Array, sampleRate: number): Promise<void> {
  const numSamples = samples.length
  const numChannels = 1
  const bitsPerSample = 16
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8
  const blockAlign = (numChannels * bitsPerSample) / 8
  const dataSize = numSamples * blockAlign
  const bufferSize = 44 + dataSize

  const buffer = Buffer.alloc(bufferSize)
  let offset = 0

  // RIFF chunk
  buffer.write('RIFF', offset); offset += 4
  buffer.writeUInt32LE(bufferSize - 8, offset); offset += 4
  buffer.write('WAVE', offset); offset += 4

  // fmt subchunk
  buffer.write('fmt ', offset); offset += 4
  buffer.writeUInt32LE(16, offset); offset += 4           // subchunk size
  buffer.writeUInt16LE(1, offset); offset += 2            // PCM format
  buffer.writeUInt16LE(numChannels, offset); offset += 2
  buffer.writeUInt32LE(sampleRate, offset); offset += 4
  buffer.writeUInt32LE(byteRate, offset); offset += 4
  buffer.writeUInt16LE(blockAlign, offset); offset += 2
  buffer.writeUInt16LE(bitsPerSample, offset); offset += 2

  // data subchunk
  buffer.write('data', offset); offset += 4
  buffer.writeUInt32LE(dataSize, offset); offset += 4

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]!))
    const val = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff
    buffer.writeInt16LE(Math.round(val), offset)
    offset += 2
  }

  await writeFile(path, buffer)
}

/** Reset cached instance (for testing) */
export function resetKokoroInstance(): void {
  kokoroInstance = null
}
