// PRUEBAS FUNCIONALES y DE INTEGRACIÓN (API + Autenticación + Roles + BD + IA)
const test = require('node:test');
const assert = require('node:assert');
const { crearApp } = require('../app');

let app, server, base;
const fetchOriginal = global.fetch;

test.before(async () => {
  delete process.env.OPENAI_API_KEY;
  app = await crearApp(':memory:');
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((r) => server.close(r));
  await app.locals.db.close();
});

const http = async (metodo, ruta, cuerpo, token) => {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetchOriginal(base + ruta, {
    method: metodo,
    headers,
    body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
  });
  return { status: r.status, data: await r.json().catch(() => null), headers: r.headers };
};

let tokenAdmin, tokenCliente, idClienteRegistrado;
let idClienteAdmin, idBarbero, idServicio, idTurno;
const turnoBase = () => ({ fecha: '2026-12-01', hora: '10:00', id_usuario: idClienteAdmin, id_barbero: idBarbero, id_servicio: idServicio });

// ---------- AUTENTICACIÓN Y AUTORIZACIÓN ----------
test('A1 acceso sin sesión a /api/turnos -> 401', async () => {
  const r = await http('GET', '/api/turnos');
  assert.strictEqual(r.status, 401);
});

test('A2 registro de nueva cuenta fuerza rol cliente -> 201', async () => {
  const r = await http('POST', '/api/auth/register', {
    nombre: 'Nuevo Cliente',
    correo: 'nuevo@correo.com',
    telefono: '911222333',
    password: 'miPassword1',
    rol: 'admin', // Debe ignorarse y crearse siempre como cliente
  });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.data.usuario.rol, 'cliente');
  assert.strictEqual(r.data.usuario.password_hash, undefined);
  tokenCliente = r.data.token;
  idClienteRegistrado = r.data.usuario.id;
});

test('A3 registro con correo repetido -> 409', async () => {
  const r = await http('POST', '/api/auth/register', {
    nombre: 'Otro',
    correo: 'nuevo@correo.com',
    password: 'password123',
  });
  assert.strictEqual(r.status, 409);
});

test('A4 login con contraseña incorrecta -> 401', async () => {
  const r = await http('POST', '/api/auth/login', {
    correo: 'nuevo@correo.com',
    password: 'incorrecta',
  });
  assert.strictEqual(r.status, 401);
});

test('A5 login como admin y cliente -> 200', async () => {
  const rAdmin = await http('POST', '/api/auth/login', {
    correo: 'admin@barberia.com',
    password: 'admin123',
  });
  assert.strictEqual(rAdmin.status, 200);
  assert.strictEqual(rAdmin.data.usuario.rol, 'admin');
  tokenAdmin = rAdmin.data.token;

  const rCli = await http('POST', '/api/auth/login', {
    correo: 'nuevo@correo.com',
    password: 'miPassword1',
  });
  assert.strictEqual(rCli.status, 200);
  tokenCliente = rCli.data.token;
});

test('A6 /api/auth/me devuelve usuario actual sin hash', async () => {
  const r = await http('GET', '/api/auth/me', undefined, tokenCliente);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.usuario.correo, 'nuevo@correo.com');
  assert.strictEqual(r.data.usuario.password_hash, undefined);
});

test('A7 cliente no puede crear barberos ni listar usuarios -> 403', async () => {
  const r1 = await http('POST', '/api/barberos', { nombre: 'Intruso' }, tokenCliente);
  const r2 = await http('GET', '/api/usuarios', undefined, tokenCliente);
  assert.strictEqual(r1.status, 403);
  assert.strictEqual(r2.status, 403);
});

// ---------- FUNCIONALES (ADMIN CRUD) ----------
test('F1 registrar cliente válido (admin) -> 201', async () => {
  const r = await http('POST', '/api/usuarios', {
    nombre: 'Jhair Test',
    correo: 'jhair@correo.com',
    telefono: '999888777',
    password: 'claveSegura1',
  }, tokenAdmin);
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.data.password_hash, undefined);
  idClienteAdmin = r.data.id;
});

