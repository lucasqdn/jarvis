import { render } from 'ink'
import React from 'react'
import { query } from './agent-loop.js'
import { getProvider, validateProvider } from './config.js'
import { loadMemory } from './memory.js'
import { tools } from './tools/index.js'
import type { Message } from './types.js'
import { Dashboard } from './ui/Dashboard.js'
import { logger } from './utils/logger.js'

type Args = {
  text: string | null
  voice: boolean
}

function parseArgs(argv: string[]): Args {
  const textIndex = argv.indexOf('--text')
  const text = textIndex !== -1 && argv[textIndex + 1] ? argv[textIndex + 1]! : null
  const voice = argv.includes('--voice')
  return { text, voice }
}

async function runVoiceDashboard(): Promise<void> {
  const provider = getProvider()
  await validateProvider(provider)

  const ollamaOk = provider.type === 'ollama'

  const { waitUntilExit } = render(
    React.createElement(Dashboard, { model: provider.model, ollamaOk }),
  )

  await waitUntilExit()
}

async function runTextMode(text: string): Promise<void> {
  const provider = getProvider()
  await validateProvider(provider)

  const memory = await loadMemory()
  const systemPrompt = [
    "You are Jarvis, a helpful AI assistant running locally on the user's machine.",
    'You can call tools to take actions. Be concise and direct.',
    memory ? `\n## User Context\n\n${memory}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  const messages: Message[] = [{ type: 'user', content: text }]

  logger.info({ model: provider.model }, 'Starting Jarvis')
  process.stdout.write('\nJarvis: ')

  let hasOutput = false

  for await (const event of query({
    messages,
    systemPrompt,
    tools,
    model: provider.model,
  })) {
    switch (event.type) {
      case 'stream':
        process.stdout.write(event.text)
        hasOutput = true
        break

      case 'tool_call':
        if (!hasOutput) process.stdout.write('\n')
        process.stdout.write(
          `\n[Tool: ${event.toolName}] ${event.result.success ? '✓' : '✗'}\n`,
        )
        if (!event.result.success) {
          process.stdout.write(`  Error: ${event.result.error}\n`)
        }
        process.stdout.write('\nJarvis: ')
        hasOutput = false
        break

      case 'complete':
        process.stdout.write('\n')
        break

      case 'error':
        process.stdout.write('\n')
        logger.error({ message: event.message, fatal: event.fatal }, 'Agent error')
        if (event.fatal) process.exit(1)
        break
    }
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))

  if (args.voice) {
    await runVoiceDashboard()
    return
  }

  if (!args.text) {
    process.stderr.write(
      'Usage:\n' +
        '  node dist/index.js --text "<your message>"   # text mode\n' +
        '  node dist/index.js --voice                   # voice dashboard\n' +
        '\nExample: node dist/index.js --text "open safari"\n',
    )
    process.exit(1)
  }

  await runTextMode(args.text)
}

// Graceful shutdown
process.on('SIGINT', () => {
  process.stdout.write('\nShutting down...\n')
  process.exit(0)
})

process.on('SIGTERM', () => {
  process.exit(0)
})

main().catch((error: unknown) => {
  logger.error(error, 'Fatal error')
  process.exit(1)
})
