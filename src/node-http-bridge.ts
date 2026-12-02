import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { Readable } from 'node:stream'

export async function toNodeRequest(request: Request, urlPath?: string): Promise<IncomingMessage> {
  const url = new URL(request.url)
  const req = new IncomingMessage(new Socket())
  req.method = request.method
  req.url = urlPath ?? (url.pathname + url.search)
  req.headers = {}
  request.headers.forEach((value, key) => { req.headers[key.toLowerCase()] = value })
  // oidc-provider expects host/proto
  if (!req.headers.host) req.headers.host = url.host
  const body = request.method === 'GET' || request.method === 'HEAD' ? null : Buffer.from(await request.arrayBuffer())
  if (body && body.length) {
    req.push(body)
  }
  req.push(null)
  ;(req as any).body = undefined
  return req
}

export function createNodeResponse(): { res: ServerResponse; done: Promise<Response> } {
  const req = new IncomingMessage(new Socket())
  const res = new ServerResponse(req)
  const chunks: Buffer[] = []

  const done = new Promise<Response>((resolve) => {
    const originalWriteHead = res.writeHead.bind(res)
    let status = 200
    let headers: Record<string, string | string[]> = {}

    ;(res as any).writeHead = (statusCode: number, ...args: any[]) => {
      status = statusCode
      if (args.length === 2 && typeof args[0] === 'string') {
        headers['content-type'] = args[0]; Object.assign(headers, args[1] ?? {})
      } else if (args.length === 1) {
        Object.assign(headers, args[0] ?? {})
      }
      return originalWriteHead(statusCode, ...args)
    }

    const originalSetHeader = res.setHeader.bind(res)
    ;(res as any).setHeader = (name: string, value: any) => {
      headers[name.toLowerCase()] = value
      return originalSetHeader(name, value)
    }

    const oldEnd = res.end.bind(res)
    ;(res as any).end = (chunk?: any, ...args: any[]) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      oldEnd(chunk, ...args)
      const h = new Headers()
      for (const [k, v] of Object.entries(headers)) {
        if (Array.isArray(v)) v.forEach(x => h.append(k, String(x)))
        else if (v !== undefined) h.set(k, String(v))
      }
      // also include headers from res.getHeaders()
      const out = res.getHeaders()
      for (const [k, v] of Object.entries(out)) {
        if (v === undefined) continue
        if (Array.isArray(v)) { h.delete(k); v.forEach(x => h.append(k, String(x))) }
        else h.set(k, String(v))
      }
      resolve(new Response(Buffer.concat(chunks), { status: res.statusCode || status, headers: h }))
      return res
    }
  })

  return { res, done }
}
