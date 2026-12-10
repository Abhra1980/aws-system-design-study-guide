// A tiny, dependency-free router: "GET /v1/links/:code" style patterns.
// It works on a normalised request object, so the same routes serve both the
// local node:http server and the API Gateway -> Lambda adapter.

function compile(pattern) {
  const names = [];
  const source = pattern
    .split('/')
    .map((part) => {
      if (part.startsWith(':')) {
        names.push(part.slice(1));
        return '([^/]+)';
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp(`^${source}/?$`), names };
}

export class Router {
  constructor() {
    this.routes = [];
  }

  /**
   * @param {string|string[]} methods e.g. "GET" or ["GET", "HEAD"]
   * @param {string} pattern          e.g. "/v1/links/:code"
   * @param {(req: object) => Promise<object>} handler
   */
  add(methods, pattern, handler) {
    const { regex, names } = compile(pattern);
    this.routes.push({ methods: [].concat(methods).map((m) => m.toUpperCase()), pattern, regex, names, handler });
    return this;
  }

  /**
   * Find the handler for a request.
   * @returns {{handler: Function, params: object, pattern: string} | {allowed: string[]} | null}
   *   a match, or the allowed methods (405), or null (404)
   */
  match(method, path) {
    const allowed = new Set();
    for (const route of this.routes) {
      const m = route.regex.exec(path);
      if (!m) continue;
      if (!route.methods.includes(method.toUpperCase())) {
        route.methods.forEach((x) => allowed.add(x));
        continue;
      }
      const params = {};
      route.names.forEach((name, i) => {
        try {
          params[name] = decodeURIComponent(m[i + 1]);
        } catch {
          params[name] = m[i + 1];
        }
      });
      return { handler: route.handler, params, pattern: route.pattern };
    }
    return allowed.size ? { allowed: [...allowed] } : null;
  }
}
