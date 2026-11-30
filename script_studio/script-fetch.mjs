const maxBodyBytes = 1024 * 1024
export const maxFetchCalls = 20

export async function fetchForScript({url, method, headers, body, redirect}, signal, preview) {
  const target = new URL(url)
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) {
    throw new TypeError('fetch() wymaga adresu HTTP lub HTTPS bez danych logowania w URL.')
  }
  if (body !== undefined && (typeof body !== 'string' || Buffer.byteLength(body) > maxBodyBytes)) {
    throw new TypeError('fetch() przyjmuje treść tekstową o rozmiarze do 1 MiB.')
  }
  if (preview) {
    preview(method + ' ' + target.origin)
    return {status: 204, statusText: '', headers: [], body: null, url: '', redirected: false}
  }
  const response = await fetch(target, {
    method, headers, body, redirect,
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  })
  const info = {status: response.status, statusText: response.statusText, headers: Array.from(response.headers),
    body: null, url: response.url, redirected: response.redirected}
  if (!response.body) return info

  const buffers = []
  let length = 0
  for await (const chunk of response.body) {
    length += chunk.byteLength
    if (length > maxBodyBytes) throw new RangeError('Odpowiedź fetch() przekracza 1 MiB.')
    buffers.push(chunk)
  }
  return {...info, body: Buffer.concat(buffers, length)}
}
