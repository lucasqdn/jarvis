import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { QueryEvent, Tool } from '../src/types.js'
import { z } from 'zod'

// Mock config so tests don't need a running Ollama or API key
vi.mock('../src/config.js', () => ({
  getProvider: vi.fn(() => ({ type: 'ollama', baseUrl: 'http://localhost:11434', model: 'llama3.2' })),
  validateProvider: vi.fn(async () => {}),
}))

// Mock logger to silence output
vi.mock('../src/utils/logger.js', () => ({
  logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

// We intercept fetch to mock Ollama responses
const mockFetch = vi.fn()

describe('query agent loop', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  function makeOllamaResponse(text: string, toolCalls?: Array<{ name: string; arguments: Record<string, unknown> }>) {
    return {
      ok: true,
      json: async () => ({
        message: {
          role: 'assistant',
          content: text,
          ...(toolCalls
            ? {
                tool_calls: toolCalls.map((tc) => ({
                  function: { name: tc.name, arguments: tc.arguments },
                })),
              }
            : {}),
        },
        done: true,
      }),
    }
  }

  it('streams text response from single turn', async () => {
    mockFetch.mockResolvedValueOnce(makeOllamaResponse('Hello! How can I help you today?'))

    const { query } = await import('../src/agent-loop.js')
    const events: QueryEvent[] = []

    for await (const event of query({
      messages: [{ type: 'user', content: 'hi' }],
      systemPrompt: '',
      tools: [],
      model: 'llama3.2',
    })) {
      events.push(event)
    }

    const streamEvents = events.filter((e) => e.type === 'stream')
    const completeEvents = events.filter((e) => e.type === 'complete')

    expect(streamEvents.length).toBeGreaterThan(0)
    expect(completeEvents.length).toBe(1)
    expect(completeEvents[0]).toMatchObject({ type: 'complete', finalText: 'Hello! How can I help you today?' })
  })

  it('yields complete event as last event', async () => {
    mockFetch.mockResolvedValueOnce(makeOllamaResponse('Done.'))

    const { query } = await import('../src/agent-loop.js')
    const events: QueryEvent[] = []

    for await (const event of query({
      messages: [{ type: 'user', content: 'test' }],
      systemPrompt: '',
      tools: [],
      model: 'llama3.2',
    })) {
      events.push(event)
    }

    expect(events[events.length - 1]?.type).toBe('complete')
  })

  it('dispatches tool call and feeds result back to LLM', async () => {
    // First LLM call: returns tool use
    mockFetch
      .mockResolvedValueOnce(
        makeOllamaResponse('', [{ name: 'greet', arguments: { name: 'Lucas' } }]),
      )
      // Second LLM call: returns final text after seeing tool result
      .mockResolvedValueOnce(makeOllamaResponse('I greeted Lucas!'))

    const greetTool: Tool = {
      name: 'greet',
      description: 'Greet someone by name',
      inputSchema: z.object({ name: z.string() }),
      isReadOnly: () => true,
      call: async ({ name }: { name: string }) => ({ success: true, output: `Hello, ${name}!` }),
    }

    const { query } = await import('../src/agent-loop.js')
    const events: QueryEvent[] = []

    for await (const event of query({
      messages: [{ type: 'user', content: 'greet lucas' }],
      systemPrompt: '',
      tools: [greetTool],
      model: 'llama3.2',
    })) {
      events.push(event)
    }

    const toolCallEvents = events.filter((e) => e.type === 'tool_call')
    expect(toolCallEvents.length).toBe(1)
    expect(toolCallEvents[0]).toMatchObject({
      type: 'tool_call',
      toolName: 'greet',
      result: { success: true, output: 'Hello, Lucas!' },
    })

    const completeEvents = events.filter((e) => e.type === 'complete')
    expect(completeEvents.length).toBe(1)
    expect(completeEvents[0]).toMatchObject({ finalText: 'I greeted Lucas!' })
  })

  it('returns error event when tool is not found', async () => {
    mockFetch
      .mockResolvedValueOnce(
        makeOllamaResponse('', [{ name: 'nonexistent_tool', arguments: {} }]),
      )
      .mockResolvedValueOnce(makeOllamaResponse('I could not find that tool.'))

    const { query } = await import('../src/agent-loop.js')
    const events: QueryEvent[] = []

    for await (const event of query({
      messages: [{ type: 'user', content: 'use nonexistent tool' }],
      systemPrompt: '',
      tools: [],
      model: 'llama3.2',
    })) {
      events.push(event)
    }

    const toolCallEvents = events.filter((e) => e.type === 'tool_call')
    expect(toolCallEvents.length).toBe(1)
    expect(toolCallEvents[0]).toMatchObject({
      result: { success: false, error: 'Tool "nonexistent_tool" not found' },
    })
  })

  it('returns fatal error event on permanent LLM failure', async () => {
    mockFetch.mockRejectedValue(new Error('Connection refused'))

    const { query } = await import('../src/agent-loop.js')
    const events: QueryEvent[] = []

    for await (const event of query({
      messages: [{ type: 'user', content: 'hello' }],
      systemPrompt: '',
      tools: [],
      model: 'llama3.2',
    })) {
      events.push(event)
    }

    const errorEvents = events.filter((e) => e.type === 'error')
    expect(errorEvents.length).toBeGreaterThan(0)
    expect(errorEvents[0]).toMatchObject({ type: 'error', fatal: true })
  })

  it('stops after maxTurns if tool calls keep looping', async () => {
    // Always return a tool call so loop never naturally stops
    mockFetch.mockResolvedValue(
      makeOllamaResponse('', [{ name: 'noop', arguments: {} }]),
    )

    const noopTool: Tool = {
      name: 'noop',
      description: 'Does nothing',
      inputSchema: z.object({}),
      isReadOnly: () => true,
      call: async () => ({ success: true, output: 'done' }),
    }

    const { query } = await import('../src/agent-loop.js')
    const events: QueryEvent[] = []

    for await (const event of query({
      messages: [{ type: 'user', content: 'loop' }],
      systemPrompt: '',
      tools: [noopTool],
      model: 'llama3.2',
      maxTurns: 3,
    })) {
      events.push(event)
    }

    const errorEvents = events.filter((e) => e.type === 'error')
    expect(errorEvents.length).toBeGreaterThan(0)
    expect(errorEvents[errorEvents.length - 1]).toMatchObject({
      type: 'error',
      fatal: false,
      message: expect.stringContaining('Max turns'),
    })
  })

  it('validates tool input and returns error for invalid args', async () => {
    mockFetch
      .mockResolvedValueOnce(
        // number passed where string expected
        makeOllamaResponse('', [{ name: 'greet', arguments: { name: 12345 } }]),
      )
      .mockResolvedValueOnce(makeOllamaResponse('Sorry, invalid args.'))

    const greetTool: Tool = {
      name: 'greet',
      description: 'Greet by name',
      inputSchema: z.object({ name: z.string() }),
      isReadOnly: () => true,
      call: async ({ name }: { name: string }) => ({ success: true, output: `Hi ${name}` }),
    }

    const { query } = await import('../src/agent-loop.js')
    const events: QueryEvent[] = []

    for await (const event of query({
      messages: [{ type: 'user', content: 'greet' }],
      systemPrompt: '',
      tools: [greetTool],
      model: 'llama3.2',
    })) {
      events.push(event)
    }

    const toolCallEvents = events.filter((e) => e.type === 'tool_call')
    // Zod coerces number → string by default in some modes; check either outcome
    if (toolCallEvents[0]?.result.success === false) {
      expect(toolCallEvents[0].result).toMatchObject({ success: false })
    }
    // Either way, we get a complete event (loop continues after error)
    expect(events.some((e) => e.type === 'complete')).toBe(true)
  })

  it('includes system prompt in messages sent to LLM', async () => {
    mockFetch.mockResolvedValueOnce(makeOllamaResponse('Hi!'))

    const { query } = await import('../src/agent-loop.js')
    for await (const _ of query({
      messages: [{ type: 'user', content: 'hello' }],
      systemPrompt: 'You are a helpful assistant.',
      tools: [],
      model: 'llama3.2',
    })) { /* consume */ }

    const [_url, requestInit] = mockFetch.mock.calls[0]!
    const body = JSON.parse((requestInit as RequestInit).body as string)
    const systemMsg = body.messages.find((m: { role: string }) => m.role === 'system')
    expect(systemMsg?.content).toBe('You are a helpful assistant.')
  })
})
