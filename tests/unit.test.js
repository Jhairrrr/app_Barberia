// PRUEBAS UNITARIAS: validaciones, horarios y autenticación
const test = require('node:test');
const assert = require('node:assert');
const V = require('../validaciones');
const Auth = require('../auth');
const { calcularLibres } = require('../horarios');

const turno = { fecha: '2026-12-01', hora: '10:00', estado: 'pendiente', id_usuario: 1, id_barbero: 1, id_servicio: 1 };

test('U1 validarTurno con datos completos devuelve null', () => assert.strictEqual(V.validarTurno(turno), null));
test('U2 validarTurno con fecha incorrecta', () => assert.match(V.validarTurno({ ...turno, fecha: '01/12/2026' }), /Fecha inválida/));
test('U3 validarTurno con fecha inexistente (31 de febrero)', () => assert.match(V.validarTurno({ ...turno, fecha: '2026-02-31' }), /Fecha inválida/));
test('U4 validarTurno con hora incorrecta', () => assert.match(V.validarTurno({ ...turno, hora: '25:70' }), /Hora inválida/));
test('U5 validarTurno con campos vacíos', () => assert.match(V.validarTurno({ ...turno, hora: '' }), /obligatorios/));
test('U6 validarUsuario con correo inválido', () =>
  assert.match(V.validarUsuario({ nombre: 'Ana', correo: 'ana@', telefono: '', rol: 'cliente' }), /Correo inválido/));
test('U7 validarUsuario con teléfono de 8 dígitos', () =>
  assert.match(V.validarUsuario({ nombre: 'Ana', correo: 'ana@correo.com', telefono: '12345678', rol: 'cliente' }), /9 dígitos/));
test('U8 validarServicio con duración 0', () =>
  assert.match(V.validarServicio({ nombre: 'Corte', duracion_min: 0, precio: 10 }), /duración/));
test('U9 calcularLibres excluye un horario ocupado', () => {
  const libres = calcularLibres([{ hora: '10:00', duracion_min: 30 }], 30);
  assert.ok(!libres.includes('10:00') && libres.includes('09:30') && libres.includes('10:30'));
});
test('U10 calcularLibres respeta la duración del servicio (60 min)', () => {
  const libres = calcularLibres([{ hora: '10:30', duracion_min: 30 }], 60);
  assert.ok(!libres.includes('10:00') && !libres.includes('10:30') && libres.includes('11:00'));
});
test('U11 validarRegistro rechaza contraseña menor a 6 caracteres', () => {
  assert.match(V.validarRegistro({ nombre: 'Ana', correo: 'ana@correo.com', telefono: '', password: '123' }), /6 caracteres/);
});
test('U12 validarServicio rechaza precio NaN', () => {
  assert.match(V.validarServicio({ nombre: 'Corte', duracion_min: 30, precio: NaN }), /precio/);
});
test('U13 hashearPassword y verificarPassword validan contraseñas', () => {
  const hash = Auth.hashearPassword('secreto123');
  assert.strictEqual(Auth.verificarPassword('secreto123', hash), true);
  assert.strictEqual(Auth.verificarPassword('otraClave', hash), false);
});
test('U14 firmarToken y verificarToken detectan alteraciones', () => {
  const token = Auth.firmarToken({ id: 1, nombre: 'Admin', correo: 'a@b.com', rol: 'admin' });
  const datos = Auth.verificarToken(token);
  assert.strictEqual(datos.id, 1);
  assert.strictEqual(Auth.verificarToken(token + 'x'), null);
});
