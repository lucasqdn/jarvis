import { logger } from './logger.js'

function isTransientError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const msg = error.message.toLowerCase()
  // Network errors, timeouts, rate limits, server errors
  return (
    msg.includes('econnreset') ||
    msg.includes('econnrefused') ||
    msg.includes('etimedout') ||
    msg.includes('timeout') ||
    msg.includes('rate limit') ||
    msg.includes('overloaded') ||
    msg.includes('529') ||
    msg.includes('503') ||
    msg.includes('502')
  )
}

export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
  baseDelayMs = 200,
): Promise<T> {
  let lastError: unknown

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn()
    } catch (error) {
      lastError = error
      if (!isTransientError(error) || attempt === maxRetries) {
        throw error
      }
      const delay = baseDelayMs * Math.pow(2, attempt)
      logger.warn({ attempt, delay, error }, 'Transient error — retrying')
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }

  throw lastError
}
