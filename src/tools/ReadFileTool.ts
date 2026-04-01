import { readFile, stat } from 'fs/promises'
import { homedir } from 'os'
import { isAbsolute, normalize, resolve } from 'path'
import { z } from 'zod'
import { buildTool } from '../Tool.js'
import { logger } from '../utils/logger.js'

const MAX_BYTES = 50_000

const BLOCKED_PATTERNS = [
  /\/etc\/passwd/,
  /\/etc\/shadow/,
  /\/etc\/sudoers/,
  /\.ssh\//,
  /\.env(\.|$)/,
  /node_modules\//,
  /\.git\//,
  /id_rsa/,
  /id_ed25519/,
  /\.pem$/,
  /\.key$/,
  /\.p12$/,
]

function expandPath(filePath: string): string {
  if (filePath.startsWith('~/')) {
    return resolve(homedir(), filePath.slice(2))
  }
  if (!isAbsolute(filePath)) {
    return resolve(homedir(), filePath)
  }
  return normalize(filePath)
}

function isBlocked(filePath: string): boolean {
  return BLOCKED_PATTERNS.some((pattern) => pattern.test(filePath))
}

export const ReadFileTool = buildTool({
  name: 'read_file',
  description:
    'Read the contents of a file. Use when the user asks to read, view, or show a file.',
  inputSchema: z.object({
    path: z.string().describe('The file path to read. Supports ~ for home directory.'),
  }),
  readOnly: true,
  call: async ({ path }) => {
    const expanded = expandPath(path)

    if (isBlocked(expanded)) {
      logger.warn({ path: expanded }, 'Blocked sensitive path read')
      return { success: false, error: `Access denied: "${path}" is a protected path` }
    }

    try {
      const stats = await stat(expanded)

      if (stats.isDirectory()) {
        return { success: false, error: `"${path}" is a directory, not a file` }
      }

      if (stats.size > MAX_BYTES) {
        const buffer = Buffer.alloc(MAX_BYTES)
        const { createReadStream } = await import('fs')
        const chunks: Buffer[] = []
        let bytesRead = 0

        await new Promise<void>((resolve, reject) => {
          const stream = createReadStream(expanded, { encoding: 'utf-8', end: MAX_BYTES - 1 })
          stream.on('data', (chunk) => {
            chunks.push(Buffer.from(chunk as string))
            bytesRead += Buffer.byteLength(chunk as string)
          })
          stream.on('end', () => resolve())
          stream.on('error', reject)
        })

        void buffer
        const content = chunks.join('')
        return {
          success: true,
          output: `${content}\n\n[File truncated — showing first ${MAX_BYTES} bytes of ${stats.size} total]`,
        }
      }

      const content = await readFile(expanded, 'utf-8')
      return { success: true, output: content }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      if (msg.includes('ENOENT')) {
        return { success: false, error: `File not found: "${path}"` }
      }
      if (msg.includes('EACCES')) {
        return { success: false, error: `Permission denied: "${path}"` }
      }
      return { success: false, error: `Failed to read "${path}": ${msg}` }
    }
  },
})
