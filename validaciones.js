// Validaciones de datos de entrada (pruebas unitarias en tests/unit.test.js)
const ESTADOS = ['pendiente', 'confirmado', 'completado', 'cancelado'];
const reCorreo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const reFecha = /^\d{4}-\d{2}-\d{2}$/;
const reHora = /^([01]\d|2[0-3]):[0-5]\d$/;

const vacio = (v) => v === undefined || v === null || String(v).trim() === '';

function hoyLocal() {
  const d = new Date();
  const f = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const h = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return { f, h };
}

function fechaReal(f) {
  if (!reFecha.test(f)) return false;
  const d = new Date(f + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === f;
}

function validarUsuario(u) {
  if (vacio(u.nombre) || vacio(u.correo)) return 'Nombre y correo son obligatorios';
  if (u.nombre.length > 120) return 'El nombre no puede superar 120 caracteres';
  if (u.correo.length > 160 || !reCorreo.test(u.correo)) return 'Correo inválido (ejemplo: nombre@correo.com)';
  if (!vacio(u.telefono) && !/^\d{9}$/.test(u.telefono)) return 'El teléfono debe tener 9 dígitos';
  if (!['cliente', 'admin'].includes(u.rol)) return 'Rol inválido (cliente o admin)';
  return null;
}

function validarPassword(password, obligatorio = true) {
  if (vacio(password)) return obligatorio ? 'La contraseña es obligatoria' : null;
  const p = String(password);
  if (p.length < 6) return 'La contraseña debe tener al menos 6 caracteres';
  if (p.length > 100) return 'La contraseña no puede superar los 100 caracteres';
  return null;
}

function validarRegistro(u) {
  const errUsuario = validarUsuario({ ...u, rol: 'cliente' });
  if (errUsuario) return errUsuario;
  return validarPassword(u.password, true);
}

function validarLogin(l) {
  if (vacio(l.correo) || vacio(l.password)) return 'Correo y contraseña son obligatorios';
  if (!reCorreo.test(l.correo)) return 'Correo inválido (ejemplo: nombre@correo.com)';
  return null;
}

function validarBarbero(b) {
  if (vacio(b.nombre)) return 'El nombre del barbero es obligatorio';
  if (b.nombre.length > 120) return 'El nombre no puede superar 120 caracteres';
  if ((b.especialidad || '').length > 160) return 'La especialidad no puede superar 160 caracteres';
  return null;
}

function validarServicio(s) {
  if (vacio(s.nombre)) return 'El nombre del servicio es obligatorio';
  if (s.nombre.length > 120) return 'El nombre no puede superar 120 caracteres';
  if (!Number.isInteger(s.duracion_min) || s.duracion_min <= 0 || s.duracion_min > 600) {
    return 'La duración debe ser un número entero de minutos entre 1 y 600';
  }
  if (typeof s.precio !== 'number' || isNaN(s.precio) || s.precio < 0) {
    return 'El precio debe ser un número mayor o igual a 0';
  }
  return null;
}

function validarTurno(t) {
  if (vacio(t.fecha) || vacio(t.hora) || !t.id_usuario || !t.id_barbero || !t.id_servicio) {
    return 'Todos los campos son obligatorios';
  }
  if (!fechaReal(t.fecha)) return 'Fecha inválida (use AAAA-MM-DD)';
  if (!reHora.test(t.hora)) return 'Hora inválida (use HH:MM)';
  const { f, h } = hoyLocal();
  if (t.fecha < f || (t.fecha === f && t.hora <= h)) {
    return 'No puedes registrar un turno en una fecha u hora pasada';
  }
  if (!ESTADOS.includes(t.estado)) return 'Estado inválido';
  return null;
}

module.exports = {
  ESTADOS,
  validarUsuario,
  validarPassword,
  validarRegistro,
  validarLogin,
  validarBarbero,
  validarServicio,
  validarTurno,
  fechaReal,
  reHora,
};
