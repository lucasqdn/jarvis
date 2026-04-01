import { mkdir, readFile, readdir, writeFile } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import { logger } from './utils/logger.js'

const MEMORY_DIR = join(homedir(), '.jarvis', 'memory')

// Default memory files created on first run
const DEFAULT_FILES: Record<string, string> = {
  'user.md': '# User Profile\n\n<!-- Add your name, preferences, and working style here -->\n',
  'projects.md': '# Projects\n\n<!-- Add your active projects, paths, and tech stacks here -->\n',
  'context.md': '# Current Context\n\n<!-- Jarvis updates this with session context -->\n',
  'obsidian.md': `# Obsidian\n\nVault: ~/Documents/Obsidian/Dashboard\n\n<!-- Add your vault path and note conventions here -->\n`,
}

export async function ensureMemoryDir(): Promise<void> {
  await mkdir(MEMORY_DIR, { recursive: true })

  // Create default files if they don't exist
  for (const [filename, defaultContent] of Object.entries(DEFAULT_FILES)) {
    const filePath = join(MEMORY_DIR, filename)
    try {
      await readFile(filePath, 'utf-8')
    } catch {
      await writeFile(filePath, defaultContent, 'utf-8')
      logger.debug({ filename }, 'Created default memory file')
    }
  }
}

export async function loadMemory(): Promise<string> {
  await ensureMemoryDir()

  let entries: string[]
  try {
    entries = await readdir(MEMORY_DIR)
  } catch (error) {
    logger.warn({ error }, 'Could not read memory directory')
    return ''
  }

  const mdFiles = entries.filter((f) => f.endsWith('.md')).sort()
  const sections: string[] = []

  for (const filename of mdFiles) {
    const filePath = join(MEMORY_DIR, filename)
    try {
      const content = await readFile(filePath, 'utf-8')
      if (content.trim()) {
        sections.push(content.trim())
      }
    } catch (error) {
      logger.warn({ filename, error }, 'Skipping unreadable memory file')
    }
  }

  const memory = sections.join('\n\n---\n\n')
  logger.debug({ files: mdFiles.length, bytes: memory.length }, 'Loaded memory')
  return memory
}

export async function saveMemoryFile(filename: string, content: string): Promise<void> {
  await ensureMemoryDir()

  if (!filename.endsWith('.md')) {
    throw new Error(`Memory files must have .md extension, got: ${filename}`)
  }

  // Prevent path traversal
  const safeFilename = filename.replace(/[/\\]/g, '')
  const filePath = join(MEMORY_DIR, safeFilename)

  await writeFile(filePath, content, 'utf-8')
  logger.debug({ filename: safeFilename }, 'Saved memory file')
}

export { MEMORY_DIR }
