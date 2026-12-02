// Prueba de humo: confirma que la API responde antes de lanzar pruebas de carga o estrés.
// Uso:  k6 run k6/humo.js            (o)  k6 run -e BASE_URL=http://localhost:3000 k6/humo.js
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = { vus: 1, duration: '20s' };

const BASE = __ENV.BASE_URL || 'http://localhost:3000';

function manana() {
  const d = new Date(Date.now() + 24 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

export default function () {
  const busqueda = http.get(
    `${BASE}/viajes?origen=${encodeURIComponent('Medellín')}&destino=${encodeURIComponent('Bogotá')}&fecha=${manana()}`,
  );
  check(busqueda, {
    'búsqueda responde 200': (r) => r.status === 200,
    'hay viajes': (r) => r.json().length > 0,
  });
  sleep(1);
}
