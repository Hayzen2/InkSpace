// Serves several builds of the app on one origin, so they share browser storage as
// they would after a release. `/?build=<name>` picks the page; every other file is
// taken from the first build that has it, because asset names contain a hash.
//
//   node tests/test-support/build-server.mjs <port> <name>=<dist folder> ...
import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'

const [port, ...args] = process.argv.slice(2)
const builds = new Map(
  args.map((arg) => {
    const at = arg.indexOf('=')
    return [arg.slice(0, at), arg.slice(at + 1)]
  }),
)
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
}

function find(url) {
  if (url.pathname === '/') {
    const name = url.searchParams.get('build') ?? builds.keys().next().value
    return builds.has(name) ? join(builds.get(name), 'index.html') : null
  }
  const path = normalize(decodeURIComponent(url.pathname))
  if (path.includes('..')) return null
  for (const folder of builds.values()) {
    const file = join(folder, path)
    if (existsSync(file) && statSync(file).isFile()) return file
  }
  return null
}

createServer((request, response) => {
  const file = find(new URL(request.url, 'http://localhost'))
  if (!file) return response.writeHead(404).end()
  response.writeHead(200, {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
  })
  response.end(readFileSync(file))
}).listen(Number(port), '127.0.0.1', () =>
  console.log(`Serving ${[...builds.keys()].join(', ')} on ${port}`),
)
