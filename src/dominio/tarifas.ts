export type TipoCliente = 'REGULAR' | 'ESTUDIANTE' | 'ADULTO_MAYOR' | 'FRECUENTE';

export function calcularTarifa(base: number, tipo: TipoCliente, edad: number,
    fechaViaje: Date, cupon?: string, hoy: Date = new Date()): number {
  if (base <= 0) throw new Error('Tarifa base inválida');
  let total = base;
  const dias = Math.floor((fechaViaje.getTime() - hoy.getTime()) / 86400000);
  if (dias < 0) throw new Error('Fecha de viaje en el pasado');
  if (tipo === 'ESTUDIANTE' && edad <= 25) total *= 0.85;
  else if (tipo === 'ADULTO_MAYOR' && edad > 62) total *= 0.70;
  else if (tipo === 'FRECUENTE') total *= 0.90;
  const dia = fechaViaje.getDay();
  if (dia === 5 || dia === 0) total *= 1.20;   // viernes y domingo
  if (dias >= 15) total *= 0.95;               // compra anticipada
  if (cupon === 'RUTA10') total -= 10000;
  return Math.round(total / 100) * 100;
}
