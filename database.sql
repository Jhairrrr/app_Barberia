-- Script SQL para importar en XAMPP (phpMyAdmin) o MySQL / MariaDB
-- Crea la base de datos, tablas, relaciones y datos iniciales de prueba.

CREATE DATABASE IF NOT EXISTS `barberia`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `barberia`;

-- Tabla de usuarios (clientes y administradores)
CREATE TABLE IF NOT EXISTS `usuario` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `nombre` VARCHAR(120) NOT NULL,
  `correo` VARCHAR(160) NOT NULL,
  `telefono` VARCHAR(20) NOT NULL DEFAULT '',
  `rol` ENUM('cliente', 'admin') NOT NULL DEFAULT 'cliente',
  `password_hash` VARCHAR(255) NOT NULL,
  `creado_en` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ux_usuario_correo` (`correo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Tabla de barberos
CREATE TABLE IF NOT EXISTS `barbero` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `nombre` VARCHAR(120) NOT NULL,
  `especialidad` VARCHAR(160) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Tabla de servicios
CREATE TABLE IF NOT EXISTS `servicio` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `nombre` VARCHAR(120) NOT NULL,
  `duracion_min` INT NOT NULL,
  `precio` DECIMAL(10, 2) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Tabla de turnos / reservas
CREATE TABLE IF NOT EXISTS `turno` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `fecha` CHAR(10) NOT NULL,
  `hora` CHAR(5) NOT NULL,
  `estado` ENUM('pendiente', 'confirmado', 'cancelado') NOT NULL DEFAULT 'pendiente',
  `id_usuario` INT NOT NULL,
  `id_barbero` INT NOT NULL,
  `id_servicio` INT NOT NULL,
  `creado_en` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_turno_fecha_barbero` (`fecha`, `id_barbero`),
  CONSTRAINT `fk_turno_usuario` FOREIGN KEY (`id_usuario`) REFERENCES `usuario` (`id`),
  CONSTRAINT `fk_turno_barbero` FOREIGN KEY (`id_barbero`) REFERENCES `barbero` (`id`),
  CONSTRAINT `fk_turno_servicio` FOREIGN KEY (`id_servicio`) REFERENCES `servicio` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Datos iniciales de ejemplo (solo si las tablas están vacías)
INSERT INTO `servicio` (`nombre`, `duracion_min`, `precio`)
SELECT * FROM (
  SELECT 'Corte Clásico o Fade' AS nombre, 30 AS duracion_min, 15.00 AS precio
  UNION ALL SELECT 'Ritual de Barba Real', 30, 10.00
  UNION ALL SELECT 'Experiencia El Caballero', 60, 22.00
  UNION ALL SELECT 'Afeitado Tradicional', 30, 16.00
) AS tmp
WHERE NOT EXISTS (SELECT 1 FROM `servicio`);

INSERT INTO `barbero` (`nombre`, `especialidad`)
SELECT * FROM (
  SELECT 'Carlos Ruiz' AS nombre, 'Fade y degradados' AS especialidad
  UNION ALL SELECT 'Luis Paredes', 'Barba y perfilado'
) AS tmp
WHERE NOT EXISTS (SELECT 1 FROM `barbero`);

-- Usuarios iniciales:
--   Admin:   admin@barberia.com   / admin123
--   Cliente: cliente@correo.com   / cliente123
INSERT IGNORE INTO `usuario` (`nombre`, `correo`, `telefono`, `rol`, `password_hash`) VALUES
  ('Administrador', 'admin@barberia.com', '999000111', 'admin', '5b0dba1b16125530fed4300ea0b29941:bcbb74499ded61bdc6e964b41275466fb3c00262e20cb7302e7462a80cd3361a7db4869be983b5f3cc34e5366b14f8b3d5c9dfea388ae068f990248a3b5b7cc1'),
  ('Cliente de prueba', 'cliente@correo.com', '987654321', 'cliente', '1c430f83b6e824da16c7b2be4678e243:822c4516a4745b5ecbe63c18430cd486e66def008f19c2c8d95021d49887354c906b454877354a6eb23e079a3cae225a54efc279d6ed861e3b7423070c9bcf16');
