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

  const lines = lineReader(child.stdout!)

  // Wait for READY signal
  let ready = false
  for await (const line of lines) {
    if (line.trim() === 'READY') {
      ready = true
      logger.info('Wake word listener ready — say "Hey Jarvis"')
      break
    }
  }

  if (!ready) {
    child.kill()
    throw new Error(`Wake word listener failed to start.\n${stderr.trim()}`)
  }

  // Yield on each detection
  try {
    for await (const line of lines) {
      if (line.trim() === 'DETECTED') {
        logger.info('Wake word detected!')
        yield
      }
    }
  } finally {
    child.kill('SIGTERM')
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
