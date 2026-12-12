// Cálculo de horarios libres (función pura, fácil de probar)
const APERTURA = 9 * 60;  // 09:00
const CIERRE = 19 * 60;   // 19:00
const PASO = 30;          // minutos entre horarios

const aMin = (h) => { const [a, b] = h.split(':'); return Number(a) * 60 + Number(b); };
const aHora = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

// ocupados: [{ hora: '10:00', duracion_min: 30 }]
function calcularLibres(ocupados, duracion, horaMinima = 0) {
  const libres = [];
  for (let m = APERTURA; m + duracion <= CIERRE; m += PASO) {
    if (m <= horaMinima) continue;
    const choca = ocupados.some((o) => {
      const ini = aMin(o.hora);
      return m < ini + o.duracion_min && ini < m + duracion;
    });
    if (!choca) libres.push(aHora(m));
  }
  return libres;
}

module.exports = { calcularLibres, aMin, aHora };
