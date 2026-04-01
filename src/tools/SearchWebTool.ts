import { z } from 'zod'
import { buildTool } from '../Tool.js'
import { logger } from '../utils/logger.js'

type DuckDuckGoResult = {
  Text?: string
  FirstURL?: string
  Result?: string
  Topics?: Array<{ Text?: string; FirstURL?: string }>
  RelatedTopics?: Array<{ Text?: string; FirstURL?: string; Topics?: Array<{ Text?: string; FirstURL?: string }> }>
}

function extractResults(data: DuckDuckGoResult): string {
  const results: string[] = []

  // Abstract (featured answer)
  if (data.Text && data.FirstURL) {
    results.push(`${data.Text}\n  ${data.FirstURL}`)
  }

  // Related topics
  const topics = data.RelatedTopics ?? []
  for (const topic of topics) {
    if (results.length >= 4) break
    if (topic.Text && topic.FirstURL) {
      results.push(`${topic.Text}\n  ${topic.FirstURL}`)
    }
    // Nested topic groups
    if (topic.Topics) {
      for (const sub of topic.Topics) {
        if (results.length >= 4) break
        if (sub.Text && sub.FirstURL) {
          results.push(`${sub.Text}\n  ${sub.FirstURL}`)
        }
      }
    }
  }

  return results.length > 0 ? results.join('\n\n') : ''
}

export const SearchWebTool = buildTool({
  name: 'search_web',
  description:
    'Search the web using DuckDuckGo. Use when the user asks for current information, news, or facts you might not know.',
  inputSchema: z.object({
    query: z.string().describe('The search query'),
  }),
  readOnly: true,
  call: async ({ query }) => {
    try {
      const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`
      const response = await fetch(url, {
        headers: { 'User-Agent': 'Jarvis/1.0' },
        signal: AbortSignal.timeout(10000),
      })

      if (!response.ok) {
        return { success: false, error: `Search failed: HTTP ${response.status}` }
      }

      const data = (await response.json()) as DuckDuckGoResult
      const results = extractResults(data)

      if (!results) {
        return {
          success: true,
          output: `No results found for "${query}". Try a different search term.`,
        }
      }

      return { success: true, output: `Search results for "${query}":\n\n${results}` }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      logger.warn({ query, error: msg }, 'Web search failed')
      return { success: false, error: `Search failed: ${msg}` }
    }
  },
})
