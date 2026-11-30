export function createLiveClient(api, onFrame, onDisconnect) {
  let socket
  let retry
  let delay = 1000
  let topic = 'none'
  let stopped = true
  let generation = 0

  function sendTopic() {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({type: 'watch', topic}))
  }

  function reconnect() {
    if (stopped) return
    onDisconnect()
    clearTimeout(retry)
    retry = setTimeout(() => connect(generation), delay)
    delay = Math.min(delay * 2, 30000)
  }

  async function connect(attempt) {
    try {
      const {ticket} = await api('live-ticket', 'POST', {})
      if (stopped || attempt !== generation) return
      const url = new URL('api/live', location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      url.searchParams.set('ticket', ticket)
      const current = new WebSocket(url)
      socket = current
      current.addEventListener('open', () => {
        delay = 1000
        sendTopic()
      })
      current.addEventListener('message', ({data}) => {
        if (socket !== current) return
        try { onFrame(JSON.parse(data)) } catch (error) { console.error(error) }
      })
      current.addEventListener('close', () => {
        if (socket !== current) return
        socket = undefined
        reconnect()
      })
      current.addEventListener('error', () => current.close())
    } catch {
      if (attempt === generation) reconnect()
    }
  }

  return {
    start() {
      if (!stopped) return
      stopped = false
      connect(++generation)
    },
    stop() {
      stopped = true
      generation++
      clearTimeout(retry)
      const current = socket
      socket = undefined
      current?.close()
    },
    watch(next) {
      if (topic === next) return
      topic = next
      sendTopic()
    },
    get connected() {
      return socket?.readyState === WebSocket.OPEN
    },
  }
}
