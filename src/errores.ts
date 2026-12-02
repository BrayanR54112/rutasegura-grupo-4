/** Error esperado del negocio, con el código HTTP que debe responder la API. */
export class ErrorNegocio extends Error {
  constructor(public readonly status: number, mensaje: string) {
    super(mensaje);
    this.name = 'ErrorNegocio';
  }
}
