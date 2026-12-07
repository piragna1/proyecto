drop database if exists turnera;
create database if not exists turnera;
use turnera;
drop table if exists usuarios;
create table if not exists usuarios(
	id int auto_increment primary key,
    nombre varchar(100) not null,
    email varchar(255) null unique,
    telefono varchar(14) not null unique,
    clave varchar(255) null,
    rol varchar(25) not null,
    superadmin boolean not null,
    direccion varchar(100),
    mostrador boolean not null default false,
    constraint chk_datos_segun_mostrador check (mostrador = 1 or (email is not null and clave is not null))
);
drop table if exists servicios;
create table if not exists servicios(
	id int auto_increment primary key,
    tipo varchar(50) not null unique,
    precio float not null
);
drop table if exists turnos;
create table if not exists turnos(
id int auto_increment primary key,
id_usuario int not null,
id_servicio int not null,
fecha_hora_inicio varchar(100) not null,
estado varchar(20) not null default 'activo',
motivo_cancelacion varchar(255) null,
cancelado_en datetime null,
    constraint fk_turnos_usuario foreign key (id_usuario) references usuarios(id) ON DELETE CASCADE,
    constraint fk_turnos_servicio foreign key (id_servicio) references servicios(id) ON DELETE CASCADE
);
drop table if exists notificaciones;
create table if not exists notificaciones(
	id int auto_increment primary key,
    id_usuario int not null,
    tipo varchar(20) not null,
    motivo varchar(255),
    telefono varchar(20),
    mensaje text not null,
    estado varchar(15) not null,
    fecha_envio datetime,
    constraint fk_notificaciones_usuario foreign key (id_usuario) references usuarios(id) ON DELETE CASCADE
);
drop table if exists pagos;
create table if not exists pagos(
	id int auto_increment primary key,
    id_turno int,
    id_usuario int,
    monto decimal(10,2) not null,
    metodo varchar(15) not null,
    fecha_pago datetime not null default current_timestamp,
    nombre_cliente varchar(100) not null,
    servicio_tipo varchar(50) not null,
    horario_turno varchar(100) not null,
    telefono_cliente varchar(14) default null,
    constraint fk_pagos_turno foreign key (id_turno) references turnos(id) ON DELETE SET NULL,
    constraint fk_pagos_usuario foreign key (id_usuario) references usuarios(id) ON DELETE SET NULL
);
drop table if exists cancelaciones_turno;
create table if not exists cancelaciones_turno(
    id int auto_increment primary key,
    id_turno int,
    id_usuario int,
    monto decimal(10,2) not null,
    estado varchar(20) not null,
    mp_preference_id varchar(100),
    mp_payment_id varchar(100) unique,
    external_reference varchar(120) unique,
    nombre_cliente varchar(100),
    servicio_tipo varchar(50),
    horario_turno varchar(100),
    fecha_creacion datetime not null default current_timestamp,
    fecha_actualizacion datetime not null default current_timestamp on update current_timestamp,
    constraint fk_cancelaciones_turno foreign key (id_turno) references turnos(id) ON DELETE SET NULL,
    constraint fk_cancelaciones_usuario foreign key (id_usuario) references usuarios(id) ON DELETE SET NULL
);
drop table if exists pagos_online_turno;
create table if not exists pagos_online_turno(
    id int auto_increment primary key,
    id_turno int,
    id_usuario int,
    monto decimal(10,2) not null,
    estado varchar(20) not null,
    mp_preference_id varchar(100),
    mp_payment_id varchar(100) unique,
    external_reference varchar(120) unique,
    nombre_cliente varchar(100),
    servicio_tipo varchar(50),
    horario_turno varchar(100),
    fecha_creacion datetime not null default current_timestamp,
    fecha_actualizacion datetime not null default current_timestamp on update current_timestamp,
    constraint fk_pagos_online_turno foreign key (id_turno) references turnos(id) ON DELETE SET NULL,
    constraint fk_pagos_online_usuario foreign key (id_usuario) references usuarios(id) ON DELETE SET NULL
);
