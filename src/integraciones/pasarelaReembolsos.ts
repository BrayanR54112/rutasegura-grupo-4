import { HttpError, postJson } from './http';

export interface PasarelaReembolsos {
  /** Lanza un error ante rechazo, error HTTP o falta de respuesta. */
  reembolsar(reservaId: string, valor: number, idempotencyKey: string): Promise<'PAGADO'>;
}

export class HttpPasarelaReembolsos implements PasarelaReembolsos {
  constructor(private readonly baseUrl: string, private readonly timeoutMs: number) {}

  async reembolsar(reservaId: string, valor: number, idempotencyKey: string): Promise<'PAGADO'> {
    const r = await postJson<unknown>(`${this.baseUrl}/reembolsos`, { reservaId, valor },
      this.timeoutMs, { 'Idempotency-Key': idempotencyKey });
    if (r.status !== 200) throw new HttpError(r.status, 'La pasarela no procesó el reembolso');
    return 'PAGADO';
  }
}
