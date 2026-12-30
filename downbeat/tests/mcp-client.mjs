import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

export function session(t) {
  const home = mkdtempSync(join(tmpdir(), 'downbeat-test-'))
  const children = []
  t.after(async () => {
    for (const proc of children) {
      if (proc.exitCode !== null || proc.signalCode !== null) continue
      const stopped = once(proc, 'exit')
      proc.kill()
      await stopped
    }
    rmSync(home, { recursive: true, force: true })
  })
  function run(script) {
    const proc = spawn(process.execPath, [script], {
      cwd: new URL('../', import.meta.url),
      env: { ...process.env, DOWNBEAT_HOME: home, PORT: '0' },
      stdio: ['pipe', 'pipe', 'inherit']
    })
    children.push(proc)
    const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
    return {
      write: line => proc.stdin.write(line + '\n'),
      read: async () => (await lines.next()).value
    }
  }
  return { run, home }
}

export async function connect(run) {
  const { write, read } = run('mcp.mjs')
  let serial = 0
  async function rpc(method, params) {
    const id = String(++serial)
    write(JSON.stringify({ jsonrpc: '2.0', method, id, params }))
    const response = JSON.parse(await read())
    assert.equal(response.jsonrpc, '2.0')
    assert.equal(response.id, id)
    return response
  }
  async function call(name, args, errorStatus) {
    const response = await rpc('tools/call', { name, arguments: args })
    assert.ok(response.result, JSON.stringify(response.error))
    const { structuredContent, content, isError } = response.result
    assert.deepEqual(structuredContent, JSON.parse(content[0].text))
    assert.equal(isError, Boolean(errorStatus), content[0].text)
    if (errorStatus) assert.equal(structuredContent.status, errorStatus)
    return structuredContent
  }
  const { result } = await rpc('initialize', {
    protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' }
  })
  assert.equal(result.protocolVersion, '2025-11-25')
  assert.ok(result.capabilities.tools)
  write('{"jsonrpc":"2.0","method":"notifications/initialized"}')
  return { rpc, call, read, write }
}

// Zero-valued 16-bit mono PCM, a valid WAV fixture with no external assets.
export function silence(frames) {
  const data = Buffer.alloc(44 + frames * 2)
  data.write('RIFF')
  data.writeUInt32LE(data.length - 8, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(44100, 24)
  data.writeUInt32LE(88200, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(data.length - 44, 40)
  return 'data:audio/wav;base64,' + data.toString('base64')
}