test('F2 registrar cliente con correo inválido -> 400', async () => {
  const r = await http('POST', '/api/usuarios', { nombre: 'Ana', correo: 'ana@', password: 'claveSegura1' }, tokenAdmin);
  assert.strictEqual(r.status, 400);
  assert.match(r.data.error, /Correo inválido/);
});

test('F3 registrar cliente con correo repetido -> 409', async () => {
  const r = await http('POST', '/api/usuarios', { nombre: 'Otro', correo: 'jhair@correo.com', password: 'claveSegura1' }, tokenAdmin);
  assert.strictEqual(r.status, 409);
});

test('F4 crear barbero y servicio -> 201', async () => {
  const b = await http('POST', '/api/barberos', { nombre: 'Barbero Test', especialidad: 'Fade' }, tokenAdmin);
  const s = await http('POST', '/api/servicios', { nombre: 'Corte test', duracion_min: 30, precio: 15 }, tokenAdmin);
  assert.strictEqual(b.status, 201);
  assert.strictEqual(s.status, 201);
  idBarbero = b.data.id;
  idServicio = s.data.id;
});

test('F4b servicio con precio vacío -> 400', async () => {
  const r = await http('POST', '/api/servicios', { nombre: 'Corte gratis?', duracion_min: 30, precio: '' }, tokenAdmin);
  assert.strictEqual(r.status, 400);
});

test('F5 registrar turno válido -> 201', async () => {
  const r = await http('POST', '/api/turnos', turnoBase(), tokenAdmin);
  assert.strictEqual(r.status, 201);
  idTurno = r.data.id;
});

test('F6 registrar turno con campos vacíos -> 400', async () => {
  const r = await http('POST', '/api/turnos', { fecha: '', hora: '' }, tokenAdmin);
  assert.strictEqual(r.status, 400);
});

test('F7 turno duplicado (mismo barbero, fecha y hora) -> 409', async () => {
  const r = await http('POST', '/api/turnos', turnoBase(), tokenAdmin);
  assert.strictEqual(r.status, 409);
  assert.match(r.data.error, /ya tiene un turno/);
});

test('F8 turno con barbero inexistente -> 409', async () => {
  const r = await http('POST', '/api/turnos', { ...turnoBase(), id_barbero: 9999, hora: '11:00' }, tokenAdmin);
  assert.ok([400, 409].includes(r.status));
});

test('F9 actualizar turno (cambio de hora) -> 200', async () => {
  const r = await http('PUT', `/api/turnos/${idTurno}`, { ...turnoBase(), hora: '11:00', estado: 'confirmado' }, tokenAdmin);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.hora, '11:00');
});

test('F10 consultar turno inexistente -> 404', async () => {
  const r = await http('GET', '/api/turnos/99999', undefined, tokenAdmin);
  assert.strictEqual(r.status, 404);
});

test('F11 eliminar cliente con turnos -> 409 (integridad)', async () => {
  const r = await http('DELETE', `/api/usuarios/${idClienteAdmin}`, undefined, tokenAdmin);
  assert.strictEqual(r.status, 409);
});

test('F12 eliminar turno -> 200 y luego 404', async () => {
  const r1 = await http('DELETE', `/api/turnos/${idTurno}`, undefined, tokenAdmin);
  const r2 = await http('DELETE', `/api/turnos/${idTurno}`, undefined, tokenAdmin);
  assert.strictEqual(r1.status, 200);
  assert.strictEqual(r2.status, 404);
});

test('F13 JSON mal formado -> 400', async () => {
  const r = await fetchOriginal(base + '/api/turnos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenAdmin}` },
    body: '{malo',
  });
  assert.strictEqual(r.status, 400);
});

