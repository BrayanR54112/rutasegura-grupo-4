export interface Tiquete { valorPagado: number; salida: Date; usado: boolean; }
export interface Reembolso { valor: number; bono: number; }

export function calcularReembolso(t: Tiquete, cancelacion: Date,
    porEmpresa = false): Reembolso {
  if (t.usado) throw new Error('Tiquete ya usado');
  const horas = (t.salida.getTime() - cancelacion.getTime()) / 3600000;

  if (porEmpresa) return { valor: t.valorPagado - 3000, bono: t.valorPagado * 0.2 };
  if (horas > 24)  return { valor: t.valorPagado - 3000, bono: 0 };
  if (horas >= 2)  return { valor: t.valorPagado * 0.5, bono: 0 };
  return { valor: 0, bono: 0 };
}
