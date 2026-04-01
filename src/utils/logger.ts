import pino from 'pino'

// Always write logs to stderr so Ink's stdout rendering is never interrupted
export const logger = pino(
  {
    level: process.env['LOG_LEVEL'] ?? 'info',
    transport:
      process.env['NODE_ENV'] !== 'production'
        ? { target: 'pino-pretty', options: { colorize: true, destination: 2 } }
        : undefined,
  },
  process.env['NODE_ENV'] === 'production' ? pino.destination(2) : undefined,
)
