// API REST de la barbería: Autenticación + CRUD de 4 entidades + horarios libres + módulo de IA
const express = require('express');
const path = require('path');
const { crearDB } = require('./db');
const { consultarIA } = require('./ia');
const { calcularLibres } = require('./horarios');
const V = require('./validaciones');
const Auth = require('./auth');

const texto = (v) => (typeof v === 'string' ? v.trim() : v);
const limpiarTel = (v) => (typeof v === 'string' ? v.replace(/[\s-]+/g, '').trim() : v ?? '');
const aNumero = (v) => (v === '' || v === undefined || v === null ? NaN : Number(v));

// Definición de cada entidad: tabla, campos, normalización y validación
const ENTIDADES = {
  usuarios: {
    tabla: 'usuario',
    nombre: 'Cliente',
    soloAdmin: true,
    campos: ['nombre', 'correo', 'telefono', 'rol'],
    columnasLectura: 'id, nombre, correo, telefono, rol, creado_en',
    normalizar: (b) => ({
      nombre: texto(b.nombre),
      correo: texto(b.correo)?.toLowerCase?.() ?? b.correo,
      telefono: limpiarTel(b.telefono),
      rol: b.rol ?? 'cliente',
    }),
    validar: V.validarUsuario,
  },
  barberos: {
    tabla: 'barbero',
    nombre: 'Barbero',
    escrituraAdmin: true,
    campos: ['nombre', 'especialidad'],
    columnasLectura: '*',
    normalizar: (b) => ({
      nombre: texto(b.nombre),
      especialidad: texto(b.especialidad) ?? '',
    }),
    validar: V.validarBarbero,
  },
  servicios: {
    tabla: 'servicio',
    nombre: 'Servicio',
    escrituraAdmin: true,
    campos: ['nombre', 'duracion_min', 'precio'],
    columnasLectura: '*',
    normalizar: (b) => ({
      nombre: texto(b.nombre),
      duracion_min: aNumero(b.duracion_min),
      precio: aNumero(b.precio),
    }),
    validar: V.validarServicio,
  },
  turnos: {
    tabla: 'turno',
    nombre: 'Turno',
    campos: ['fecha', 'hora', 'estado', 'id_usuario', 'id_barbero', 'id_servicio'],
    columnasLectura: '*',
    normalizar: (b) => ({
      fecha: texto(b.fecha),
      hora: texto(b.hora),
      estado: b.estado ?? 'pendiente',
      id_usuario: aNumero(b.id_usuario),
      id_barbero: aNumero(b.id_barbero),
      id_servicio: aNumero(b.id_servicio),
    }),
    validar: V.validarTurno,
    listar: `SELECT t.*, u.nombre AS cliente, b.nombre AS barbero, s.nombre AS servicio
             FROM turno t
             JOIN usuario u ON u.id = t.id_usuario
             JOIN barbero b ON b.id = t.id_barbero
             JOIN servicio s ON s.id = t.id_servicio`,
  },
};

