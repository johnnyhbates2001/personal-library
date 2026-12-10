import type { Env } from '../env'

export interface RouteContext {
  request: Request
  env: Env
  ctx: ExecutionContext
  url: URL
  params: Record<string, string>
}

export type Handler = (context: RouteContext) => Promise<Response> | Response

interface Route {
  method: string
  segments: string[]
  handler: Handler
}

/** Small dependency-free router: exact segments or `:param` segments. */
export class Router {
  private routes: Route[] = []

  private add(method: string, pattern: string, handler: Handler) {
    this.routes.push({ method, segments: pattern.split('/').filter(Boolean), handler })
  }

  get(pattern: string, handler: Handler) {
    this.add('GET', pattern, handler)
  }
  post(pattern: string, handler: Handler) {
    this.add('POST', pattern, handler)
  }
  put(pattern: string, handler: Handler) {
    this.add('PUT', pattern, handler)
  }
  patch(pattern: string, handler: Handler) {
    this.add('PATCH', pattern, handler)
  }
  delete(pattern: string, handler: Handler) {
    this.add('DELETE', pattern, handler)
  }

  /** Returns the matching route, or which methods the path supports (for 405s). */
  match(method: string, pathname: string): { handler: Handler; params: Record<string, string> } | { allowed: string[] } {
    const segments = pathname.split('/').filter(Boolean)
    const allowed: string[] = []
    for (const route of this.routes) {
      if (route.segments.length !== segments.length) continue
      const params: Record<string, string> = {}
      let matched = true
      for (let i = 0; i < segments.length; i++) {
        const routeSegment = route.segments[i]
        if (routeSegment.startsWith(':')) {
          try {
            params[routeSegment.slice(1)] = decodeURIComponent(segments[i])
          } catch {
            matched = false
            break
          }
        } else if (routeSegment !== segments[i]) {
          matched = false
          break
        }
      }
      if (!matched) continue
      if (route.method === method) return { handler: route.handler, params }
      allowed.push(route.method)
    }
    return { allowed }
  }
}
