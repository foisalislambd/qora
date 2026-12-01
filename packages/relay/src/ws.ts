import { createHash } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

export interface WsConnection {
  send(text: string): void
  close(code?: number, reason?: string): void
  ping(): void
  readonly open: boolean
  onmessage?: (text: string) => void
  onclose?: (code: number, reason: string) => void
  onpong?: () => void
}

/** Minimal RFC 6455 server-side WebSocket (text frames, ping/pong, close, fragmentation). */
export function acceptWebSocket(req: IncomingMessage, socket: Duplex, head: Buffer, maxPayload = 1 << 20): WsConnection | null {
  const key = req.headers['sec-websocket-key']
  if (req.headers.upgrade?.toLowerCase() !== 'websocket' || typeof key !== 'string') {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
    return null
  }
  const accept = createHash('sha1')
    .update(key + GUID)
    .digest('base64')
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`)
  let open = true
  let buf: Buffer = head.length ? Buffer.from(head) : Buffer.alloc(0)
  let fragments: Buffer[] = []
  let fragOpcode = 0

  const frame = (opcode: number, payload: Buffer) => {
    const len = payload.length
    let header: Buffer
    if (len < 126) header = Buffer.from([0x80 | opcode, len])
    else if (len < 65536) {
      header = Buffer.alloc(4)
      header[0] = 0x80 | opcode
      header[1] = 126
      header.writeUInt16BE(len, 2)
    } else {
      header = Buffer.alloc(10)
      header[0] = 0x80 | opcode
      header[1] = 127
      header.writeBigUInt64BE(BigInt(len), 2)
    }
    socket.write(Buffer.concat([header, payload]))
  }

  const conn: WsConnection = {
    get open() {
      return open
    },
    send(text) {
      if (open) frame(0x1, Buffer.from(text, 'utf8'))
    },
    ping() {
      if (open) frame(0x9, Buffer.alloc(0))
    },
    close(code = 1000, reason = '') {
      if (!open) return
      const p = Buffer.alloc(2 + Buffer.byteLength(reason))
      p.writeUInt16BE(code, 0)
      p.write(reason, 2)
      frame(0x8, p)
      open = false
      socket.end()
      conn.onclose?.(code, reason)
    },
  }

  const parse = () => {
    while (buf.length >= 2) {
      const b0 = buf[0]!
      const b1 = buf[1]!
      const fin = (b0 & 0x80) !== 0
      const opcode = b0 & 0x0f
      const masked = (b1 & 0x80) !== 0
      let len = b1 & 0x7f
      let off = 2
      if (len === 126) {
        if (buf.length < 4) return
        len = buf.readUInt16BE(2)
        off = 4
      } else if (len === 127) {
        if (buf.length < 10) return
        const big = buf.readBigUInt64BE(2)
        if (big > BigInt(maxPayload)) return conn.close(1009, 'Message too big')
        len = Number(big)
        off = 10
      }
      if (len > maxPayload) return conn.close(1009, 'Message too big')
      if (!masked) return conn.close(1002, 'Client frames must be masked')
      if (buf.length < off + 4 + len) return
      const mask = buf.subarray(off, off + 4)
      const payload = Buffer.from(buf.subarray(off + 4, off + 4 + len))
      for (let i = 0; i < payload.length; i++) payload[i]! ^= mask[i & 3]!
      buf = buf.subarray(off + 4 + len)

      if (opcode === 0x8) {
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005
        if (open) {
          frame(0x8, payload.subarray(0, 2))
          open = false
          socket.end()
          conn.onclose?.(code, payload.subarray(2).toString())
        }
        return
      }
      if (opcode === 0x9) {
        frame(0xa, payload)
        continue
      }
      if (opcode === 0xa) {
        conn.onpong?.()
        continue
      }
      if (opcode === 0x1 || opcode === 0x2) {
        fragOpcode = opcode
        fragments = [payload]
      } else if (opcode === 0x0) fragments.push(payload)
      else return conn.close(1002, 'Unknown opcode')
      if (fin) {
        const data = Buffer.concat(fragments)
        fragments = []
        if (fragOpcode === 0x1 || fragOpcode === 0x2) conn.onmessage?.(data.toString('utf8'))
      }
    }
  }

  socket.on('data', (chunk: Buffer) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk
    try {
      parse()
    } catch {
      conn.close(1002, 'Protocol error')
    }
  })
  const onEnd = () => {
    if (open) {
      open = false
      conn.onclose?.(1006, '')
    }
  }
  socket.on('close', onEnd)
  socket.on('error', onEnd)
  if (buf.length) queueMicrotask(parse)
  return conn
}
