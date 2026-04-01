import { spawn } from 'child_process'
import { logger } from '../utils/logger.js'

const WAKE_WORD_SCRIPT = `
import sys
import traceback

try:
    import pyaudio
    import numpy as np
    from openwakeword.model import Model

    model = Model(wakeword_models=["hey_jarvis"], inference_framework="onnx")

    FORMAT = pyaudio.paInt16
    CHANNELS = 1
    RATE = 16000
    CHUNK = 1280

    p = pyaudio.PyAudio()
    stream = p.open(format=FORMAT, channels=CHANNELS, rate=RATE, input=True, frames_per_buffer=CHUNK)

    sys.stdout.write("READY\\n")
    sys.stdout.flush()

    while True:
        try:
            audio = np.frombuffer(stream.read(CHUNK, exception_on_overflow=False), dtype=np.int16)
            prediction = model.predict(audio)
            for key, val in prediction.items():
                if val > 0.5:
                    sys.stdout.write("DETECTED\\n")
                    sys.stdout.flush()
        except Exception as e:
            sys.stderr.write("Loop error: " + str(e) + "\\n")
            sys.stderr.flush()
except Exception as e:
    sys.stderr.write("Fatal: " + traceback.format_exc() + "\\n")
    sys.stderr.flush()
    sys.exit(1)
`

/**
 * Async generator that yields once each time the wake word is detected.
 * Run `pip3 install openwakeword pyaudio` before using.
 */
export async function* listenForWakeWord(): AsyncGenerator<void> {
  const child = spawn('python3', ['-c', WAKE_WORD_SCRIPT], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  let stderr = ''
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString()
  })

  let exitInfo = ''
  child.on('close', (code, signal) => {
    exitInfo = `exit code=${code} signal=${signal}`
    logger.warn({ code, signal, stderr: stderr.trim() }, 'Wake word process closed')
  })

  child.on('error', (error) => {
    if (error.message.includes('ENOENT')) {
      throw new Error('python3 not found. Install Python 3 and run: pip3 install openwakeword pyaudio')
    }
    throw error
  })

  // Single loop — breaking from a for-await closes the generator, so we use
  // a state flag instead of two separate loops.
  let ready = false
  let timedOut = false

  const readyTimer = setTimeout(() => {
    timedOut = true
    child.kill()
  }, 10_000)

  try {
    for await (const line of lineReader(child.stdout!)) {
      const trimmed = line.trim()

      if (!ready) {
        if (trimmed === 'READY') {
          clearTimeout(readyTimer)
          ready = true
          logger.info('Wake word listener ready — say "Hey Jarvis"')
        }
        continue
      }

      if (trimmed === 'DETECTED') {
        logger.info('Wake word detected!')
        yield
      }
    }
  } finally {
    clearTimeout(readyTimer)
    child.kill('SIGTERM')
  }

  if (!ready) {
    const reason = timedOut ? 'timed out waiting for READY' : stderr.trim()
    throw new Error(`Wake word listener failed to start.\n${reason}`)
  }

  const detail = [exitInfo, stderr.trim()].filter(Boolean).join('\n')
  throw new Error(`Wake word process exited unexpectedly${detail ? ':\n' + detail : ''}`)
}

async function* lineReader(
  stream: NodeJS.ReadableStream,
): AsyncGenerator<string> {
  let buffer = ''
  for await (const chunk of stream) {
    buffer += chunk.toString()
    const parts = buffer.split('\n')
    buffer = parts.pop() ?? ''
    for (const line of parts) {
      yield line
    }
  }
  if (buffer) yield buffer
}
