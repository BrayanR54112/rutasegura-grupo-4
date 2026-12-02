export interface Notificador {
  enviarConfirmacion(reservaId: string): Promise<void>;
}

/** Implementación de desarrollo: escribe en consola en lugar de enviar un correo. */
export class ConsolaNotificador implements Notificador {
  async enviarConfirmacion(reservaId: string): Promise<void> {
    console.log(`[correo] Confirmación enviada para la reserva ${reservaId}`);
  }
}
