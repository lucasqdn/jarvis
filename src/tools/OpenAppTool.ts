import { execFile } from 'child_process'
import { promisify } from 'util'
import { z } from 'zod'
import { buildTool } from '../Tool.js'

const execFileAsync = promisify(execFile)

export const OpenAppTool = buildTool({
  name: 'open_app',
  description:
    'Opens a macOS application by name. Use when the user asks to open, launch, or start an app.',
  inputSchema: z.object({
    appName: z.string().describe('The name of the app to open, e.g. "Safari", "Xcode", "Spotify"'),
  }),
  readOnly: true,
  call: async ({ appName }) => {
    try {
      await execFileAsync('open', ['-a', appName])
      return { success: true, output: `Opened ${appName}` }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      if (msg.includes('Unable to find application')) {
        return { success: false, error: `App "${appName}" not found` }
      }
      return { success: false, error: `Failed to open "${appName}": ${msg}` }
    }
  },
})
