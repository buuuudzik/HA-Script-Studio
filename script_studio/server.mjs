import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {createRuntime} from './runtime.mjs'
import {attachLiveUpdates} from './live-updates.mjs'
import {formatCode, lintCode} from './code-tools.mjs'
import {backupMaxBytes} from './backup-format.mjs'

const appVersion = readFile(new URL('./config.yaml', import.meta.url), 'utf8')
  .then(config => config.match(/^version:\s*["']?([\w.+-]+)/m)?.[1] ?? null)
  .catch(() => null)

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
].map(([url, [path, type]]) => [url, [readFileSync(new URL('./web/' + path, import.meta.url)), type]]))

async function readJSON(request, limit = 8 * 1024 * 1024) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new Error('Oczekiwano application/json.')
  }
  let size = 0
  const chunks = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new Error('Żądanie przekracza dozwolony rozmiar.')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks))
}

export function createApp(runtime, ingress = '172.30.32.2') {
  const server = createServer(async (request, response) => {
    function send(status, body, type = 'application/json') {
      response.writeHead(status, {
        'Content-Type': type + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'",
      })
      response.end(body)
    }
    if (request.socket.remoteAddress !== ingress) return send(403, '{"error":"Forbidden"}')
    try {
      const url = new URL(request.url, 'http://localhost')
      const path = url.pathname
      const method = request.method
      const asset = assets.get(path)
      if (asset && (method === 'GET' || method === 'HEAD')) {
        return send(200, method === 'HEAD' ? undefined : asset[0], asset[1])
      }
      if (method === 'POST' && path === '/api/live-ticket') {
        await readJSON(request, 4096)
        return send(200, JSON.stringify({ticket: live.issueTicket()}))
      }
      if (method === 'GET' && path === '/api/version') return send(200, JSON.stringify({version:await appVersion}))
      if (method === 'GET' && path === '/api/workspace') return send(200, JSON.stringify(runtime.snapshot()))
      if (method === 'GET' && path === '/api/script-categories') {
        return send(200, JSON.stringify(runtime.scriptCategories()))
      }
      if (method === 'PUT' && path === '/api/script-categories') {
        return send(200, JSON.stringify(await runtime.changeScriptCategory(await readJSON(request, 4096))))
      }
      if (method === 'GET' && path === '/api/backup') {
        const backup = JSON.stringify(runtime.exportBackup())
        if (Buffer.byteLength(backup) > backupMaxBytes) {
          return send(400, JSON.stringify({error: 'Kopia przekracza limit 32 MiB.'}))
        }
        return send(200, backup)
      }
      if (method === 'POST' && path === '/api/backup/restore') {
        const revision = await runtime.restoreBackup(await readJSON(request, backupMaxBytes + 1024))
        return send(200, JSON.stringify({revision}))
      }
      if (method === 'GET' && path === '/api/guide') {
        const guide = url.searchParams.get('language') === 'pl' ? './DOCS.md' : './DOCS.en.md'
        return send(200, readFileSync(new URL(guide, import.meta.url)), 'text/plain')
      }
      if (method === 'POST' && (path === '/api/code/lint' || path === '/api/code/format')) {
        const {source, allowReturn} = await readJSON(request, 640 * 1024)
        if (typeof source !== 'string' || source.length > 100000) {
          return send(400, JSON.stringify({error: 'Kod musi zawierać do 100 000 znaków.'}))
        }
        if (path === '/api/code/lint') return send(200, JSON.stringify({issues: lintCode(source, runtime.aliasCatalog(), {allowReturn: allowReturn !== false})}))
        return send(200, JSON.stringify({source: await formatCode(source)}))
      }
      if (method === 'GET' && path === '/api/lifecycle') {
        return send(200, JSON.stringify(runtime.lifecycleStatus()))
      }
      if (method === 'PUT' && path === '/api/lifecycle') {
        return send(200, JSON.stringify(runtime.configureLifecycle(await readJSON(request, 4096))))
      }
      if (method === 'POST' && path === '/api/scripts/restart') {
        const {id} = await readJSON(request, 4096)
        return send(200, JSON.stringify(await runtime.restartScript(id)))
      }
      if (method === 'PUT' && path === '/api/scripts/enabled') {
        const revision = await runtime.setScriptEnabled(await readJSON(request, 4096))
        return send(200, JSON.stringify({revision}))
      }
      if (method === 'GET' && path === '/api/mobile-targets') {
        return send(200, JSON.stringify({targets: await runtime.mobileTargets()}))
      }
      if (method === 'GET' && path === '/api/command-queue') {
        return send(200, JSON.stringify(runtime.commandQueueStatus()))
      }
      if (method === 'PUT' && path === '/api/command-queue') {
        return send(200, JSON.stringify(runtime.configureCommands(await readJSON(request, 4096))))
      }
      if (method === 'GET' && path === '/api/engine') {
        return send(200, JSON.stringify(runtime.engineStatus()))
      }
      if (method === 'PUT' && path === '/api/engine') {
        return send(200, JSON.stringify(await runtime.configureEngine(await readJSON(request, 4096))))
      }
      if (method === 'POST' && path === '/api/engine/reset') {
        const {action} = await readJSON(request, 4096)
        return send(200, JSON.stringify(await runtime.resetEngine(action)))
      }
      if (method === 'GET' && path === '/api/memory') {
        return send(200, JSON.stringify(runtime.memory(url.searchParams.get('id'))))
      }
      if (method === 'POST' && path === '/api/memory/clear') {
        return send(200, JSON.stringify(await runtime.clearMemory(await readJSON(request, 4096))))
      }
      if (method === 'POST' && path === '/api/console/run') {
        return send(200, JSON.stringify(await runtime.runConsole(await readJSON(request, 640 * 1024))))
      }
      if (method === 'GET' && path === '/api/invocations') {
        const hours = url.searchParams.get('hours') === '1' ? 1 : 24
        return send(200, JSON.stringify(runtime.invocationStats(hours, url.searchParams.get('entity'))))
      }
      if (method === 'POST' && path === '/api/invocations/reset') {
        await runtime.resetInvocationStats(await readJSON(request, 4096))
        return send(200, '{"reset":true}')
      }
      if (method === 'GET' && path === '/api/activity') return send(200, JSON.stringify(runtime.activity()))
      if (method === 'POST' && path === '/api/logs/clear') {
        await readJSON(request)
        return send(200, JSON.stringify(runtime.clearLogs()))
      }
      if (method === 'GET' && path === '/api/entities') {
        return send(200, JSON.stringify({entities: await runtime.entities()}))
      }
      if (method === 'GET' && path === '/api/tag-aliases') {
        return send(200, JSON.stringify(runtime.tagMembers(url.searchParams.get('tag'))))
      }
      if (method === 'PUT' && path === '/api/tag-aliases') {
        return send(200, JSON.stringify(await runtime.addTagMembers(await readJSON(request, 96 * 1024))))
      }
      if (method === 'POST' && path === '/api/object-values') {
        return send(200, JSON.stringify(await runtime.setObjectValue(await readJSON(request, 160 * 1024))))
      }
      if (method === 'GET' && path === '/api/object-values') return send(200, JSON.stringify(await runtime.objectValues()))
      if (method === 'PUT' && path === '/api/workspace') {
        const {workspace, revision, rename} = await readJSON(request)
        return send(200, JSON.stringify({revision: await runtime.update(workspace, revision, rename)}))
      }
      if (method === 'POST' && path === '/api/test') {
        return send(200, JSON.stringify(await runtime.test(await readJSON(request))))
      }
      send(404, '{"error":"Nie znaleziono."}')
    } catch (error) {
      send(400, JSON.stringify({error: error.message}))
    }
  })
  const live = attachLiveUpdates(server, runtime, ingress)
  server.closeLive = live.close
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runtime = createRuntime('/data')
  const server = createApp(runtime)
  server.listen(8099, '0.0.0.0')
  const stop = async () => {
    server.closeLive()
    server.close()
    await runtime.stop()
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
  await runtime.start()
}
