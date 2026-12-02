/** Edad cumplida en años a la fecha `hoy`. */
export function calcularEdad(fechaNacimiento: Date, hoy: Date = new Date()): number {
  let edad = hoy.getFullYear() - fechaNacimiento.getFullYear();
  const aunNoCumple =
    hoy.getMonth() < fechaNacimiento.getMonth() ||
    (hoy.getMonth() === fechaNacimiento.getMonth() && hoy.getDate() < fechaNacimiento.getDate());
  if (aunNoCumple) edad--;
  return edad;
}
