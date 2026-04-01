import Anthropic from '@anthropic-ai/sdk'
import { toolToJsonSchema } from './Tool.js'
import { getProvider } from './config.js'
import type {
  CompleteEvent,
  ErrorEvent,
  Message,
  Provider,
  QueryEvent,
  QueryParams,
  QueryState,
  StreamEvent,
  Tool,
  ToolCallEvent,
  ToolResultMessage,
} from './types.js'
import { logger } from './utils/logger.js'
import { retryWithBackoff } from './utils/retry.js'

const MAX_TURNS = 20

// --- Anthropic message format helpers ---

function messagesToAnthropicFormat(
  messages: Message[],
): Anthropic.MessageParam[] {
  const result: Anthropic.MessageParam[] = []

  for (const msg of messages) {
    switch (msg.type) {
      case 'user':
        result.push({ role: 'user', content: msg.content })
        break

      case 'assistant':
        result.push({ role: 'assistant', content: msg.content })
        break

      case 'tool_use':
        // Tool use blocks go in assistant messages
        {
          const last = result[result.length - 1]
          const block: Anthropic.ToolUseBlock = {
            type: 'tool_use',
            id: msg.toolUseId,
            name: msg.toolName,
            input: msg.input,
          }
          if (last?.role === 'assistant' && Array.isArray(last.content)) {
            last.content.push(block)
          } else {
            result.push({ role: 'assistant', content: [block] })
          }
        }
        break

      case 'tool_result':
        // Tool result blocks go in user messages
        {
          const block: Anthropic.ToolResultBlockParam = {
            type: 'tool_result',
            tool_use_id: msg.toolUseId,
            content: msg.content,
            is_error: msg.isError,
          }
          const last = result[result.length - 1]
          if (last?.role === 'user' && Array.isArray(last.content)) {
            last.content.push(block)
          } else {
            result.push({ role: 'user', content: [block] })
          }
        }
        break
    }
  }

  return result
}

// --- Ollama API call (OpenAI-compatible) ---

async function callOllama(
  provider: Extract<Provider, { type: 'ollama' }>,
  messages: Message[],
  systemPrompt: string,
  tools: Tool[],
): Promise<{ text: string; toolCalls: Array<{ id: string; name: string; input: Record<string, unknown> }> }> {
  const ollamaMessages: Array<{ role: string; content: string }> = []

  if (systemPrompt) {
    ollamaMessages.push({ role: 'system', content: systemPrompt })
  }

  for (const msg of messages) {
    switch (msg.type) {
      case 'user':
        ollamaMessages.push({ role: 'user', content: msg.content })
        break
      case 'assistant':
        ollamaMessages.push({ role: 'assistant', content: msg.content })
        break
      case 'tool_result':
        ollamaMessages.push({
          role: 'tool',
          content: msg.content,
        })
        break
      case 'tool_use':
        // Skip — handled via tool_result pairing
        break
    }
  }

  const body = {
    model: provider.model,
    messages: ollamaMessages,
    stream: false,
    ...(tools.length > 0
      ? {
          tools: tools.map((t) => ({
            type: 'function',
            function: {
              name: t.name,
              description: t.description,
              parameters: toolToJsonSchema(t).input_schema,
            },
          })),
        }
      : {}),
  }

  const response = await fetch(`${provider.baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    const text = await response.text()
    throw new Error(`Ollama error ${response.status}: ${text}`)
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (await response.json()) as any

  const text: string = data.message?.content ?? ''
  const toolCalls: Array<{ id: string; name: string; input: Record<string, unknown> }> = []

  if (data.message?.tool_calls) {
    for (const tc of data.message.tool_calls) {
      toolCalls.push({
        id: `tool_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        name: tc.function?.name ?? '',
        input: tc.function?.arguments ?? {},
      })
    }
  }

  return { text, toolCalls }
}

// --- Anthropic streaming call ---

async function* callAnthropic(
  provider: Extract<Provider, { type: 'anthropic' }>,
  messages: Message[],
  systemPrompt: string,
  tools: Tool[],
): AsyncGenerator<StreamEvent | { type: 'tool_uses'; calls: Array<{ id: string; name: string; input: Record<string, unknown> }> }> {
  const client = new Anthropic({ apiKey: provider.apiKey })

  const anthropicMessages = messagesToAnthropicFormat(messages)
  const anthropicTools: Anthropic.Tool[] = tools.map((t) => {
    const schema = toolToJsonSchema(t)
    return {
      name: schema.name,
      description: schema.description,
      input_schema: schema.input_schema as Anthropic.Tool['input_schema'],
    }
  })

  const stream = client.messages.stream({
    model: provider.model,
    max_tokens: 4096,
    system: systemPrompt || undefined,
    messages: anthropicMessages,
    ...(anthropicTools.length > 0 ? { tools: anthropicTools } : {}),
  })

  const toolUses: Array<{ id: string; name: string; input: Record<string, unknown> }> = []

  for await (const event of stream) {
    if (event.type === 'content_block_delta') {
      if (event.delta.type === 'text_delta') {
        yield { type: 'stream', text: event.delta.text }
      }
    } else if (event.type === 'content_block_stop') {
      // Handled below when stream ends
    } else if (event.type === 'message_stop') {
      // Stream finished
    }
  }

  const finalMessage = await stream.finalMessage()
  for (const block of finalMessage.content) {
    if (block.type === 'tool_use') {
      toolUses.push({
        id: block.id,
        name: block.name,
        input: block.input as Record<string, unknown>,
      })
    }
  }

  if (toolUses.length > 0) {
    yield { type: 'tool_uses', calls: toolUses }
  }
}

