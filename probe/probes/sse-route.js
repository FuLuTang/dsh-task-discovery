/**
 * 探针 9：sse-route
 * ctx.webServer.register 一个前缀路由 /td-probe：/td-probe/ping 返回 JSON，/td-probe/stream 为 SSE（每秒 1 条，共 3 条后结束）。
 * 路由保持注册到插件卸载。处理器被访问时会把命中信息合并写进 results.json 的 sse-route.hits。
 *
 * 源码出处（dsh-host-webserver/src/index.ts）：
 * - WebRoute {kind:'exact'|'prefix', path（无尾斜杠）, handler(req: IncomingMessage, res: ServerResponse, peer?), auth?}：:113-125
 * - auth 取值 WebAuthPolicy = 'anonymous' | 'required' | 'deny'，或同步函数 (WebAuthRequest) => WebAuthPolicy；缺省 'required'：:94-108、:780-782
 *   'required' 时没有活 Peer 返回 503；'deny' 恒 403
 * - register 返回同步 disposer；同 (kind, path) 重复注册抛错：:514-527
 * - 处理器直接拿原生 node:http 的 req/res（:641-643），可长时间持有响应（SSE）
 * - 可选 gzip（config.compression，默认 'none'）：:193-196；开启时 SSE 需 res.flush?.()
 */
import { IncomingMessage, ServerResponse } from 'node:http'
import { log, patchResult, service, errInfo } from '../lib/util.js'

export default async function sseRoute(pc) {
  const { ctx, rec, state } = pc
  const web = service(ctx, 'webServer')
  if (web === undefined) throw new Error('缺少 webServer 服务')
  if (state.sseRegistered) {
    rec.check('路由已在本次 apply 中注册过（保持到卸载）', true, state.sseRegistered)
    return { ok: true, conclusion: '路由已注册，无需重复注册。浏览器访问 /td-probe/ping 与 /td-probe/stream 验证。' }
  }
  const hits = []
  const recordHit = (hit) => {
    hits.push(hit)
    if (hits.length > 20) hits.shift()
    void patchResult('sse-route', { hits: [...hits] })
    void log('[sse-route] hit', hit)
  }
  const handler = async (req, res, peer) => {
    try {
      const url = new URL(req.url ?? '/', 'http://x')
      const hit = {
        at: new Date().toISOString(),
        path: url.pathname,
        method: req.method,
        reqIsIncomingMessage: req instanceof IncomingMessage,
        resIsServerResponse: res instanceof ServerResponse,
        peerPresent: peer !== undefined,
        peerKeys: peer ? Object.keys(peer).slice(0, 12) : [],
        acceptEncoding: req.headers['accept-encoding'] ?? null,
      }
      recordHit(hit)
      if (url.pathname.endsWith('/ping')) {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ ok: true, ...hit }))
        return
      }
      if (url.pathname.endsWith('/stream')) {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
          'x-accel-buffering': 'no',
        })
        res.flushHeaders?.()
        let n = 0
        let timer
        const stop = () => { if (timer) clearInterval(timer); timer = undefined }
        res.on('close', stop)
        timer = setInterval(() => {
          try {
            n++
            res.write(`id: ${n}\nevent: tick\ndata: ${JSON.stringify({ n, at: new Date().toISOString() })}\n\n`)
            res.flush?.()
            if (n >= 3) { stop(); res.write('event: done\ndata: {}\n\n'); res.end() }
          } catch (e) { stop(); try { res.destroy() } catch { /* ignore */ } void log('[sse-route] 写入失败', errInfo(e)) }
        }, 1000)
        return
      }
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('td-probe: try /td-probe/ping or /td-probe/stream')
    } catch (e) {
      void log('[sse-route] handler 异常', errInfo(e))
      try { if (!res.headersSent) res.writeHead(500); res.end() } catch { /* ignore */ }
    }
  }
  const reg = await rec.try("webServer.register({kind:'prefix', path:'/td-probe', handler})（auth 缺省=required）", async () => {
    const dispose = web.register({ kind: 'prefix', path: '/td-probe', handler })
    // 路由保持到插件卸载
    state.cleanups.push(() => { dispose() })
    state.sseRegistered = { at: new Date().toISOString() }
    return { returnedType: typeof dispose, origin: safeOrigin(web) }
  })
  rec.note('auth 可选值（读源码）', "'anonymous' | 'required'（缺省）| 'deny'，或 (req: WebAuthRequest) => 上述之一；required 无活 Peer 时 503")
  rec.note('req/res 类型（读源码）', 'handler(req: node:http IncomingMessage, res: ServerResponse, peer?: PeerScope)——原生 Node 对象；实际命中时 hits[] 会记录 instanceof 检查结果')
  return {
    ok: reg.ok,
    conclusion: reg.ok
      ? '路由已注册，register 返回同步 disposer。请在已登录的浏览器访问 /td-probe/ping（JSON）和 /td-probe/stream（SSE，3 条后结束），然后看 results.json 里 sse-route.hits。'
      : '注册失败，退路：轮询。',
  }
}

function safeOrigin(web) {
  try { return web.getOrigin() } catch (e) { return `getOrigin 失败：${String(e?.message ?? e)}` }
}
