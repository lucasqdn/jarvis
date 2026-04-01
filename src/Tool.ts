import type { z } from 'zod'
import type { Tool, ToolResult } from './types.js'

export type { Tool, ToolResult }

type BuildToolDef<Input, Output> = {
  name: string
  description: string
  inputSchema: z.ZodType<Input>
  readOnly?: boolean
  call: (args: Input) => Promise<ToolResult<Output>>
}

export function buildTool<Input, Output = string>(
  def: BuildToolDef<Input, Output>,
): Tool<Input, Output> {
  return {
    name: def.name,
    description: def.description,
    inputSchema: def.inputSchema,
    isReadOnly: () => def.readOnly ?? false,
    call: def.call,
  }
}

/**
 * Convert tool's Zod schema to JSON Schema for LLM APIs.
 * Produces a minimal but spec-valid JSON Schema object.
 */
export function toolToJsonSchema(tool: Tool): {
  name: string
  description: string
  input_schema: object
} {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const zodSchema = tool.inputSchema as z.ZodObject<any>
  const shape = zodSchema._def?.shape?.() ?? {}

  const properties: Record<string, { type: string; description?: string }> = {}
  const required: string[] = []

  for (const [key, value] of Object.entries(shape)) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const zodType = value as z.ZodTypeAny
    const isOptional = zodType.isOptional?.() ?? false
    const description = zodType.description

    properties[key] = {
      type: inferJsonType(zodType),
      ...(description ? { description } : {}),
    }

    if (!isOptional) {
      required.push(key)
    }
  }

  return {
    name: tool.name,
    description: tool.description,
    input_schema: {
      type: 'object' as const,
      properties,
      ...(required.length > 0 ? { required } : {}),
    },
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function inferJsonType(zodType: z.ZodTypeAny): string {
  const typeName = zodType._def?.typeName
  switch (typeName) {
    case 'ZodString':
      return 'string'
    case 'ZodNumber':
      return 'number'
    case 'ZodBoolean':
      return 'boolean'
    case 'ZodArray':
      return 'array'
    case 'ZodObject':
      return 'object'
    case 'ZodOptional':
    case 'ZodNullable':
      return inferJsonType(zodType._def.innerType)
    default:
      return 'string'
  }
}
