import type { Tool } from '../types.js'
import { LaunchClaudeCodeTool } from './LaunchClaudeCodeTool.js'
import { ObsidianTool } from './ObsidianTool.js'
import { OpenAppTool } from './OpenAppTool.js'
import { ReadFileTool } from './ReadFileTool.js'
import { SearchWebTool } from './SearchWebTool.js'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const tools: Tool<any>[] = [
  OpenAppTool,
  SearchWebTool,
  ReadFileTool,
  LaunchClaudeCodeTool,
  ObsidianTool,
]
