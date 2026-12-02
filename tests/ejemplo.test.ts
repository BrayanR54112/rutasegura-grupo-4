// Prueba de ejemplo: solo verifica que Jest y TypeScript están bien configurados.
// Reemplácela o complétela con la suite que pide su enunciado.
import { calcularTarifa } from '../src/dominio/tarifas';

describe('Configuración del proyecto', () => {
  test('calcula la tarifa de un cliente regular un miércoles sin descuentos', () => {
    const hoy = new Date(2027, 1, 1, 12, 0);        // lunes 1 de febrero de 2027
    const viaje = new Date(2027, 1, 3, 12, 0);      // miércoles 3 de febrero de 2027
    expect(calcularTarifa(85000, 'REGULAR', 30, viaje, undefined, hoy)).toBe(85000);
  });
});
