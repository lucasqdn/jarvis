import { Box, Text, useApp } from 'ink'
import React, { useEffect } from 'react'
import { daemonLoop } from '../voice/daemon.js'
import { ConversationPanel } from './ConversationPanel.js'
import { MemoryPanel } from './MemoryPanel.js'
import { StatusBar } from './StatusBar.js'
import { ToolActivityPanel } from './ToolActivityPanel.js'
import { useJarvisState } from './useJarvisState.js'

type Props = {
  model: string
  ollamaOk: boolean
}

export function Dashboard({ model, ollamaOk }: Props) {
  useApp() // keep for Ctrl+C / q handling
  const state = useJarvisState()

  useEffect(() => {
    let cancelled = false

    async function run() {
      let retries = 0
      while (!cancelled && retries < 5) {
        try {
          await daemonLoop(state.handlers)
          retries = 0 // reset on clean completion
        } catch (err: unknown) {
          if (cancelled) break
          retries++
          const msg = err instanceof Error ? err.message : String(err)
          const display = retries >= 5
            ? `${msg}\n\nToo many failures — restart Jarvis to retry.`
            : msg
          state.handlers.onError?.(new Error(display))
          if (retries < 5) {
            await new Promise((r) => setTimeout(r, 3000))
          }
        }
      }
    }

    void run()
    return () => { cancelled = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Box flexDirection="column" height="100%">
      {/* Header */}
      <Box borderStyle="double" justifyContent="center" paddingX={2}>
        <Text bold color="cyan">
          {'  ░░░  J A R V I S  ░░░  '}
        </Text>
      </Box>

      {/* Main panels row */}
      <Box flexDirection="row" flexGrow={1}>
        {/* Left column */}
        <Box flexDirection="column" flexGrow={1} width="50%">
          <ConversationPanel
            messages={state.messages}
            streamingText={state.streamingText}
          />
          <MemoryPanel focusContext={state.streamingText || undefined} />
        </Box>

        {/* Right column */}
        <Box flexDirection="column" flexGrow={1} width="50%">
          <ToolActivityPanel toolCalls={state.toolCalls} />
          <Box
            borderStyle="single"
            flexDirection="column"
            flexGrow={1}
            paddingX={1}
          >
            <Text bold dimColor>
              SYSTEM
            </Text>
            <Box flexDirection="column" marginTop={1} gap={1}>
              <Box>
                <Text dimColor>Provider  </Text>
                <Text color={ollamaOk ? 'green' : 'yellow'}>
                  {ollamaOk ? '● Ollama (local)' : '● Anthropic (cloud)'}
                </Text>
              </Box>
              <Box>
                <Text dimColor>Model     </Text>
                <Text>{model}</Text>
              </Box>
              <Box>
                <Text dimColor>Wake word </Text>
                <Text color={state.wakeWordOk ? 'cyan' : 'yellow'}>
                  {state.wakeWordOk ? 'hey jarvis' : '○ not available'}
                </Text>
              </Box>
              {state.errorMessage ? (
                <Box marginTop={1}>
                  <Text color="red" wrap="wrap">
                    {state.errorMessage.split('\n')[0]}
                  </Text>
                </Box>
              ) : null}
              <Box marginTop={1}>
                <Text dimColor>Press </Text>
                <Text>Ctrl+C</Text>
                <Text dimColor> to quit</Text>
              </Box>
            </Box>
          </Box>
        </Box>
      </Box>

      {/* Status bar */}
      <StatusBar
        model={model}
        mode={state.mode}
        startTime={state.startTime}
        ollamaOk={ollamaOk}
        whisperOk={true}
        kokoroOk={true}
        wakeWordOk={state.wakeWordOk}
      />
    </Box>
  )
}