// ---------- INTEGRACIÓN ----------
test('I1 POST turno y luego GET lista incluye el turno (API + BD)', async () => {
  const c = await http('POST', '/api/turnos', { ...turnoBase(), hora: '15:00' }, tokenAdmin);
  const lista = await http('GET', '/api/turnos', undefined, tokenAdmin);
  assert.ok(lista.data.some((t) => t.id === c.data.id && t.cliente === 'Jhair Test'));
});

test('I1b cliente solo ve y crea sus propios turnos, no los de otros', async () => {
  const propio = await http('POST', '/api/turnos', {
    fecha: '2026-12-01',
    hora: '16:00',
    id_barbero: idBarbero,
    id_servicio: idServicio,
    id_usuario: idClienteAdmin, // Debe ser ignorado y asignado al cliente autenticado
    estado: 'confirmado', // Debe ser ignorado y quedar en pendiente
  }, tokenCliente);
  assert.strictEqual(propio.status, 201);
  assert.strictEqual(propio.data.id_usuario, idClienteRegistrado);
  assert.strictEqual(propio.data.estado, 'pendiente');

  const listaCli = await http('GET', '/api/turnos', undefined, tokenCliente);
  assert.ok(listaCli.data.every((t) => t.id_usuario === idClienteRegistrado));
});

test('I2 horarios libres excluyen el turno registrado', async () => {
  const r = await http('GET', `/api/horarios-libres?fecha=2026-12-01&id_barbero=${idBarbero}&id_servicio=${idServicio}`, undefined, tokenCliente);
  assert.strictEqual(r.status, 200);
  assert.ok(!r.data.libres.includes('15:00') && r.data.libres.includes('09:00'));
});

test('I3 un turno cancelado libera el horario', async () => {
  const lista = await http('GET', '/api/turnos', undefined, tokenAdmin);
  const t = lista.data.find((x) => x.hora === '15:00');
  await http('PUT', `/api/turnos/${t.id}`, { ...turnoBase(), hora: '15:00', estado: 'cancelado' }, tokenAdmin);
  const r = await http('GET', `/api/horarios-libres?fecha=2026-12-01&id_barbero=${idBarbero}&id_servicio=${idServicio}`, undefined, tokenAdmin);
  assert.ok(r.data.libres.includes('15:00'));
});

test('I4 IA: recomendar horario (modo local) prioriza la tarde', async () => {
  const r = await http('POST', '/api/ia/recomendar-horario', {
    fecha: '2026-12-01',
    id_barbero: idBarbero,
    id_servicio: idServicio,
    preferencia: 'tarde',
  }, tokenCliente);
  assert.strictEqual(r.status, 200);
  assert.ok(r.data.recomendados.length > 0 && r.data.recomendados.every((h) => h >= '13:00'));
});

test('I5 IA: chatbot responde precios (modo local)', async () => {
  const r = await http('POST', '/api/ia/chat', { mensaje: '¿Cuáles son los precios?' }, tokenCliente);
  assert.strictEqual(r.status, 200);
  assert.match(r.data.respuesta, /S\/ /);
});

test('I6 IA: mensaje vacío -> 400', async () => {
  const r = await http('POST', '/api/ia/chat', { mensaje: '   ' }, tokenCliente);
  assert.strictEqual(r.status, 400);
});

test('I7 IA sin conexión: mensaje de error claro (503)', async () => {
  process.env.OPENAI_API_KEY = 'clave-falsa';
  global.fetch = (url, opts) => String(url).startsWith('https://api.openai.com') ? Promise.reject(new Error('sin red')) : fetchOriginal(url, opts);
  try {
    const r = await http('POST', '/api/ia/chat', { mensaje: 'Hola' }, tokenCliente);
    assert.strictEqual(r.status, 503);
    assert.match(r.data.error, /no está disponible/);
  } finally {
    global.fetch = fetchOriginal;
    delete process.env.OPENAI_API_KEY;
  }
});
