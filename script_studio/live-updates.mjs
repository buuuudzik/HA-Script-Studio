import {randomBytes} from 'node:crypto'
import {WebSocket, WebSocketServer} from 'ws'

const topics = new Set(['objects', 'activity', 'statuses', 'none'])

export function attachLiveUpdates(server, runtime, ingress) {
  const wss = new WebSocketServer({noServer: true, maxPayload: 512, perMessageDeflate: false})
  const tickets = new Map()
  const dirtyEntities = new Set()
  let flushTimer
  let activitiesChanged = false
  let workspaceChanged = false
  let closed = false

  function pruneTickets() {
    const now = Date.now()
    for (const [ticket, expiry] of tickets) if (expiry <= now) tickets.delete(ticket)
  }

  function send(client, text) {
    if (client.readyState !== WebSocket.OPEN) return
    if (client.bufferedAmount > 256 * 1024) client.terminate()
    else client.send(text)
  }

  function broadcast(message, topic) {
    let text
    for (const client of wss.clients) {
      if (topic && client.topic !== topic) continue
      text ??= JSON.stringify(message)
      send(client, text)
    }
  }

  function watching(...topics) {
    for (const client of wss.clients) if (topics.includes(client.topic)) return true
    return false
  }

  function statusActivity() {
    return {...runtime.connectionStatus(), statuses: runtime.scriptStatuses()}
  }

  function flush() {
    flushTimer = undefined
    const revision = runtime.workspaceRevision()
    if (workspaceChanged) {
      broadcast({type: 'revision', revision})
      if (watching('objects')) {
        broadcast({type: 'objects', revision, full: true, values: runtime.objectValues()}, 'objects')
      }
    } else if (dirtyEntities.size && watching('objects')) {
      broadcast({type: 'objects', revision, full: false, values: runtime.objectValues(dirtyEntities)}, 'objects')
    }
    if (activitiesChanged) {
      if (watching('activity')) broadcast({type: 'activity', activity: runtime.activity()}, 'activity')
      if (watching('statuses')) broadcast({type: 'activity', activity: statusActivity()}, 'statuses')
    }
    dirtyEntities.clear()
    workspaceChanged = activitiesChanged = false
  }

  const unsubscribe = runtime.subscribeLive((kind, entities) => {
    if (!wss.clients.size) return
    if (kind === 'connection') {
      broadcast({type: 'connection', ...runtime.connectionStatus()})
      return
    }
    if (kind === 'objects') {
      if (!watching('objects')) return
      for (const entity of entities) dirtyEntities.add(entity)
    } else if (kind === 'activity') {
      if (!watching('activity', 'statuses')) return
      activitiesChanged = true
    } else if (kind === 'workspace') workspaceChanged = true
    flushTimer ??= setTimeout(flush, 75)
  })

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, 'http://localhost')
    pruneTickets()
    if (request.socket.remoteAddress !== ingress || url.pathname !== '/api/live' ||
      wss.clients.size >= 32 || !tickets.delete(url.searchParams.get('ticket'))) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    wss.handleUpgrade(request, socket, head, client => {
      client.topic = 'none'
      client.alive = true
      client.on('error', () => client.terminate())
      client.on('pong', () => { client.alive = true })
      client.on('message', data => {
        let message
        try { message = JSON.parse(data.toString()) } catch { client.close(1008); return }
        if (message?.type !== 'watch' || !topics.has(message.topic)) {
          client.close(1008)
          return
        }
        if (client.topic === message.topic) return
        client.topic = message.topic
        if (message.topic === 'objects') {
          send(client, JSON.stringify({type: 'objects', revision: runtime.workspaceRevision(),
            full: true, values: runtime.objectValues()}))
        } else if (message.topic !== 'none') {
          send(client, JSON.stringify({type: 'activity',
            activity: message.topic === 'activity' ? runtime.activity() : statusActivity()}))
        }
      })
      send(client, JSON.stringify({type: 'connection', revision: runtime.workspaceRevision(), ...runtime.connectionStatus()}))
    })
  })

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (!client.alive) client.terminate()
      else if (client.readyState === WebSocket.OPEN) {
        client.alive = false
        client.ping()
      }
    }
  }, 30000)
  heartbeat.unref()

  function close() {
    if (closed) return
    closed = true
    unsubscribe()
    clearTimeout(flushTimer)
    clearInterval(heartbeat)
    tickets.clear()
    for (const client of wss.clients) client.terminate()
    wss.close()
  }
  server.once('close', close)

  function issueTicket() {
    pruneTickets()
    if (tickets.size >= 128) tickets.delete(tickets.keys().next().value)
    const ticket = randomBytes(18).toString('base64url')
    tickets.set(ticket, Date.now() + 30000)
    return ticket
  }
  return {issueTicket, close}
}
