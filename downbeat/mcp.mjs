// MCP over stdio. Keep stdout exclusively for line-delimited JSON-RPC.
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { loadBlood } from './public/sequence.mjs'
import { ProjectError, Store } from './backend/store.mjs'
import { call, tools } from './backend/tools.mjs'

await loadBlood()
const store = new Store()
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
let initialized = false

function error(code, message) {
  return { error: { code, message } }
}

function result(value, isError = false) {
  return {
    result: {
      content: [{ type: 'text', text: JSON.stringify(value) }],
      structuredContent: value, isError
    }
  }
}

function dispatch({ method, params }) {
  if (method === 'ping') return { result: {} }
  if (method === 'initialize') {
    if (typeof params?.protocolVersion !== 'string') return error(-32602, 'Missing protocolVersion')
    initialized = true
    return {
      result: {
        protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'downbeat', version: '1.0.0' },
        instructions: 'Inspect a project before editing it. Use zero-based scene, track, scale degree and step indices. All edits are saved as new revisions. Use dryRun or fork_project to explore alternatives.'
      }
    }
  }
  if (!initialized) return error(-32002, 'Initialize first')
  if (method === 'tools/list') return { result: { tools } }
  if (method !== 'tools/call') return error(-32601, 'Method not found')
  if (!tools.some(tool => tool.name === params?.name)) return error(-32602, 'Unknown tool')
  try {
    return result(call(store, params.name, params.arguments === undefined ? {} : params.arguments))
  } catch (cause) {
    if (cause instanceof ProjectError) {
      return result({ error: cause.message, status: cause.status, revision: cause.revision }, true)
    }
    console.error(cause)
    return error(-32603, 'Downbeat could not complete the request')
  }
}

function handle(line) {
  const response = { jsonrpc: '2.0', id: null }
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return { ...response, ...error(-32700, 'Parse error') }
  }
  if (message?.jsonrpc !== '2.0' || typeof message.method !== 'string' ||
      (message.id !== undefined && !Number.isSafeInteger(message.id) && typeof message.id !== 'string')) {
    return { ...response, ...error(-32600, 'Invalid request') }
  }
  if (message.id === undefined) return // notifications never generate responses
  return { ...response, id: message.id, ...dispatch(message) }
}

try {
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (!line.trim()) continue
    const response = handle(line)
    if (response && !process.stdout.write(JSON.stringify(response) + '\n')) await once(process.stdout, 'drain')
  }
} finally {
  store.close()
}
