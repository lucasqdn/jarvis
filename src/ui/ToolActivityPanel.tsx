import { Box, Text } from 'ink'
import React from 'react'
import type { ToolCallEvent } from '../types.js'

type Props = {
  toolCalls: ToolCallEvent[]
}

const MAX_DISPLAY = 8

export function ToolActivityPanel({ toolCalls }: Props) {
  const recent = toolCalls.slice(-MAX_DISPLAY)

  return (
    <Box
      borderStyle="single"
      flexDirection="column"
      flexGrow={1}
      paddingX={1}
    >
      <Text bold dimColor>
        TOOL ACTIVITY
      </Text>
      <Box flexDirection="column" flexGrow={1} marginTop={1}>
        {recent.length === 0 ? (
          <Text dimColor>No tool calls yet</Text>
        ) : (
          recent.map((call, i) => {
            const inputStr = Object.entries(call.input)
              .map(([k, v]) => `${k}="${String(v).slice(0, 20)}"`)
              .join(', ')

            return (
              <Box key={i} flexDirection="column" marginBottom={1}>
                <Box>
                  <Text color="yellow">▶ </Text>
                  <Text bold>{call.toolName}</Text>
                  {inputStr ? <Text dimColor>({inputStr})</Text> : null}
                </Box>
                <Box marginLeft={2}>
                  {call.result.success ? (
                    <Text color="green">✓ {String(call.result.output).slice(0, 60)}</Text>
                  ) : (
                    <Text color="red">✗ {call.result.error.slice(0, 60)}</Text>
                  )}
                </Box>
              </Box>
            )
          })
        )}
      </Box>
    </Box>
  )
}
