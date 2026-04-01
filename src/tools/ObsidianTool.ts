import { mkdir, readFile, readdir, writeFile } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import { z } from 'zod'
import { buildTool } from '../Tool.js'
import { logger } from '../utils/logger.js'

// Match both plain tasks and Tasks plugin format
const TASK_REGEX = /^\s*-\s+\[[ x]\]\s+(.+)/gm

async function getVaultPath(): Promise<string> {
  try {
    const obsidianMemory = await readFile(
      join(homedir(), '.jarvis', 'memory', 'obsidian.md'),
      'utf-8',
    )
    const match = obsidianMemory.match(/Vault:\s*(.+)/i)
    if (match?.[1]) {
      return match[1].trim().replace(/^~/, homedir())
    }
  } catch {
    // Fall through to default
  }
  return join(homedir(), 'Documents', 'Obsidian', 'Dashboard')
}

async function findMarkdownFiles(dir: string): Promise<string[]> {
  const files: string[] = []
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        const nested = await findMarkdownFiles(fullPath)
        files.push(...nested)
      } else if (entry.name.endsWith('.md')) {
        files.push(fullPath)
      }
    }
  } catch {
    // Skip unreadable directories
  }
  return files
}

export const ObsidianTool = buildTool({
  name: 'obsidian',
  description:
    'Interact with your Obsidian vault. List open tasks, search notes, read a note, or create a new note.',
  inputSchema: z.object({
    action: z
      .enum(['list_tasks', 'search', 'read', 'create', 'append'])
      .describe('What to do: list_tasks, search, read, create, or append'),
    query: z
      .string()
      .optional()
      .describe('Search query (for search), or note name (for read)'),
    title: z.string().optional().describe('Note title (for create)'),
    content: z.string().optional().describe('Note content (for create or append)'),
  }),
  readOnly: false,
  call: async ({ action, query, title, content }) => {
    const vaultPath = await getVaultPath()

    // Verify vault exists
    try {
      await readdir(vaultPath)
    } catch {
      return {
        success: false,
        error: `Obsidian vault not found at "${vaultPath}". Update ~/.jarvis/memory/obsidian.md with your vault path.`,
      }
    }

    switch (action) {
      case 'list_tasks': {
        const files = await findMarkdownFiles(vaultPath)
        const allTasks: string[] = []

        for (const file of files) {
          try {
            const text = await readFile(file, 'utf-8')
            const matches = [...text.matchAll(TASK_REGEX)]
            const openTasks = matches
              .filter((m) => m[0].includes('[ ]'))
              .map((m) => {
                const relPath = file.replace(vaultPath + '/', '')
                return `- [ ] ${m[1]?.trim()} (${relPath})`
              })
            allTasks.push(...openTasks)
          } catch {
            // Skip unreadable files
          }
        }

        if (allTasks.length === 0) {
          return { success: true, output: 'No open tasks found in vault.' }
        }
        return {
          success: true,
          output: `Found ${allTasks.length} open task(s):\n\n${allTasks.join('\n')}`,
        }
      }

      case 'search': {
        if (!query) return { success: false, error: 'query is required for search' }
        const files = await findMarkdownFiles(vaultPath)
        const results: string[] = []
        const queryLower = query.toLowerCase()

        for (const file of files) {
          try {
            const text = await readFile(file, 'utf-8')
            if (text.toLowerCase().includes(queryLower)) {
              const relPath = file.replace(vaultPath + '/', '')
              const lines = text
                .split('\n')
                .filter((l) => l.toLowerCase().includes(queryLower))
                .slice(0, 3)
                .map((l) => `  ${l.trim()}`)
              results.push(`**${relPath}**\n${lines.join('\n')}`)
            }
          } catch {
            // Skip
          }
          if (results.length >= 10) break
        }

        if (results.length === 0) {
          return { success: true, output: `No notes found matching "${query}".` }
        }
        return {
          success: true,
          output: `Found ${results.length} note(s) matching "${query}":\n\n${results.join('\n\n')}`,
        }
      }

      case 'read': {
        if (!query) return { success: false, error: 'query (note name) is required for read' }
        const files = await findMarkdownFiles(vaultPath)
        const queryLower = query.toLowerCase().replace(/\.md$/, '')

        const match = files.find((f) => {
          const name = f.split('/').pop()?.replace(/\.md$/, '').toLowerCase()
          return name === queryLower || name?.includes(queryLower)
        })

        if (!match) {
          return { success: false, error: `Note "${query}" not found in vault.` }
        }

        const text = await readFile(match, 'utf-8')
        const truncated = text.length > 5000 ? text.slice(0, 5000) + '\n\n[...truncated]' : text
        return { success: true, output: truncated }
      }

      case 'create': {
        if (!title) return { success: false, error: 'title is required for create' }
        const filename = title.replace(/[/\\:*?"<>|]/g, '-') + '.md'
        const filePath = join(vaultPath, filename)
        const noteContent = `# ${title}\n\n${content ?? ''}`
        await writeFile(filePath, noteContent, 'utf-8')
        return { success: true, output: `Created note "${title}" at ${filename}` }
      }

      case 'append': {
        if (!title) return { success: false, error: 'title (note name) is required for append' }
        if (!content) return { success: false, error: 'content is required for append' }

        const files = await findMarkdownFiles(vaultPath)
        const titleLower = title.toLowerCase().replace(/\.md$/, '')
        const match = files.find((f) => {
          const name = f.split('/').pop()?.replace(/\.md$/, '').toLowerCase()
          return name === titleLower || name?.includes(titleLower)
        })

        if (!match) {
          // Create it if not found
          const filename = title.replace(/[/\\:*?"<>|]/g, '-') + '.md'
          const filePath = join(vaultPath, filename)
          await mkdir(vaultPath, { recursive: true })
          await writeFile(filePath, `# ${title}\n\n${content}`, 'utf-8')
          return { success: true, output: `Created and appended to "${title}"` }
        }

        const existing = await readFile(match, 'utf-8')
        await writeFile(match, `${existing.trimEnd()}\n\n${content}`, 'utf-8')
        return { success: true, output: `Appended to "${title}"` }
      }

      default:
        return { success: false, error: `Unknown action: ${String(action)}` }
    }
  },
})

export { logger }
