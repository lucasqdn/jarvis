import { Box, Text } from 'ink'
import React, { useEffect, useState } from 'react'
import type { DaemonMode } from '../types.js'

type Props = {
  model: string
  mode: DaemonMode
  startTime: Date
  ollamaOk: boolean
  whisperOk: boolean
  kokoroOk: boolean
  wakeWordOk: boolean
}

function formatUptime(startTime: Date): string {
  const ms = Date.now() - startTime.getTime()
  const totalSecs = Math.floor(ms / 1000)
  const mins = Math.floor(totalSecs / 60)
  const secs = totalSecs % 60
  return `${mins}m ${secs.toString().padStart(2, '0')}s`
}

const MODE_COLORS: Record<DaemonMode, string> = {
  idle: 'gray',
  listening: 'green',
  thinking: 'yellow',
  speaking: 'cyan',
}

export function StatusBar({ model, mode, startTime, ollamaOk, whisperOk, kokoroOk, wakeWordOk }: Props) {
  const [uptime, setUptime] = useState(formatUptime(startTime))

  useEffect(() => {
    const interval = setInterval(() => {
      setUptime(formatUptime(startTime))
    }, 1000)
    return () => clearInterval(interval)
  }, [startTime])

  const modeColor = MODE_COLORS[mode]

  return (
    <Box borderStyle="single" paddingX={1} justifyContent="space-between">
      <Box gap={2}>
        <Text dimColor>SYSTEM</Text>
        <Text color={ollamaOk ? 'green' : 'red'}>Ollama: {ollamaOk ? '✓' : '✗'}</Text>
        <Text color={whisperOk ? 'green' : 'yellow'}>whisper: {whisperOk ? '✓' : '○'}</Text>
        <Text color={kokoroOk ? 'green' : 'yellow'}>kokoro: {kokoroOk ? '✓' : '○'}</Text>
        <Text color={wakeWordOk ? 'green' : 'yellow'}>wake word: {wakeWordOk ? '✓' : '○'}</Text>
      </Box>
      <Box gap={2}>
        <Text dimColor>{model}</Text>
        <Text color={modeColor}>● {mode}</Text>
        <Text dimColor>{uptime}</Text>
      </Box>
    </Box>
  )
}
