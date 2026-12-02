import http from 'node:http';
import https from 'node:https';

export class TimeoutError extends Error {
  constructor(mensaje: string) { super(mensaje); this.name = 'TimeoutError'; }
}

export class HttpError extends Error {
  constructor(public readonly status: number, mensaje: string) { super(mensaje); this.name = 'HttpError'; }
}

export interface RespuestaHttp<T> { status: number; data: T; }

/** POST con cuerpo JSON. Usa node:http, por lo que nock y msw pueden interceptarlo en las pruebas. */
export function postJson<T>(url: string, body: unknown, timeoutMs: number,
    headers: Record<string, string> = {}): Promise<RespuestaHttp<T>> {
  return new Promise((resolve, reject) => {
    const destino = new URL(url);
    const payload = JSON.stringify(body);
    const cliente = destino.protocol === 'https:' ? https : http;
    const req = cliente.request(destino, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload), ...headers },
    }, (res) => {
      let crudo = '';
      res.setEncoding('utf8');
      res.on('data', (parte: string) => { crudo += parte; });
      res.on('end', () => {
        let data: unknown = null;
        try { data = crudo ? JSON.parse(crudo) : null; } catch { data = crudo; }
        resolve({ status: res.statusCode ?? 0, data: data as T });
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new TimeoutError(`Sin respuesta en ${timeoutMs} ms`)));
    req.on('error', reject);
    req.end(payload);
  });
}
