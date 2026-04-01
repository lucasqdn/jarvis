import { useCallback, useRef, useState } from 'react'
import type { DaemonEventHandler } from '../voice/daemon.js'
import type { DaemonMode, Message, ToolCallEvent } from '../types.js'

export type JarvisState = {
  mode: DaemonMode
  messages: Message[]
  streamingText: string
  toolCalls: ToolCallEvent[]
  startTime: Date
  wakeWordOk: boolean
  errorMessage: string | null
}

export type JarvisActions = {
  handlers: DaemonEventHandler
}

export function useJarvisState(): JarvisState & JarvisActions {
  const startTime = useRef(new Date()).current
  const [mode, setMode] = useState<DaemonMode>('idle')
  const [messages, setMessages] = useState<Message[]>([])
  const [streamingText, setStreamingText] = useState('')
  const [toolCalls, setToolCalls] = useState<ToolCallEvent[]>([])
  const [wakeWordOk, setWakeWordOk] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Accumulate streaming text so we can commit it as a message on idle
  const streamBuffer = useRef('')

  const commitStreamBuffer = useCallback(() => {
    const text = streamBuffer.current.trim()
    if (text) {
      setMessages((prev) => [...prev, { type: 'assistant', content: text }])
      streamBuffer.current = ''
      setStreamingText('')
    }
  }, [])

  const handlers: DaemonEventHandler = {
    onWakeWord: () => {
      setWakeWordOk(true)
      setMode('listening')
    },

    onListening: () => {
      setWakeWordOk(true)
      setMode('listening')
    },

    onTranscript: (text) => {
      setMode('thinking')
      setMessages((prev) => [...prev, { type: 'user', content: text }])
    },

    onStream: (text) => {
      streamBuffer.current += text
      setStreamingText(streamBuffer.current)
    },

    onToolCall: (toolName, success) => {
      // Build a minimal ToolCallEvent for display purposes
      const event: ToolCallEvent = {
        type: 'tool_call',
        toolName,
        toolUseId: `${toolName}-${Date.now()}`,
        input: {},
        result: success
          ? { success: true, output: 'ok' }
          : { success: false, error: 'Tool call failed' },
      }
      setToolCalls((prev) => [...prev, event])
    },

    onSpeaking: () => {
      commitStreamBuffer()
      setMode('speaking')
    },

    onIdle: () => {
      commitStreamBuffer()
      setMode('idle')
    },

    onError: (err) => {
      commitStreamBuffer()
      setMode('idle')
      setErrorMessage(err.message)
    },
  }

  return {
    mode,
    messages,
    streamingText,
    toolCalls,
    startTime,
    wakeWordOk,
    errorMessage,
    handlers,
  }
}
