import 'dotenv/config'
import { logger } from './utils/logger.js'
import type { Provider } from './types.js'

export function getProvider(): Provider {
  const apiKey = process.env['ANTHROPIC_API_KEY']

  if (apiKey) {
    const model = process.env['ANTHROPIC_MODEL'] ?? 'claude-sonnet-4-6'
    logger.info({ model, provider: 'anthropic' }, 'Using Anthropic Claude API')
    return { type: 'anthropic', apiKey, model }
  }

  const baseUrl = process.env['OLLAMA_BASE_URL'] ?? 'http://localhost:11434'
  const model = process.env['OLLAMA_MODEL'] ?? 'llama3.2'
  logger.info({ model, baseUrl, provider: 'ollama' }, 'Using Ollama (local)')
  return { type: 'ollama', baseUrl, model }
}

export async function validateProvider(provider: Provider): Promise<void> {
  if (provider.type === 'ollama') {
    try {
      const response = await fetch(`${provider.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(3000),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      logger.info('Ollama reachable')
    } catch (error) {
      logger.warn(
        { error, baseUrl: provider.baseUrl },
        'Ollama unreachable — run `ollama serve` to start it',
      )
    }
  }
}