async function crearApp(modoDB) {
  const db = await crearDB(modoDB);
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));

  const idValido = (v) => Number.isInteger(Number(v)) && Number(v) > 0;
  
  function limitarPeticiones(maxIntentos, ventanaMs) {
    const registro = new Map();
    return (req, res, next) => {
      const clave = `${req.ip}:${req.path}`;
      const ahora = Date.now();
      const datos = registro.get(clave);
        if (!datos || ahora > datos.expira) {
        registro.set(clave, { conteo: 1, expira: ahora + ventanaMs });
        return next();
      }
        if (datos.conteo >= maxIntentos) {
        return res.status(429).json({ error: 'Demasiados intentos. Espera un momento e intenta de nuevo.' });
      }
      datos.conteo += 1;
      return next();
    };
  }
  const limiteAuth = limitarPeticiones(15, 60 * 1000); // 15 intentos por minuto
  const limiteChat = limitarPeticiones(20, 60 * 1000); // 20 mensajes por minuto
  
  // ---- Manejo de errores de base de datos (MySQL y SQLite) ----
  function errorDB(e, res, nombre) {
    const msgErr = String(e.message || '');
    const esDuplicado =
      e.code === 'ER_DUP_ENTRY' ||
      e.errno === 1062 ||
      e.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
      e.code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
      msgErr.includes('UNIQUE constraint failed');

    if (esDuplicado) {
      const msg = msgErr.includes('correo')
        ? 'Ya existe una cuenta con ese correo'
        : 'El barbero ya tiene un turno en ese horario';
      return res.status(409).json({ error: msg });
    }

    if (e.code === 'ER_DATA_TOO_LONG' || e.errno === 1406) {
    return res.status(400).json({ error: 'Uno de los textos supera la longitud máxima permitida' });
    }

    const esFK =
      e.code === 'ER_NO_REFERENCED_ROW_2' ||
      e.code === 'ER_ROW_IS_REFERENCED_2' ||
      e.errno === 1451 ||
      e.errno === 1452 ||
      e.code === 'SQLITE_CONSTRAINT_FOREIGNKEY' ||
      msgErr.includes('FOREIGN KEY constraint failed');

    if (esFK) {
      return res.status(409).json({
        error: `No se puede completar: ${nombre} está relacionado con otros registros o no existe`,
      });
    }

    console.error(e);
    return res.status(500).json({ error: 'Error interno del servidor' });
  }

  // ---- Middlewares de autenticación y autorización ----
  function requerirAuth(req, res, next) {
    const token = Auth.extraerToken(req);
    const payload = Auth.verificarToken(token);
    if (!payload) {
      return res.status(401).json({ error: 'Debes iniciar sesión para continuar' });
    }
    req.usuario = payload;
    return next();
  }

  function requerirAdmin(req, res, next) {
    if (!req.usuario || req.usuario.rol !== 'admin') {
      return res.status(403).json({ error: 'No tienes permisos de administrador para esta acción' });
    }
    return next();
  }

  // ---- Disponibilidad de horarios ----
  async function libresDe(conn, fecha, idBarbero, duracion, excluirId = 0, bloquear = false) {

    const d = new Date();
    const hoy = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const minActual = fecha === hoy ? d.getHours() * 60 + d.getMinutes() : 0;
    const sufijo = bloquear && db.tipo === 'mysql' ? ' FOR UPDATE' : '';
    const ocupados = await conn.all(
      `SELECT t.hora, s.duracion_min
       FROM turno t
       JOIN servicio s ON s.id = t.id_servicio
       WHERE t.fecha = ? AND t.id_barbero = ? AND t.estado != 'cancelado' AND t.id != ?${sufijo}`,
      [fecha, idBarbero, excluirId]
    );
    return calcularLibres(ocupados, duracion, minActual);
  }

  async function horarioDisponible(conn, t, excluirId = 0, bloquear = false) {
    const s = await conn.get('SELECT duracion_min FROM servicio WHERE id = ?', [t.id_servicio]);
    if (!s) return true; // La clave foránea reportará el error correspondiente
    const libres = await libresDe(conn, t.fecha, t.id_barbero, s.duracion_min, excluirId, bloquear);
    return libres.includes(t.hora);
  }

  // ---- Autenticación (registro, login, sesión actual, cierre de sesión) ----
  app.post('/api/auth/register', limiteAuth, async (req, res) => {
    const b = req.body || {};
    const datos = {
      nombre: texto(b.nombre),
      correo: texto(b.correo)?.toLowerCase?.() ?? b.correo,
      telefono: limpiarTel(b.telefono),
      password: b.password,
      rol: 'cliente',
    };

    const error = V.validarRegistro(datos);
    if (error) return res.status(400).json({ error });

    try {
      const passwordHash = Auth.hashearPassword(datos.password);
      const r = await db.run(
        'INSERT INTO usuario (nombre, correo, telefono, rol, password_hash) VALUES (?, ?, ?, ?, ?)',
        [datos.nombre, datos.correo, datos.telefono, 'cliente', passwordHash]
      );
      const usuario = {
        id: r.lastInsertRowid,
        nombre: datos.nombre,
        correo: datos.correo,
        telefono: datos.telefono,
        rol: 'cliente',
      };
      const token = Auth.firmarToken(usuario);
      res.cookie(Auth.COOKIE_NOMBRE, token, Auth.opcionesCookie());
      return res.status(201).json({ token, usuario });
    } catch (err) {
      return errorDB(err, res, 'Usuario');
    }
  });

  app.post('/api/auth/login', limiteAuth, async (req, res) => {
    const b = req.body || {};
    const datos = {
      correo: texto(b.correo)?.toLowerCase?.() ?? b.correo,
      password: b.password,
    };

    const error = V.validarLogin(datos);
    if (error) return res.status(400).json({ error });

    try {
      const fila = await db.get(
        'SELECT id, nombre, correo, telefono, rol, password_hash FROM usuario WHERE correo = ?',
        [datos.correo]
      );
      if (!fila || !Auth.verificarPassword(datos.password, fila.password_hash)) {
        return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
      }
      const usuario = {
        id: fila.id,
        nombre: fila.nombre,
        correo: fila.correo,
        telefono: fila.telefono,
        rol: fila.rol,
      };
      const token = Auth.firmarToken(usuario);
      res.cookie(Auth.COOKIE_NOMBRE, token, Auth.opcionesCookie());
      return res.json({ token, usuario });
    } catch (err) {
      return errorDB(err, res, 'Usuario');
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    res.clearCookie(Auth.COOKIE_NOMBRE, { path: '/' });
    res.json({ ok: true });
  });

  app.put('/api/auth/me', requerirAuth, async (req, res) => {
    const b = req.body || {};
    const nombre = texto(b.nombre);
    const telefono = limpiarTel(b.telefono);
    const errUser = V.validarUsuario({
      nombre,
      correo: req.usuario.correo,
      telefono,
      rol: req.usuario.rol,
    });
    if (errUser) return res.status(400).json({ error: errUser });
    const errPass = V.validarPassword(b.password, false);
    if (errPass) return res.status(400).json({ error: errPass });
    try {
      if (b.password && String(b.password).trim() !== '') {
        await db.run(
          'UPDATE usuario SET nombre = ?, telefono = ?, password_hash = ? WHERE id = ?',
          [nombre, telefono, Auth.hashearPassword(b.password), req.usuario.id]
        );
      } else {
        await db.run(
          'UPDATE usuario SET nombre = ?, telefono = ? WHERE id = ?',
          [nombre, telefono, req.usuario.id]
        );
      }
      const actualizado = await db.get(
        'SELECT id, nombre, correo, telefono, rol FROM usuario WHERE id = ?',
        [req.usuario.id]
      );
      return res.json({ usuario: actualizado });
    } catch (err) {
      return errorDB(err, res, 'Usuario');
    }
  });

  // ---- CRUD genérico protegido por sesión y roles ----
  for (const [ruta, e] of Object.entries(ENTIDADES)) {
    const base = `/api/${ruta}`;
    const guardLectura = e.soloAdmin ? [requerirAuth, requerirAdmin] : [requerirAuth];
    const guardEscritura = (e.soloAdmin || e.escrituraAdmin) ? [requerirAuth, requerirAdmin] : [requerirAuth];

    // READ (todos)
    app.get(base, ...guardLectura, async (req, res) => {
      try {
        if (ruta === 'turnos') {
          const esAdmin = req.usuario.rol === 'admin';
          const sql = esAdmin
            ? `${e.listar} ORDER BY t.fecha, t.hora`
            : `${e.listar} WHERE t.id_usuario = ? ORDER BY t.fecha, t.hora`;
          const filas = await db.all(sql, esAdmin ? [] : [req.usuario.id]);
          return res.json(filas);
        }
        const filas = await db.all(`SELECT ${e.columnasLectura} FROM ${e.tabla} ORDER BY id`);
        return res.json(filas);
      } catch (err) {
        return errorDB(err, res, e.nombre);
      }
    });

    // READ (uno)
    app.get(`${base}/:id`, ...guardLectura, async (req, res) => {
      if (!idValido(req.params.id)) return res.status(400).json({ error: 'Id inválido' });
      try {
        const fila = await db.get(`SELECT ${e.columnasLectura} FROM ${e.tabla} WHERE id = ?`, [Number(req.params.id)]);
        if (!fila) return res.status(404).json({ error: `${e.nombre} no encontrado` });
        if (ruta === 'turnos' && req.usuario.rol !== 'admin' && fila.id_usuario !== req.usuario.id) {
          return res.status(403).json({ error: 'No tienes permiso para ver este turno' });
        }
        return res.json(fila);
      } catch (err) {
        return errorDB(err, res, e.nombre);
      }
    });

    // CREATE
    app.post(base, ...guardEscritura, async (req, res) => {
      const datos = e.normalizar(req.body || {});
      if (ruta === 'turnos' && req.usuario.rol !== 'admin') {
        datos.id_usuario = req.usuario.id;
        datos.estado = 'pendiente';
      }

      const error = e.validar(datos);
      if (error) return res.status(400).json({ error });

      if (ruta === 'usuarios') {
        const errPass = V.validarPassword(req.body?.password, true);
        if (errPass) return res.status(400).json({ error: errPass });
      }

      try {
        if (ruta === 'turnos') {
          const creado = await db.transaccion(async (tx) => {
            const libre = await horarioDisponible(tx, datos, 0, true);
            if (!libre) return { conflicto: true };
            const cols = e.campos;
            const valores = cols.map((c) => datos[c]);
            const r = await tx.run(
              `INSERT INTO ${e.tabla} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
              valores
            );
            return { id: r.lastInsertRowid };
          });
          if (creado.conflicto) {
            return res.status(409).json({
              error: 'El barbero ya tiene un turno en ese horario o está fuera del horario de atención (09:00 a 19:00)',
            });
          }
          return res.status(201).json({ id: creado.id, ...datos });
        }

        if (ruta === 'usuarios') {
          const passwordHash = Auth.hashearPassword(req.body.password);
          const r = await db.run(
            'INSERT INTO usuario (nombre, correo, telefono, rol, password_hash) VALUES (?, ?, ?, ?, ?)',
            [datos.nombre, datos.correo, datos.telefono, datos.rol, passwordHash]
          );
          return res.status(201).json({ id: r.lastInsertRowid, ...datos });
        }

        const cols = e.campos;
        const valores = cols.map((c) => datos[c]);
        const r = await db.run(
          `INSERT INTO ${e.tabla} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
          valores
        );
        return res.status(201).json({ id: r.lastInsertRowid, ...datos });
      } catch (err) {
        return errorDB(err, res, e.nombre);
      }
    });

    // UPDATE
    app.put(`${base}/:id`, ...guardEscritura, async (req, res) => {
      if (!idValido(req.params.id)) return res.status(400).json({ error: 'Id inválido' });
      const id = Number(req.params.id);

      try {
        const datos = e.normalizar(req.body || {});
        if (ruta === 'turnos') {
          const actual = await db.get('SELECT * FROM turno WHERE id = ?', [id]);
          if (!actual) return res.status(404).json({ error: 'Turno no encontrado' });
          if (req.usuario.rol !== 'admin') {
            if (actual.id_usuario !== req.usuario.id) {
              return res.status(403).json({ error: 'No tienes permiso para modificar este turno' });
            }
            datos.id_usuario = req.usuario.id;
            datos.estado = datos.estado === 'cancelado' ? 'cancelado' : 'pendiente';
          }
        }

        const error = e.validar(datos);
        if (error) return res.status(400).json({ error });

        if (ruta === 'usuarios') {
          const errPass = V.validarPassword(req.body?.password, false);
          if (errPass) return res.status(400).json({ error: errPass });
        }

        if (ruta === 'turnos') {
          const actualizado = await db.transaccion(async (tx) => {
            if (datos.estado !== 'cancelado') {
              const libre = await horarioDisponible(tx, datos, id, true);
              if (!libre) return { conflicto: true };
            }
            const set = e.campos.map((c) => `${c} = ?`).join(', ');
            const valores = [...e.campos.map((c) => datos[c]), id];
            const r = await tx.run(`UPDATE ${e.tabla} SET ${set} WHERE id = ?`, valores);
            return { changes: r.changes };
          });
          if (actualizado.conflicto) {
            return res.status(409).json({
              error: 'El barbero ya tiene un turno en ese horario o está fuera del horario de atención (09:00 a 19:00)',
            });
          }
          return actualizado.changes
            ? res.json({ id, ...datos })
            : res.status(404).json({ error: `${e.nombre} no encontrado` });
        }

        if (ruta === 'usuarios' && req.body?.password && String(req.body.password).trim() !== '') {
          const passwordHash = Auth.hashearPassword(req.body.password);
          const r = await db.run(
            'UPDATE usuario SET nombre = ?, correo = ?, telefono = ?, rol = ?, password_hash = ? WHERE id = ?',
            [datos.nombre, datos.correo, datos.telefono, datos.rol, passwordHash, id]
          );
          return r.changes
            ? res.json({ id, ...datos })
            : res.status(404).json({ error: `${e.nombre} no encontrado` });
        }

        const set = e.campos.map((c) => `${c} = ?`).join(', ');
        const valores = [...e.campos.map((c) => datos[c]), id];
        const r = await db.run(`UPDATE ${e.tabla} SET ${set} WHERE id = ?`, valores);
        return r.changes
          ? res.json({ id, ...datos })
          : res.status(404).json({ error: `${e.nombre} no encontrado` });
      } catch (err) {
        return errorDB(err, res, e.nombre);
      }
    });

    // DELETE
    app.delete(`${base}/:id`, ...guardEscritura, async (req, res) => {
      if (!idValido(req.params.id)) return res.status(400).json({ error: 'Id inválido' });
      const id = Number(req.params.id);
      try {
        if (ruta === 'turnos' && req.usuario.rol !== 'admin') {
          const actual = await db.get('SELECT id_usuario FROM turno WHERE id = ?', [id]);
          if (!actual) return res.status(404).json({ error: 'Turno no encontrado' });
          if (actual.id_usuario !== req.usuario.id) {
            return res.status(403).json({ error: 'No tienes permiso para eliminar este turno' });
          }
        }
        if (ruta === 'usuarios' && id === req.usuario.id) {
          return res.status(409).json({ error: 'No puedes eliminar tu propia cuenta mientras estás conectado' });
        }
        const r = await db.run(`DELETE FROM ${e.tabla} WHERE id = ?`, [id]);
        return r.changes ? res.json({ ok: true }) : res.status(404).json({ error: `${e.nombre} no encontrado` });
      } catch (err) {
        return errorDB(err, res, e.nombre);
      }
    });
  }

  // ---- Horarios libres ----
  async function leerConsultaHorarios(q) {
    if (!V.fechaReal(q.fecha || '')) return { error: 'Fecha inválida (use AAAA-MM-DD)' };
    if (!idValido(q.id_barbero) || !idValido(q.id_servicio)) return { error: 'Seleccione barbero y servicio' };
    const s = await db.get('SELECT * FROM servicio WHERE id = ?', [Number(q.id_servicio)]);
    if (!s) return { error: 'Servicio no encontrado' };
    const b = await db.get('SELECT 1 AS ok FROM barbero WHERE id = ?', [Number(q.id_barbero)]);
    if (!b) return { error: 'Barbero no encontrado' };
    const libres = await libresDe(db, q.fecha, Number(q.id_barbero), s.duracion_min);
    return { libres, servicio: s };
  }

  app.get('/api/horarios-libres', requerirAuth, async (req, res) => {
    try {
      const r = await leerConsultaHorarios(req.query);
      if (r.error) return res.status(400).json({ error: r.error });
      return res.json({ fecha: req.query.fecha, libres: r.libres });
    } catch (err) {
      return errorDB(err, res, 'Horario');
    }
  });

  // ---- IA 1: recomendar horario (usa OpenAI; si no hay clave o falla, usa regla local) ----
  app.post('/api/ia/recomendar-horario', requerirAuth, async (req, res) => {
    try {
      const r = await leerConsultaHorarios(req.body || {});
      if (r.error) return res.status(400).json({ error: r.error });
      const pref = ['manana', 'tarde'].includes(req.body.preferencia) ? req.body.preferencia : 'cualquiera';
      const { libres } = r;

      const local = () => {
        const filtrados = libres.filter((h) => (pref === 'manana' ? h < '13:00' : pref === 'tarde' ? h >= '13:00' : true));
        return (filtrados.length ? filtrados : libres).slice(0, 3);
      };

      if (!libres.length) {
        return res.json({ libres, recomendados: [], fuente: 'local', mensaje: 'No hay horarios libres ese día' });
      }

      try {
        const respIA = await consultarIA([
          {
            role: 'system',
            content:
              'Eres un asistente de una barbería. Responde SOLO con un arreglo JSON de hasta 3 horas (formato "HH:MM") elegidas de la lista dada, según la preferencia del cliente.',
          },
          { role: 'user', content: `Horarios libres: ${JSON.stringify(libres)}. Preferencia: ${pref}.` },
        ]);
        const elegidos = JSON.parse(respIA.replace(/```json|```/g, '').trim());
        const validos = Array.isArray(elegidos) ? elegidos.filter((h) => libres.includes(h)).slice(0, 3) : [];
        if (!validos.length) throw new Error('Respuesta de IA no válida');
        return res.json({ libres, recomendados: validos, fuente: 'ia' });
      } catch (e) {
        const aviso = e.code === 'NO_KEY' ? undefined : 'La IA no está disponible; se usó la recomendación local';
        return res.json({ libres, recomendados: local(), fuente: 'local', aviso });
      }
    } catch (err) {
      return errorDB(err, res, 'Horario');
    }
  });

  // ---- IA 2: chatbot de atención ----
  async function respuestaLocal(mensaje) {
    const m = mensaje.toLowerCase();
    const servicios = await db.all('SELECT * FROM servicio ORDER BY id');
    const lista = servicios.map((s) => `${s.nombre} (${s.duracion_min} min, S/ ${Number(s.precio).toFixed(2)})`).join('; ');
    if (/precio|cu[aá]nto|cuesta|costo/.test(m)) return `Nuestros precios: ${lista}.`;
    if (/servicio|ofrecen|tienen|corte|barba/.test(m)) return `Ofrecemos: ${lista}.`;
    if (/horario|hora|atienden|abren|cierran/.test(m)) {
      return 'Atendemos de 09:00 a 19:00. Usa la pestaña Turnos para ver los horarios libres de cada barbero.';
    }
    if (/reserv|turno|cita|agendar/.test(m)) {
      return 'Para reservar: ve a Turnos, elige barbero, servicio y fecha, pulsa "Ver horarios libres" y guarda el turno.';
    }
    return 'Puedo ayudarte con servicios, precios, horarios y cómo reservar un turno. ¿Qué necesitas?';
  }

  app.post('/api/ia/chat', requerirAuth, limiteChat, async (req, res) => {
    const mensaje = typeof req.body?.mensaje === 'string' ? req.body.mensaje.trim() : '';
    if (!mensaje) return res.status(400).json({ error: 'Escribe un mensaje' });
    if (mensaje.length > 500) return res.status(400).json({ error: 'El mensaje no puede superar los 500 caracteres' });


    try {
      const servicios = await db.all('SELECT nombre, duracion_min, precio FROM servicio');
      const barberos = await db.all('SELECT nombre, especialidad FROM barbero');
      const respuesta = await consultarIA([
        {
          role: 'system',
          content: `Eres el asistente de una barbería. Atendemos de 09:00 a 19:00. Servicios (precio en soles): ${JSON.stringify(servicios)}. Barberos: ${JSON.stringify(barberos)}. Responde breve y en español. Si preguntan algo ajeno a la barbería, indica amablemente que solo puedes ayudar con la barbería.`,
        },
        { role: 'user', content: mensaje },
      ]);
      return res.json({ respuesta, fuente: 'ia' });
    } catch (e) {
      if (e.code === 'NO_KEY') return res.json({ respuesta: await respuestaLocal(mensaje), fuente: 'local' });
      console.error('Error de IA:', e.message);
      return res.status(503).json({ error: 'El asistente no está disponible por ahora. Intenta más tarde.' });
    }
  });

  // ---- Errores generales ----
  app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'El cuerpo de la petición no es un JSON válido' });
    }
    console.error(err);
    return res.status(500).json({ error: 'Error interno del servidor' });
  });

  app.locals.db = db;
  return app;
}

// Adaptador para Vercel: inicializa la app una sola vez y exporta una función válida
let appPromise;

function obtenerApp() {
  if (!appPromise) {
    appPromise = crearApp().catch((err) => {
      appPromise = undefined;
      throw err;
    });
  }
  return appPromise;
}

async function handler(req, res) {
  try {
    const app = await obtenerApp();
    return app(req, res);
  } catch (err) {
    console.error('Error al inicializar la app:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Error al iniciar el servidor' }));
    }
  }
}

handler.crearApp = crearApp;

module.exports = handler;
