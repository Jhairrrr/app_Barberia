// Capa de persistencia: MySQL (XAMPP) por defecto y SQLite en memoria para pruebas rápidas.
const mysql = require('mysql2/promise');
const { hashearPassword } = require('./auth');

/**
 * Inserta servicios, barberos y cuentas iniciales si aún no existen registros.
 * @param {{ all: Function, get: Function, run: Function }} db
 */
async function sembrarDatos(db) {
    const cantServicios = await db.get('SELECT COUNT(*) AS n FROM servicio');
  if (Number(cantServicios.n) === 0) {
    await db.run('INSERT INTO servicio (nombre, duracion_min, precio) VALUES (?, ?, ?)', ['Corte Clásico o Fade', 30, 15]);
    await db.run('INSERT INTO servicio (nombre, duracion_min, precio) VALUES (?, ?, ?)', ['Ritual de Barba Real', 30, 10]);
    await db.run('INSERT INTO servicio (nombre, duracion_min, precio) VALUES (?, ?, ?)', ['Experiencia El Caballero', 60, 22]);
    await db.run('INSERT INTO servicio (nombre, duracion_min, precio) VALUES (?, ?, ?)', ['Afeitado Tradicional', 30, 16]);
  } else {
    // Si ya tenías los nombres antiguos en MySQL, los actualiza al iniciar la app
    await db.run("UPDATE servicio SET nombre = 'Corte Clásico o Fade', duracion_min = 30, precio = 15 WHERE nombre = 'Corte clásico'");
    await db.run("UPDATE servicio SET nombre = 'Ritual de Barba Real', duracion_min = 30, precio = 10 WHERE nombre = 'Barba'");
    await db.run("UPDATE servicio SET nombre = 'Experiencia El Caballero', duracion_min = 60, precio = 22 WHERE nombre = 'Corte + barba'");
    const existeAfeitado = await db.get("SELECT 1 FROM servicio WHERE nombre = 'Afeitado Tradicional'");
    if (!existeAfeitado) {
      await db.run('INSERT INTO servicio (nombre, duracion_min, precio) VALUES (?, ?, ?)', ['Afeitado Tradicional', 30, 16]);
    }
  }

  const cantBarberos = await db.get('SELECT COUNT(*) AS n FROM barbero');
  if (Number(cantBarberos.n) === 0) {
    await db.run('INSERT INTO barbero (nombre, especialidad) VALUES (?, ?)', ['Carlos Ruiz', 'Fade y degradados']);
    await db.run('INSERT INTO barbero (nombre, especialidad) VALUES (?, ?)', ['Luis Paredes', 'Barba y perfilado']);
  }

  const cantUsuarios = await db.get('SELECT COUNT(*) AS n FROM usuario');
  if (Number(cantUsuarios.n) === 0) {
    await db.run(
      'INSERT INTO usuario (nombre, correo, telefono, rol, password_hash) VALUES (?, ?, ?, ?, ?)',
      ['Administrador', 'admin@barberia.com', '999000111', 'admin', hashearPassword('admin123')]
    );
    await db.run(
      'INSERT INTO usuario (nombre, correo, telefono, rol, password_hash) VALUES (?, ?, ?, ?, ?)',
      ['Cliente de prueba', 'cliente@correo.com', '987654321', 'cliente', hashearPassword('cliente123')]
    );
  }
}

/**
 * Crea un adaptador asíncrono sobre SQLite en memoria (usado en pruebas automatizadas).
 */
