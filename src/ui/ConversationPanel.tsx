import { Box, Text } from 'ink'
import React from 'react'
import type { Message } from '../types.js'

type Props = {
  messages: Message[]
  streamingText: string
}

const MAX_DISPLAY = 12

export function ConversationPanel({ messages, streamingText }: Props) {
  const displayable = messages.filter(
    (m) => m.type === 'user' || m.type === 'assistant',
  )
  const recent = displayable.slice(-MAX_DISPLAY)

  return (
    <Box
      borderStyle="single"
      flexDirection="column"
      flexGrow={1}
      paddingX={1}
    >
      <Text bold dimColor>
        CONVERSATION
      </Text>
      <Box flexDirection="column" flexGrow={1} marginTop={1}>
        {recent.map((msg, i) => {
          if (msg.type === 'user') {
            return (
              <Box key={i} marginBottom={0}>
                <Text color="cyan" bold>
                  You:{' '}
                </Text>
                <Text>{msg.content}</Text>
              </Box>
            )
          }
          if (msg.type === 'assistant') {
            return (
              <Box key={i} marginBottom={1} flexDirection="column">
                <Text color="green" bold>
                  Jarvis:{' '}
                </Text>
                <Text dimColor={false}>{msg.content}</Text>
              </Box>
            )
          }
          return null
        })}

        {streamingText ? (
          <Box flexDirection="column">
            <Text color="green" bold>
              Jarvis:{' '}
            </Text>
            <Text>{streamingText}</Text>
            <Text color="yellow">▌</Text>
          </Box>
        ) : null}
      </Box>
    </Box>
  )
}
