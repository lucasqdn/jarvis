import { spawn } from 'child_process'
import { z } from 'zod'
import { buildTool } from '../Tool.js'
import { logger } from '../utils/logger.js'

const MAX_OUTPUT_BYTES = 2000
const DEFAULT_TIMEOUT_MS = 30_000

export const LaunchClaudeCodeTool = buildTool({
  name: 'claude_code',
  description:
    'Run a task using Claude Code CLI. Use when the user wants to write code, fix bugs, or do a coding task in a specific project.',
  inputSchema: z.object({
    prompt: z.string().describe('The coding task or prompt to send to Claude Code'),
    workDir: z
      .string()
      .optional()
      .describe('The directory to run Claude Code in. Defaults to current directory.'),
    timeoutMs: z
      .number()
      .optional()
      .describe('Timeout in milliseconds. Default: 30000'),
  }),
  readOnly: false,
  call: async ({ prompt, workDir, timeoutMs = DEFAULT_TIMEOUT_MS }) => {
    return new Promise<import('../types.js').ToolResult<string>>((resolve) => {
      let output = ''
      let timedOut = false

      const child = spawn('claude', ['-p', prompt, '--output-format', 'text'], {
        cwd: workDir,
        stdio: ['ignore', 'pipe', 'pipe'],
      })

      const timer = setTimeout(() => {
        timedOut = true
        child.kill('SIGTERM')
      }, timeoutMs)

      child.stdout?.on('data', (chunk: Buffer) => {
        output += chunk.toString()
      })

      child.stderr?.on('data', (chunk: Buffer) => {
        logger.debug({ chunk: chunk.toString() }, 'claude stderr')
      })

      child.on('error', (error) => {
        clearTimeout(timer)
        if (error.message.includes('ENOENT')) {
          resolve({
            success: false,
            error:
              'Claude Code CLI not found. Install it with: npm install -g @anthropic-ai/claude-code',
          })
        } else {
          resolve({ success: false, error: `Failed to launch Claude Code: ${error.message}` })
        }
      })

      child.on('close', (code) => {
        clearTimeout(timer)
        if (timedOut) {
          resolve({
            success: false,
            error: `Claude Code timed out after ${timeoutMs}ms`,
          })
          return
        }

        const truncated =
          output.length > MAX_OUTPUT_BYTES
            ? output.slice(0, MAX_OUTPUT_BYTES) + `\n[...truncated, ${output.length} total chars]`
            : output

        if (code !== 0 && !truncated.trim()) {
          resolve({ success: false, error: `Claude Code exited with code ${code}` })
        } else {
          resolve({ success: true, output: truncated.trim() || 'Done.' })
        }
      })
    })
  },
})