async function crearSQLiteMemoria() {
  const { DatabaseSync } = require('node:sqlite');
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(`
    CREATE TABLE IF NOT EXISTS usuario (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      correo TEXT NOT NULL UNIQUE,
      telefono TEXT NOT NULL DEFAULT '',
      rol TEXT NOT NULL DEFAULT 'cliente',
      password_hash TEXT NOT NULL DEFAULT '',
      creado_en TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS barbero (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      especialidad TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS servicio (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      duracion_min INTEGER NOT NULL,
      precio REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS turno (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha TEXT NOT NULL,
      hora TEXT NOT NULL,
      estado TEXT NOT NULL DEFAULT 'pendiente',
      id_usuario INTEGER NOT NULL REFERENCES usuario(id),
      id_barbero INTEGER NOT NULL REFERENCES barbero(id),
      id_servicio INTEGER NOT NULL REFERENCES servicio(id),
      creado_en TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const envolver = () => ({
    all: async (sql, params = []) => raw.prepare(sql).all(...params),
    get: async (sql, params = []) => raw.prepare(sql).get(...params),
    run: async (sql, params = []) => {
      const r = raw.prepare(sql).run(...params);
      return { lastInsertRowid: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
  });

  const db = {
    tipo: 'sqlite',
    ...envolver(),
    async transaccion(fn) {
      raw.exec('BEGIN IMMEDIATE');
      try {
        const res = await fn(envolver());
        raw.exec('COMMIT');
        return res;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
    async close() {
      raw.close();
    },
  };

  await sembrarDatos(db);
  return db;
}

/**
 * Crea un pool de conexiones MySQL para trabajar con XAMPP / MariaDB.
 */
async function crearMySQL() {
  const host = process.env.DB_HOST || '127.0.0.1';
  const port = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD ?? '';
  const database = process.env.DB_NAME || 'barberia';
  // Configuración SSL para Aiven (en local/XAMPP queda sin SSL)
  const ssl = process.env.DB_SSL_CA
    ? {
        ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n'),
        rejectUnauthorized: true,
      }
    : undefined;

  // Solo aseguramos la base de datos en local (XAMPP); en Aiven ya existe defaultdb
  if (!process.env.VERCEL && !ssl) {
    const initConn = await mysql.createConnection({ host, port, user, password });
    try {
      await initConn.query(
        `CREATE DATABASE IF NOT EXISTS \`${database.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } finally {
      await initConn.end();
    }
  }

  const pool = mysql.createPool({
    host,
    port,
    user,
    password,
    database,
    ...(ssl ? { ssl } : {}),
    waitForConnections: true,
    connectionLimit: 10,
    decimalNumbers: true,
    dateStrings: true,
  });

  await pool.query(`
    CREATE TABLE IF NOT EXISTS usuario (
      id INT NOT NULL AUTO_INCREMENT,
      nombre VARCHAR(120) NOT NULL,
      correo VARCHAR(160) NOT NULL,
      telefono VARCHAR(20) NOT NULL DEFAULT '',
      rol ENUM('cliente', 'admin') NOT NULL DEFAULT 'cliente',
      password_hash VARCHAR(255) NOT NULL DEFAULT '',
      creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY ux_usuario_correo (correo)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // Si la tabla usuario existía antes sin password_hash, la agregamos
  const [cols] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'usuario' AND COLUMN_NAME = 'password_hash'`,
    [database]
  );
  if (Number(cols[0].n) === 0) {
    await pool.query(`ALTER TABLE usuario ADD COLUMN password_hash VARCHAR(255) NOT NULL DEFAULT ''`);
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS barbero (
      id INT NOT NULL AUTO_INCREMENT,
      nombre VARCHAR(120) NOT NULL,
      especialidad VARCHAR(160) NOT NULL DEFAULT '',
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS servicio (
      id INT NOT NULL AUTO_INCREMENT,
      nombre VARCHAR(120) NOT NULL,
      duracion_min INT NOT NULL,
      precio DECIMAL(10, 2) NOT NULL,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS turno (
      id INT NOT NULL AUTO_INCREMENT,
      fecha CHAR(10) NOT NULL,
      hora CHAR(5) NOT NULL,
      estado ENUM('pendiente', 'confirmado', 'cancelado') NOT NULL DEFAULT 'pendiente',
      id_usuario INT NOT NULL,
      id_barbero INT NOT NULL,
      id_servicio INT NOT NULL,
      creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_turno_fecha_barbero (fecha, id_barbero),
      CONSTRAINT fk_turno_usuario FOREIGN KEY (id_usuario) REFERENCES usuario(id),
      CONSTRAINT fk_turno_barbero FOREIGN KEY (id_barbero) REFERENCES barbero(id),
      CONSTRAINT fk_turno_servicio FOREIGN KEY (id_servicio) REFERENCES servicio(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const envolver = (ejecutor) => ({
    all: async (sql, params = []) => {
      const [filas] = await ejecutor.query(sql, params);
      return filas;
    },
    get: async (sql, params = []) => {
      const [filas] = await ejecutor.query(sql, params);
      return filas[0];
    },
    run: async (sql, params = []) => {
      const [res] = await ejecutor.query(sql, params);
      return { lastInsertRowid: Number(res.insertId || 0), changes: Number(res.affectedRows || 0) };
    },
  });

  const db = {
    tipo: 'mysql',
    ...envolver(pool),
    async transaccion(fn) {
      const conn = await pool.getConnection();
      await conn.beginTransaction();
      try {
        const res = await fn(envolver(conn));
        await conn.commit();
        return res;
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    },
    async close() {
      await pool.end();
    },
  };

  await sembrarDatos(db);
  return db;
}

/**
 * Inicializa la base de datos según el entorno o argumento.
 * @param {string} [modo] Usa ':memory:' para pruebas en memoria o 'mysql' para XAMPP.
 */
async function crearDB(modo = process.env.DB_CLIENT || 'mysql') {
  if (modo === ':memory:' || modo === 'sqlite') {
    return crearSQLiteMemoria();
  }
  return crearMySQL();
}

module.exports = { crearDB };
