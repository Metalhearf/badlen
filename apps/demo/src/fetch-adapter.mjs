// A Nest HTTP adapter with no server: it takes a request as plain data and resolves a reply.
// The routing is a small express look-alike, because Nest and the controllers speak express.
import { AbstractHttpAdapter } from '@nestjs/core';
import { RouterMethodFactory } from '@nestjs/core/internal';
import { StreamableFile } from '@nestjs/common';
import { match } from 'path-to-regexp';
import { stringifySetCookie } from 'cookie';

class MiniApp {
  stack = [];
  use(...args) {
    const [path, ...handlers] = typeof args[0] === 'string' ? args : ['/', ...args];
    for (const fn of handlers) this.stack.push({ method: null, prefix: path, fn });
    return this;
  }
  route(method, path, ...handlers) {
    const test = match(path, { decode: decodeURIComponent });
    for (const fn of handlers) this.stack.push({ method, test, fn });
    return this;
  }
  run(req, res, done) {
    let i = 0;
    const next = (err) => {
      const layer = this.stack[i++];
      if (!layer) return done(err);
      if (layer.method && layer.method !== req.method && layer.method !== 'ALL') return next(err);
      if (layer.test) {
        const found = layer.test(req.path);
        if (!found) return next(err);
        req.params = found.params;
      } else if (
        layer.prefix !== '/' &&
        !(req.path === layer.prefix || req.path.startsWith(`${layer.prefix}/`))
      ) {
        return next(err);
      }
      try {
        const out = err
          ? layer.fn.length === 4
            ? layer.fn(err, req, res, next)
            : next(err)
          : layer.fn.length === 4
            ? next()
            : layer.fn(req, res, next);
        if (out && typeof out.catch === 'function') out.catch(next);
      } catch (e) {
        next(e);
      }
    };
    next();
  }
}
for (const m of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all']) {
  MiniApp.prototype[m] = function (path, ...h) {
    return typeof path === 'function'
      ? this.route(m.toUpperCase(), '{*path}', path, ...h)
      : this.route(m.toUpperCase(), path, ...h);
  };
}

function makeResponse(resolve) {
  const headers = new Headers();
  const res = {
    statusCode: 200,
    headersSent: false,
    locals: {},
    status(code) {
      res.statusCode = code;
      return res;
    },
    setHeader(k, v) {
      headers.delete(k);
      for (const x of [].concat(v)) headers.append(k, String(x));
      return res;
    },
    getHeader: (k) => headers.get(k) ?? undefined,
    removeHeader: (k) => headers.delete(k),
    appendHeader(k, v) {
      headers.append(k, String(v));
      return res;
    },
    header: (k, v) => res.setHeader(k, v),
    set: (k, v) => res.setHeader(k, v),
    vary(k) {
      headers.append('Vary', k);
      return res;
    },
    type: (t) => res.setHeader('Content-Type', t.includes('/') ? t : `application/${t}`),
    cookie(name, value, opts = {}) {
      const o = { path: '/', ...opts };
      if (o.maxAge != null) {
        o.expires = new Date(Date.now() + o.maxAge);
        o.maxAge = Math.floor(o.maxAge / 1000);
      }
      headers.append('Set-Cookie', stringifySetCookie({ name, value: String(value), ...o }));
      return res;
    },
    clearCookie: (name, opts = {}) =>
      res.cookie(name, '', { ...opts, expires: new Date(0), maxAge: undefined }),
    json(body) {
      if (!headers.has('Content-Type'))
        headers.set('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify(body));
    },
    send(body) {
      if (body == null) return res.end();
      if (typeof body === 'object' && !(body instanceof Uint8Array)) return res.json(body);
      return res.end(body);
    },
    end(body) {
      if (res.headersSent) return res;
      res.headersSent = true;
      // Not a Response: a browser's Response constructor drops Set-Cookie, and the session lives in it.
      const empty = res.statusCode === 204 || res.statusCode === 304 || body == null;
      void (empty ? Promise.resolve(new ArrayBuffer(0)) : new Response(body).arrayBuffer()).then(
        (bytes) => resolve({ status: res.statusCode, headers: [...headers], body: bytes }),
      );
      return res;
    },
  };
  return res;
}

export class FetchAdapter extends AbstractHttpAdapter {
  routerMethodFactory = new RouterMethodFactory();
  constructor() {
    super(new MiniApp());
  }

  /** Takes `{ url, method, headers: [name, value][], body }`: a Request would drop the Cookie header. */
  handle(request) {
    const url = new URL(request.url);
    const text = request.body ?? '';
    const headers = Object.fromEntries(request.headers.map(([k, v]) => [k.toLowerCase(), v]));
    const query = {};
    for (const [k, v] of url.searchParams) query[k] = k in query ? [].concat(query[k], v) : v;
    const req = {
      method: request.method,
      url: url.pathname + url.search,
      originalUrl: url.pathname + url.search,
      path: url.pathname,
      headers,
      query,
      params: {},
      ip: '127.0.0.1',
      ips: [],
      protocol: 'http',
      secure: false,
      hostname: url.hostname,
      socket: { remoteAddress: '127.0.0.1' },
      body:
        text && (headers['content-type'] ?? '').includes('json')
          ? JSON.parse(text)
          : text || undefined,
      get: (name) => headers[name.toLowerCase()],
      header: (name) => headers[name.toLowerCase()],
    };
    return new Promise((resolve) => {
      const res = makeResponse(resolve);
      res.req = req;
      this.instance.run(req, res, (err) => {
        if (err) {
          console.error(err);
          res.status(500).json({ statusCode: 500, message: 'Internal server error' });
        } else
          res.status(404).json({ statusCode: 404, message: `Cannot ${req.method} ${req.path}` });
      });
    });
  }

  reply(res, body, statusCode) {
    if (statusCode != null) res.status(statusCode);
    if (body == null) return res.send();
    if (body instanceof StreamableFile) {
      const chunks = [];
      const stream = body.getStream();
      stream.on('data', (c) => chunks.push(c));
      stream.on('end', () => res.end(new Blob(chunks)));
      return;
    }
    return typeof body === 'object' ? res.json(body) : res.send(String(body));
  }
  status(res, code) {
    return res.status(code);
  }
  end(res, message) {
    return res.end(message);
  }
  render() {
    throw new Error('no views in the browser');
  }
  redirect(res, code, url) {
    res.setHeader('Location', url);
    return res.status(code).end();
  }
  setErrorHandler(handler) {
    return this.use(handler);
  }
  setNotFoundHandler(handler) {
    return this.use(handler);
  }
  isHeadersSent(res) {
    return res.headersSent;
  }
  getHeader(res, name) {
    return res.getHeader(name);
  }
  setHeader(res, name, value) {
    return res.setHeader(name, value);
  }
  appendHeader(res, name, value) {
    return res.appendHeader(name, value);
  }
  getRequestHostname(req) {
    return req.hostname;
  }
  getRequestMethod(req) {
    return req.method;
  }
  getRequestUrl(req) {
    return req.originalUrl;
  }
  registerParserMiddleware() {}
  enableCors() {}
  useStaticAssets() {}
  setViewEngine() {}
  initHttpServer() {
    this.httpServer = { address: () => null, once() {}, removeListener() {} };
  }
  listen() {}
  close() {}
  getType() {
    return 'fetch';
  }
  applyVersionFilter(handler) {
    return handler;
  }
  createMiddlewareFactory(method) {
    const verbs = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'ALL', 'OPTIONS', 'HEAD'];
    return (path, callback) =>
      this.instance.route(method == null || method === -1 ? 'ALL' : verbs[method], path, callback);
  }
}
