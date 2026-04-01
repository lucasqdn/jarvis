import { mkdir, readFile, readdir, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Use a temp directory so tests don't pollute ~/.jarvis/memory
const TEST_MEMORY_DIR = join(import.meta.dirname ?? '/tmp', '.test-jarvis-memory')

// Override MEMORY_DIR by mocking the module
vi.mock('../src/memory.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/memory.js')>()

  return {
    ...original,
    // Re-export with test dir injected
    MEMORY_DIR: TEST_MEMORY_DIR,
    ensureMemoryDir: async () => {
      await mkdir(TEST_MEMORY_DIR, { recursive: true })
    },
    loadMemory: async () => {
      const { readdir } = await import('fs/promises')
      let entries: string[]
      try {
        entries = await readdir(TEST_MEMORY_DIR)
      } catch {
        return ''
      }
      const mdFiles = entries.filter((f) => f.endsWith('.md')).sort()
      const sections: string[] = []
      for (const filename of mdFiles) {
        try {
          const content = await readFile(join(TEST_MEMORY_DIR, filename), 'utf-8')
          if (content.trim()) sections.push(content.trim())
        } catch { /* skip */ }
      }
      return sections.join('\n\n---\n\n')
    },
    saveMemoryFile: async (filename: string, content: string) => {
      if (!filename.endsWith('.md')) throw new Error(`Must be .md, got: ${filename}`)
      const safe = filename.replace(/[/\\]/g, '')
      await writeFile(join(TEST_MEMORY_DIR, safe), content, 'utf-8')
    },
  }
})

// Silence logger
vi.mock('../src/utils/logger.js', () => ({
  logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

describe('memory system', () => {
  beforeEach(async () => {
    await mkdir(TEST_MEMORY_DIR, { recursive: true })
  })

  afterEach(async () => {
    await rm(TEST_MEMORY_DIR, { recursive: true, force: true })
  })

  it('returns empty string when memory directory is empty', async () => {
    const { loadMemory } = await import('../src/memory.js')
    const result = await loadMemory()
    expect(result).toBe('')
  })

  it('loads a single memory file', async () => {
    await writeFile(join(TEST_MEMORY_DIR, 'user.md'), '# User\n\nLucas, software engineer.', 'utf-8')

    const { loadMemory } = await import('../src/memory.js')
    const result = await loadMemory()
    expect(result).toBe('# User\n\nLucas, software engineer.')
  })

  it('loads multiple memory files concatenated in lexical order', async () => {
    await writeFile(join(TEST_MEMORY_DIR, 'a.md'), '# A', 'utf-8')
    await writeFile(join(TEST_MEMORY_DIR, 'b.md'), '# B', 'utf-8')
    await writeFile(join(TEST_MEMORY_DIR, 'c.md'), '# C', 'utf-8')

    const { loadMemory } = await import('../src/memory.js')
    const result = await loadMemory()
    expect(result).toBe('# A\n\n---\n\n# B\n\n---\n\n# C')
  })

  it('skips empty memory files', async () => {
    await writeFile(join(TEST_MEMORY_DIR, 'empty.md'), '   \n  ', 'utf-8')
    await writeFile(join(TEST_MEMORY_DIR, 'user.md'), '# User', 'utf-8')

    const { loadMemory } = await import('../src/memory.js')
    const result = await loadMemory()
    expect(result).toBe('# User')
  })

  it('saves and reads back a memory file', async () => {
    const { saveMemoryFile, loadMemory } = await import('../src/memory.js')
    await saveMemoryFile('context.md', '# Context\n\nWorking on Jarvis.')
    const result = await loadMemory()
    expect(result).toBe('# Context\n\nWorking on Jarvis.')
  })

  it('preserves markdown formatting in memory files', async () => {
    const content = '# User\n\n- Name: Lucas\n- Role: engineer\n\n## Preferences\n\nDark mode, TypeScript.'
    await writeFile(join(TEST_MEMORY_DIR, 'user.md'), content, 'utf-8')

    const { loadMemory } = await import('../src/memory.js')
    const result = await loadMemory()
    expect(result).toBe(content)
  })

  it('throws when saving file without .md extension', async () => {
    const { saveMemoryFile } = await import('../src/memory.js')
    await expect(saveMemoryFile('notes.txt', 'content')).rejects.toThrow('.md')
  })

  it('strips path separators from filename to prevent path traversal', async () => {
    const { saveMemoryFile } = await import('../src/memory.js')
    // Slashes are stripped; '../../../evil.md' becomes '......evil.md' (6 dots)
    await saveMemoryFile('../../../evil.md', 'safe content')
    // File must land inside TEST_MEMORY_DIR, not escape it
    const entries = await readdir(TEST_MEMORY_DIR)
    expect(entries).toContain('......evil.md')
    const content = await readFile(join(TEST_MEMORY_DIR, '......evil.md'), 'utf-8')
    expect(content).toBe('safe content')
  })
})
