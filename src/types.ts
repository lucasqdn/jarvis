import type { z } from 'zod'

// --- Message types ---

export type UserMessage = {
  type: 'user'
  content: string
}

export type AssistantMessage = {
  type: 'assistant'
  content: string
}

export type ToolUseMessage = {
  type: 'tool_use'
  toolName: string
  toolUseId: string
  input: Record<string, unknown>
}

export type ToolResultMessage = {
  type: 'tool_result'
  toolUseId: string
  content: string
  isError: boolean
}

export type Message =
  | UserMessage
  | AssistantMessage
  | ToolUseMessage
  | ToolResultMessage

// --- Tool types ---

export type ToolResult<T = string> =
  | { success: true; output: T }
  | { success: false; error: string }

export interface Tool<Input = unknown, Output = string> {
  name: string
  description: string
  inputSchema: z.ZodType<Input>
  isReadOnly: () => boolean
  call: (args: Input) => Promise<ToolResult<Output>>
}

// --- Agent loop types ---

export type QueryParams = {
  readonly messages: Message[]
  readonly systemPrompt: string
  readonly tools: Tool[]
  readonly model: string
  readonly maxTurns?: number
}

export type QueryState = {
  messages: Message[]
  turnCount: number
  retryCount: number
}

// --- Query event types (yielded by agent loop) ---

export type StreamEvent = {
  type: 'stream'
  text: string
}

export type ToolCallEvent = {
  type: 'tool_call'
  toolName: string
  toolUseId: string
  input: Record<string, unknown>
  result: ToolResult
}

export type CompleteEvent = {
  type: 'complete'
  finalText: string
}

export type ErrorEvent = {
  type: 'error'
  message: string
  fatal: boolean
}

export type QueryEvent = StreamEvent | ToolCallEvent | CompleteEvent | ErrorEvent

// --- Provider config ---

export type AnthropicProvider = {
  type: 'anthropic'
  apiKey: string
  model: string
}

export type OllamaProvider = {
  type: 'ollama'
  baseUrl: string
  model: string
}

export type Provider = AnthropicProvider | OllamaProvider

// --- Daemon state (for TUI) ---

export type DaemonMode = 'idle' | 'listening' | 'thinking' | 'speaking'

export type DaemonState = {
  mode: DaemonMode
  transcript: string
  partialResponse: string
}
