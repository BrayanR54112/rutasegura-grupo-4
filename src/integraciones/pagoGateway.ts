import { HttpError, postJson } from './http';

export type ResultadoPago = 'APROBADO' | 'RECHAZADO';

export interface PagoGateway {
  /** Lanza un error si la pasarela no responde a tiempo o responde con un error HTTP. */
  cobrar(reservaId: string, valor: number, tarjeta: string): Promise<ResultadoPago>;
}

export class HttpPagoGateway implements PagoGateway {
  constructor(private readonly baseUrl: string, private readonly timeoutMs: number) {}

  async cobrar(reservaId: string, valor: number, tarjeta: string): Promise<ResultadoPago> {
    const r = await postJson<{ resultado: string }>(`${this.baseUrl}/pagos`, { reservaId, valor, tarjeta }, this.timeoutMs);
    if (r.status !== 200) throw new HttpError(r.status, 'Error en la pasarela de pagos');
    return r.data?.resultado === 'APROBADO' ? 'APROBADO' : 'RECHAZADO';
  }
}