// --- Tool dispatch ---

async function dispatchTool(
  tool: Tool,
  toolUseId: string,
  input: Record<string, unknown>,
): Promise<{ event: ToolCallEvent; resultMessage: ToolResultMessage }> {
  logger.debug({ tool: tool.name, input }, 'Dispatching tool')

  let parsed: unknown
  try {
    parsed = tool.inputSchema.parse(input)
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    const event: ToolCallEvent = {
      type: 'tool_call',
      toolName: tool.name,
      toolUseId,
      input,
      result: { success: false, error: `Invalid input: ${msg}` },
    }
    const resultMessage: ToolResultMessage = {
      type: 'tool_result',
      toolUseId,
      content: `Error: Invalid input: ${msg}`,
      isError: true,
    }
    return { event, resultMessage }
  }

  const result = await tool.call(parsed)
  const event: ToolCallEvent = {
    type: 'tool_call',
    toolName: tool.name,
    toolUseId,
    input,
    result,
  }
  const resultMessage: ToolResultMessage = {
    type: 'tool_result',
    toolUseId,
    content: result.success ? String(result.output) : `Error: ${result.error}`,
    isError: !result.success,
  }

  logger.debug({ tool: tool.name, success: result.success }, 'Tool completed')
  return { event, resultMessage }
}

// --- Main agent loop ---

export async function* query(params: QueryParams): AsyncGenerator<QueryEvent> {
  const provider = getProvider()
  const toolRegistry = new Map(params.tools.map((t) => [t.name, t]))

  let state: QueryState = {
    messages: [...params.messages],
    turnCount: 0,
    retryCount: 0,
  }

  const maxTurns = params.maxTurns ?? MAX_TURNS

  while (state.turnCount < maxTurns) {
    state = { ...state, turnCount: state.turnCount + 1 }
    logger.debug({ turn: state.turnCount, maxTurns }, 'Agent loop turn')

    let assistantText = ''
    const pendingToolUses: Array<{ id: string; name: string; input: Record<string, unknown> }> = []

    try {
      if (provider.type === 'anthropic') {
        // Streaming path
        for await (const event of callAnthropic(
          provider,
          state.messages,
          params.systemPrompt,
          params.tools,
        )) {
          if (event.type === 'stream') {
            assistantText += event.text
            yield event
          } else if (event.type === 'tool_uses') {
            pendingToolUses.push(...event.calls)
          }
        }
      } else {
        // Ollama non-streaming path
        const ollamaResult = await retryWithBackoff(() =>
          callOllama(provider, state.messages, params.systemPrompt, params.tools),
        )
        assistantText = ollamaResult.text
        pendingToolUses.push(...ollamaResult.toolCalls)

        if (assistantText) {
          yield { type: 'stream', text: assistantText } satisfies StreamEvent
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.error({ error, turn: state.turnCount }, 'LLM call failed')
      yield { type: 'error', message, fatal: true } satisfies ErrorEvent
      return
    }

    // Append assistant message to state
    if (assistantText) {
      state = {
        ...state,
        messages: [
          ...state.messages,
          { type: 'assistant', content: assistantText },
        ],
      }
    }

    // If no tool calls, we're done
    if (pendingToolUses.length === 0) {
      yield {
        type: 'complete',
        finalText: assistantText,
      } satisfies CompleteEvent
      return
    }

    // Append tool_use messages
    const toolUseMessages: Message[] = pendingToolUses.map((tc) => ({
      type: 'tool_use' as const,
      toolName: tc.name,
      toolUseId: tc.id,
      input: tc.input,
    }))

    state = {
      ...state,
      messages: [...state.messages, ...toolUseMessages],
    }

    // Dispatch all tool calls
    const toolResultMessages: ToolResultMessage[] = []
    for (const tc of pendingToolUses) {
      const tool = toolRegistry.get(tc.name)
      if (!tool) {
        const notFoundResult: ToolResultMessage = {
          type: 'tool_result',
          toolUseId: tc.id,
          content: `Error: Tool "${tc.name}" not found`,
          isError: true,
        }
        toolResultMessages.push(notFoundResult)
        yield {
          type: 'tool_call',
          toolName: tc.name,
          toolUseId: tc.id,
          input: tc.input,
          result: { success: false, error: `Tool "${tc.name}" not found` },
        } satisfies ToolCallEvent
        continue
      }

      const { event, resultMessage } = await dispatchTool(tool, tc.id, tc.input)
      toolResultMessages.push(resultMessage)
      yield event
    }

    // Append tool results to state
    state = {
      ...state,
      messages: [...state.messages, ...toolResultMessages],
    }
  }

  // Safety net: maxTurns exceeded
  logger.warn({ maxTurns }, 'Max turns reached')
  yield {
    type: 'error',
    message: `Max turns (${maxTurns}) exceeded`,
    fatal: false,
  } satisfies ErrorEvent
}
