import { Box, Text } from 'ink'
import { readdir } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import React, { useEffect, useState } from 'react'

type Props = {
  focusContext?: string
}

const MEMORY_DIR = join(homedir(), '.jarvis', 'memory')

export function MemoryPanel({ focusContext }: Props) {
  const [files, setFiles] = useState<string[]>([])

  useEffect(() => {
    readdir(MEMORY_DIR)
      .then((entries) => setFiles(entries.filter((f) => f.endsWith('.md'))))
      .catch(() => setFiles([]))

    // Refresh every 10s in case files change
    const interval = setInterval(() => {
      readdir(MEMORY_DIR)
        .then((entries) => setFiles(entries.filter((f) => f.endsWith('.md'))))
        .catch(() => {})
    }, 10_000)

    return () => clearInterval(interval)
  }, [])

  return (
    <Box
      borderStyle="single"
      flexDirection="column"
      flexGrow={1}
      paddingX={1}
    >
      <Text bold dimColor>
        MEMORY
      </Text>
      <Box flexDirection="column" marginTop={1}>
        {files.length === 0 ? (
          <Text dimColor>No memory files</Text>
        ) : (
          <Text dimColor>{files.join(' · ')}</Text>
        )}
        {focusContext ? (
          <Box marginTop={1}>
            <Text dimColor>Focus: </Text>
            <Text>{focusContext.slice(0, 50)}</Text>
          </Box>
        ) : null}
      </Box>
    </Box>
  )
}
