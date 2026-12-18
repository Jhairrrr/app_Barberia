# Barbería – Gestión de turnos

Sistema web para la gestión de turnos de una barbería con **autenticación (registro, login y roles)**, **API REST**, **persistencia en MySQL (XAMPP)** y **módulo de IA**.
Colaborador: RDavila
## Requisitos
- **Node.js 22 o superior**
- **XAMPP** (con el servicio **MySQL** encendido en el puerto `3306`)

## Cómo ejecutarlo con XAMPP y MySQL

1. Abre el **Panel de Control de XAMPP** e inicia **MySQL** (y Apache si deseas abrir **phpMyAdmin**).
2. *(Opcional)* Si quieres cargar el esquema manualmente, abre `http://localhost/phpmyadmin`, crea o importa el archivo `database.sql`.
   - Si no lo importas manualmente, la aplicación crea automáticamente la base de datos `barberia`, sus tablas y los datos iniciales al arrancar.
3. Revisa el archivo `.env` (puedes partir de `.env.example`):
   ```ini
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=
   DB_NAME=barberia
   ```
4. Instala dependencias y ejecuta:
   ```bash
   npm install
   npm start          # abre http://localhost:3000
   npm test           # ejecuta las pruebas unitarias y de integración
   ```

## Cuentas iniciales
- **Administrador:** `admin@barberia.com` / `admin123`
- **Cliente de prueba:** `cliente@correo.com` / `cliente123`
- También puedes crear nuevas cuentas de cliente desde la pantalla **"Crear cuenta"**.

## Estructura
| Archivo | Función |
|---|---|
| `server.js` | Arranque del servidor |
| `app.js` | API REST (autenticación, CRUD de 4 entidades, horarios libres, IA) |
| `auth.js` | Hashing de contraseñas (`scrypt`) y tokens firmados (HMAC-SHA256) |
| `db.js` | Persistencia MySQL (XAMPP) y adaptador SQLite en memoria para pruebas |
| `database.sql` | Script SQL listo para importar en phpMyAdmin (XAMPP) |
| `validaciones.js` | Validación de datos de entrada |
| `horarios.js` | Cálculo de horarios libres |
| `ia.js` | Conexión con OpenAI (o modo local sin clave) |
| `public/index.html` | Interfaz web con login, registro y panel por rol |
| `tests/` | Pruebas unitarias, funcionales y de integración |

## Endpoints principales
| Método | Ruta | Acceso | Acción |
|---|---|---|---|
| POST | `/api/auth/register` | Público | Registrar cuenta de cliente |
| POST | `/api/auth/login` | Público | Iniciar sesión |
| POST | `/api/auth/logout` | Público | Cerrar sesión |
| GET | `/api/auth/me` | Autenticado | Usuario de la sesión actual |
| GET/POST/PUT/DELETE | `/api/usuarios` | Admin | Gestión de clientes/usuarios |
| GET | `/api/barberos`, `/api/servicios` | Autenticado | Listar barberos y servicios |
| POST/PUT/DELETE | `/api/barberos`, `/api/servicios` | Admin | Crear, editar y eliminar |
| GET/POST/PUT/DELETE | `/api/turnos` | Autenticado | Turnos (cliente ve los suyos; admin ve todos) |
| GET | `/api/horarios-libres?fecha=&id_barbero=&id_servicio=` | Autenticado | Horarios libres |
| POST | `/api/ia/recomendar-horario` | Autenticado | Recomendación de horario |
| POST | `/api/ia/chat` | Autenticado | Chatbot de atención |
