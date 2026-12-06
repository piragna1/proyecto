import { enviarNotificacionTurno } from '../services/notificacionesService.js';
import { crearPreferenciaCancelacion, mercadoPagoConfigurado, obtenerPagoMercadoPago } from '../services/mercadoPagoService.js';

// Franja horaria en la que se pueden agendar turnos (extremos incluidos).
// Los servicios no tienen duración cargada, así que la restricción aplica solo
// a la hora de inicio.
const HORARIO_MINIMO = '08:00';
const HORARIO_MAXIMO = '19:30';
const MINUTOS_MINIMO = 8 * 60;
const MINUTOS_MAXIMO = 19 * 60 + 30;

function validarFechasTurno(body, res) {
    const { fechaHoraInicio } = body;
    if (!fechaHoraInicio) {
        res.status(400).json({ mensaje: "Fecha requerida" });
        return null;
    }

    const inicio = new Date(fechaHoraInicio);

    if (isNaN(inicio.getTime())) {
        res.status(400).json({ mensaje: "Formato de fecha inválido" });
        return null;
    }

    // El mensaje no dice "crear" porque esta función la usan altas y modificaciones.
    if (inicio < new Date()) {
        res.status(400).json({ mensaje: "No se puede agendar un turno en el pasado" });
        return null;
    }

    // La hora se lee del Date ya parseado: los getters locales devuelven los
    // mismos componentes del string original, así que no depende de la zona
    // horaria del servidor.
    const minutosDelDia = inicio.getHours() * 60 + inicio.getMinutes();
    if (minutosDelDia < MINUTOS_MINIMO || minutosDelDia > MINUTOS_MAXIMO) {
        res.status(400).json({ mensaje: `El horario debe estar entre las ${HORARIO_MINIMO} y las ${HORARIO_MAXIMO}` });
        return null;
    }

    return { inicio, inicioStr: fechaHoraInicio };
}

// Verifica que un usuario no tenga más de un turno en el mismo día
function verificarUnTurnoPorDia(db, idUsuario, fechaHoraInicio, res, excluirId, callback, mensaje) {
    let query = 'select count(*) as cantidad from turnos where id_usuario = ? and date(fecha_hora_inicio) = date(?)';
    const params = [idUsuario, fechaHoraInicio];

    if (excluirId) {
        query += ' and id != ?';
        params.push(excluirId);
    }

    db.query(query, params, (err, filas) => {
        if (err) {
            return res.status(500).json({ mensaje: "Error al verificar turnos del usuario" });
        }

        if (filas && filas[0].cantidad > 0) {
            return res.status(409).json({ mensaje });
        }

        callback();
    });
}

// Verifica solapamiento e inserta el turno (compartido por alta normal y alta de mostrador)
function insertarTurnoConCliente(db, res, { idUsuario, idServicio, inicioStr, respuesta, mensajeExisteTurno }) {
    verificarUnTurnoPorDia(db, idUsuario, inicioStr, res, null, () => {
        db.query(
            `select * from turnos where id_servicio = ? and fecha_hora_inicio = ?`,
            [idServicio, inicioStr],
            (err, result) => {
                if (err) {
                    return res.status(500).json({ mensaje: "Error al verificar disponibilidad" });
                }

                if (result && result.length > 0) {
                    return res.status(409).json({
                        mensaje: "Ese horario no está disponible"
                    });
                }

                db.query(
                "insert into turnos (id_usuario, id_servicio, fecha_hora_inicio) values (?,?,?)",
                [idUsuario, idServicio, inicioStr],
                (err, result2) => {
                    if (err) {
                        return res.status(500).json({ mensaje: "Error al crear turno" });
                    }
                    enviarNotificacionTurno(db, { idUsuario, idServicio, tipo: 'creacion', actual: inicioStr });
                    return res.status(201).json({ id: result2.insertId, ...respuesta });
                    }
                );
            }
        );
    }, mensajeExisteTurno);
}

export function obtenerTurnos(db) {
    return (req, res) => {
        const { fecha } = req.query;

        if (fecha !== undefined) {
            if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
                return res.status(400).json({ mensaje: "Formato de fecha inválido. Use YYYY-MM-DD" });
            }
        }

        let query = "select t.*, case when p.id is null then 0 else 1 end as pagado, p.monto as monto_pagado from turnos t left join pagos p on p.id_turno = t.id";
        const params = [];

        if (req.user.rol === 'cliente') {
            query += " where t.id_usuario = ? and p.id is null";
            params.push(req.user.id);
            if (fecha !== undefined) {
                query += " and date(t.fecha_hora_inicio) = ?";
                params.push(fecha);
            }
        } else {
            if (fecha !== undefined) {
                query += " where date(t.fecha_hora_inicio) = ?";
                params.push(fecha);
            }
        }

        query += " order by t.fecha_hora_inicio";

        db.query(query, params, (err, result) => {
            if (err) {
                return res.status(500).json({ mensaje: "Error al obtener turnos" });
            }
            
            if (!result) {
                return res.json([]);
            }
            
            res.json(result);
        });
    };
};

export function obtenerTurnoPorId(db) {
    return (req, res) => {
        const { id } = req.params;
        
        if (!id || isNaN(id)) {
            return res.status(400).json({ mensaje: "ID inválido" });
        }
        
        db.query("select * from turnos where id = ?", [id],
            (err, result) => {
                if (err) {
                    return res.status(500).json({ mensaje: "Error al obtener turno" });
                }
                
                if (!result || result.length === 0) {
                    return res.status(404).json({ mensaje: "Turno no encontrado" });
                }

                if (req.user.rol === 'cliente' && Number(result[0].id_usuario) !== Number(req.user.id)) {
                    return res.status(403).json({ mensaje: "No autorizado" });
                }
                
                res.json(result[0]);
            }
        );
    };
};

export function insertarTurno(db) {
    return (req, res) => {
        const turno = req.body;

        // Validar estructura
        if (!turno || !turno.usuario || !turno.servicio) {
            return res.status(400).json({ mensaje: "Datos incompletos" });
        }

        if (!turno.usuario.id || !turno.servicio.id) {
            return res.status(400).json({ mensaje: "ID usuario o servicio inválido" });
        }

        // Un cliente solo puede reservar turnos para sí mismo
        const idUsuario = req.user.rol === 'cliente' ? req.user.id : turno.usuario.id;

        const validacionFechas = validarFechasTurno(req.body, res);
        if (!validacionFechas) return;

        insertarTurnoConCliente(db, res, {
            idUsuario: idUsuario,
            idServicio: turno.servicio.id,
            ...validacionFechas,
            respuesta: turno,
            mensajeExisteTurno: "No puedes reservar 2 turnos para el mismo dia",
        });
    };
};

export function insertarTurnoMostrador(db) {
    return (req, res) => {
        const { idServicio, fechaHoraInicio, nombre, telefono } = req.body;

        if (!idServicio || !fechaHoraInicio || !nombre || !telefono) {
            return res.status(400).json({ mensaje: "Datos incompletos" });
        }

        const idServicioNum = Number(idServicio);
        if (!idServicioNum || isNaN(idServicioNum)) {
            return res.status(400).json({ mensaje: "Servicio inválido" });
        }

        if (typeof nombre !== 'string' || nombre.trim().length === 0) {
            return res.status(400).json({ mensaje: "Nombre requerido" });
        }

        if (typeof telefono !== 'string' || telefono.trim().length === 0 || !/^\+?549\d{10}$|^\d{10}$/.test(telefono.trim())) {
            return res.status(400).json({ mensaje: "Teléfono inválido (debe ser un número de Argentina)" });
        }

        const validacionFechas = validarFechasTurno(req.body, res);
        if (!validacionFechas) return;

        // Validar que el servicio exista
        db.query('select id from servicios where id = ?', [idServicioNum], (errServ, servicios) => {
            if (errServ) {
                return res.status(500).json({ mensaje: "Error al verificar servicio" });
            }

            if (!servicios || servicios.length === 0) {
                return res.status(404).json({ mensaje: "Servicio no encontrado" });
            }

            // Reutilizar usuario si el teléfono ya existe (registrado o mostrador)
            db.query('select id from usuarios where telefono = ?', [telefono.trim()], (errUsr, usuarios) => {
                if (errUsr) {
                    return res.status(500).json({ mensaje: "Error al verificar cliente" });
                }

                if (usuarios && usuarios.length > 0) {
                    return insertarTurnoConCliente(db, res, {
                        idUsuario: usuarios[0].id,
                        idServicio: idServicioNum,
                        ...validacionFechas,
                        respuesta: { fechaHoraInicio, nombre, telefono },
                        mensajeExisteTurno: "El usuario ya tiene un turno reservado para ese día",
                    });
                }

                // Crear cliente de mostrador: queda solo con nombre y teléfono.
                // El email y la clave se definen cuando el cliente se registra.
                db.query(
                    'INSERT INTO usuarios (nombre, email, telefono, clave, rol, superadmin, direccion, mostrador) VALUES (?,?,?,?,?,?,?,?)',
                    [nombre.trim(), null, telefono.trim(), null, 'cliente', false, null, true],
                    (errInsert, result) => {
                        if (errInsert) {
                            console.error('Error al crear cliente de mostrador:', errInsert.message);
                            return res.status(500).json({ mensaje: "Error al crear cliente: " + errInsert.message });
                        }

                        return insertarTurnoConCliente(db, res, {
                            idUsuario: result.insertId,
                            idServicio: idServicioNum,
                            ...validacionFechas,
                            respuesta: { fechaHoraInicio, nombre, telefono },
                            mensajeExisteTurno: "El usuario ya tiene un turno reservado para ese día",
                        });
                    }
                );
            });
        });
    };
};

function borrarTurnoYNotificar(db, turno, res, payloadExtra = {}) {
    db.query('delete from turnos where id = ?', [turno.id], (err, result) => {
        if (err) {
            return res.status(500).json({ mensaje: "Error al eliminar turno" });
        }
        if (!result || result.affectedRows === 0) {
            return res.status(404).json({ mensaje: "Turno no encontrado" });
        }
        enviarNotificacionTurno(db, {
            idUsuario: turno.id_usuario,
            idServicio: turno.id_servicio,
            tipo: 'eliminacion',
            anterior: turno.fecha_hora_inicio,
        });
        return res.json({ mensaje: "Turno eliminado", cancelado: true, requierePago: false, ...payloadExtra });
    });
}

export function eliminarTurno(db) {
    return (req, res) => {
        const { id } = req.params;
        if (!id || isNaN(id)) {
            return res.status(400).json({ mensaje: "ID invalido" });
        }
        db.query('select * from turnos where id = ?', [id], (errCheck, filas) => {
            if (errCheck) {
                return res.status(500).json({ mensaje: "Error al verificar turno" });
            }
            if (!filas || filas.length === 0) {
                return res.status(404).json({ mensaje: "Turno no encontrado" });
            }
            if (req.user.rol === 'peluquero') {
                return res.status(403).json({ mensaje: "No autorizado" });
            }
            if (req.user.rol === 'cliente' && Number(filas[0].id_usuario) !== Number(req.user.id)) {
                return res.status(403).json({ mensaje: "No autorizado" });
            }
            db.query('select id from pagos where id_turno = ?', [id], (errPago, pagos) => {
                if (errPago) {
                    return res.status(500).json({ mensaje: "Error al verificar pago" });
                }
                if (pagos && pagos.length > 0) {
                    return res.status(400).json({ mensaje: "No se puede eliminar un turno ya pagado" });
                }
                return borrarTurnoYNotificar(db, filas[0], res);
            });
        });
    };
};


export function solicitarCancelacionTurno(db) {
    return async (req, res) => {
        const { id } = req.params;
        if (!id || isNaN(id)) {
            return res.status(400).json({ mensaje: "ID invalido" });
        }
        if (req.user.rol !== 'cliente') {
            return res.status(403).json({ mensaje: "Solo el cliente puede solicitar esta cancelacion" });
        }

        db.query(
            `select t.*, s.tipo as servicio_tipo, s.precio as servicio_precio, u.nombre as nombre_cliente
             from turnos t
             join servicios s on s.id = t.id_servicio
             join usuarios u on u.id = t.id_usuario
             where t.id = ?`,
            [id],
            (errTurno, filas) => {
                if (errTurno) return res.status(500).json({ mensaje: "Error al verificar turno" });
                if (!filas || filas.length === 0) return res.status(404).json({ mensaje: "Turno no encontrado" });

                const turno = filas[0];
                if (Number(turno.id_usuario) !== Number(req.user.id)) {
                    return res.status(403).json({ mensaje: "No autorizado" });
                }

                db.query('select id from pagos where id_turno = ?', [id], async (errPago, pagos) => {
                    if (errPago) return res.status(500).json({ mensaje: "Error al verificar pago" });
                    if (pagos && pagos.length > 0) {
                        return res.status(400).json({ mensaje: "No se puede cancelar un turno ya pagado" });
                    }

                    const inicio = new Date(turno.fecha_hora_inicio);
                    const ahora = new Date();
                    const minRest = (inicio.getTime() - ahora.getTime()) / 60000;

                    if (minRest <= 0) {
                        return res.status(400).json({ mensaje: "No se puede cancelar un turno que ya paso o esta en curso" });
                    }

                    if (minRest > 15) {
                        return borrarTurnoYNotificar(db, turno, res);
                    }

                    if (!mercadoPagoConfigurado()) {
                        return res.status(503).json({ mensaje: "La cancelacion tardia requiere pago online, pero Mercado Pago no esta configurado" });
                    }
                    if (!process.env.BACKEND_PUBLIC_URL || !process.env.BACKEND_PUBLIC_URL.trim()) {
                        return res.status(503).json({ mensaje: "Falta BACKEND_PUBLIC_URL para confirmar el pago por webhook" });
                    }

                    const monto = Number((Number(turno.servicio_precio) * 0.5).toFixed(2));
                    if (!Number.isFinite(monto) || monto <= 0) {
                        return res.status(500).json({ mensaje: "No se pudo calcular el monto de penalidad" });
                    }

                    db.query(
                        "select * from cancelaciones_turno where id_turno = ? and id_usuario = ? and estado = 'pendiente' order by id desc limit 1",
                        [turno.id, turno.id_usuario],
                        async (errBusq, pendientes) => {
                            if (errBusq) return res.status(500).json({ mensaje: "Error al verificar cancelacion pendiente" });
                            const pendiente = pendientes && pendientes[0];

                            const reusar = pendiente && pendiente.mp_preference_id && pendiente.monto && Number(pendiente.monto) === monto;
                            try {
                                let initPoint = null;
                                let preferenceId = pendiente ? pendiente.mp_preference_id : null;
                                let externalReference = pendiente ? pendiente.external_reference : null;

                                if (!reusar) {
                                    externalReference = `cancelacion-${turno.id}-${turno.id_usuario}-${Date.now()}`;
                                    const pref = await crearPreferenciaCancelacion({
                                        turnoId: turno.id,
                                        usuarioId: turno.id_usuario,
                                        monto,
                                        descripcion: `Penalidad 50% cancelacion tardia - ${turno.servicio_tipo}`,
                                        externalReference
                                    });
                                    initPoint = pref.initPoint;
                                    preferenceId = pref.id;
                                }

                                const guardarRespuesta = (idCancelacion) => {
                                    if (!initPoint) {
                                        // Reusar preferencia previa: reconstruir init_point no es posible sin guardarlo; crear una nueva limpia
                                        return crearPreferenciaCancelacion({
                                            turnoId: turno.id,
                                            usuarioId: turno.id_usuario,
                                            monto,
                                            descripcion: `Penalidad 50% cancelacion tardia - ${turno.servicio_tipo}`,
                                            externalReference: externalReference || `cancelacion-${turno.id}-${turno.id_usuario}-${Date.now()}`
                                        }).then((pref) => {
                                            db.query('update cancelaciones_turno set mp_preference_id = ?, external_reference = ?, monto = ?, fecha_actualizacion = now() where id = ?', [pref.id, externalReference, monto, idCancelacion]);
                                            return res.json({ cancelado: false, requierePago: true, monto, initPoint: pref.initPoint, cancelacionId: idCancelacion });
                                        }).catch((e) => {
                                            console.error('[cancelacion] Error recreando preferencia MP:', e.message);
                                            return res.status(502).json({ mensaje: 'No se pudo iniciar el pago con Mercado Pago' });
                                        });
                                    }
                                    return res.json({ cancelado: false, requierePago: true, monto, initPoint, cancelacionId: idCancelacion });
                                };

                                if (pendiente) {
                                    db.query(
                                        'update cancelaciones_turno set monto = ?, mp_preference_id = ?, external_reference = ?, estado = ?, fecha_actualizacion = now() where id = ?',
                                        [monto, preferenceId, externalReference, 'pendiente', pendiente.id],
                                        (errUpd) => {
                                            if (errUpd) return res.status(500).json({ mensaje: "Error al actualizar cancelacion pendiente" });
                                            return guardarRespuesta(pendiente.id);
                                        }
                                    );
                                } else {
                                    db.query(
                                        `insert into cancelaciones_turno (id_turno, id_usuario, monto, estado, mp_preference_id, external_reference, nombre_cliente, servicio_tipo, horario_turno)
                                         values (?,?,?,?,?,?,?,?,?)`,
                                        [turno.id, turno.id_usuario, monto, 'pendiente', preferenceId, externalReference, turno.nombre_cliente, turno.servicio_tipo, turno.fecha_hora_inicio],
                                        (errIns, resultIns) => {
                                            if (errIns) {
                                                console.error('[cancelacion] Error guardando cancelacion:', errIns.message);
                                                return res.status(500).json({ mensaje: "Error al registrar cancelacion pendiente" });
                                            }
                                            return guardarRespuesta(resultIns.insertId);
                                        }
                                    );
                                }
                            } catch (e) {
                                console.error('[cancelacion] Error creando preferencia MP:', e.message);
                                return res.status(502).json({ mensaje: 'No se pudo iniciar el pago con Mercado Pago' });
                            }
                        }
                    );
                });
            }
        );
    };
}

export function actualizarTurno(db) {
    return (req, res) => {
        const { usuario, servicio, fechaHoraInicio, motivo } = req.body;
        const { id } = req.params;
        
        // Validar ID
        if (!id || isNaN(id)) {
            return res.status(400).json({ mensaje: "ID inválido" });
        }

        // El motivo es obligatorio cuando modifica un administrador
        if (req.user.rol === 'administrador' && (!motivo || motivo.trim().length === 0)) {
            return res.status(400).json({ mensaje: "El motivo de la modificación es requerido" });
        }

        // El peluquero no modifica turnos; el cliente solo puede modificar turnos propios
        db.query('select * from turnos where id = ?', [id], (errCheck, filas) => {
            if (errCheck) {
                return res.status(500).json({ mensaje: "Error al verificar turno" });
            }

            if (!filas || filas.length === 0) {
                return res.status(404).json({ mensaje: "Turno no encontrado" });
            }

            if (req.user.rol === 'peluquero') {
                return res.status(403).json({ mensaje: "No autorizado" });
            }

            if (req.user.rol === 'cliente' && Number(filas[0].id_usuario) !== Number(req.user.id)) {
                return res.status(403).json({ mensaje: "No autorizado" });
            }

            db.query('select id from pagos where id_turno = ?', [id], (errPago, pagos) => {
                if (errPago) {
                    return res.status(500).json({ mensaje: "Error al verificar pago" });
                }

                if (pagos && pagos.length > 0) {
                    return res.status(400).json({ mensaje: "No se puede modificar un turno ya pagado" });
                }

                const turnoAnterior = filas[0];

                // Un cliente solo puede modificar sus propios turnos
                const idUsuario = req.user.rol === 'cliente' ? req.user.id : usuario.id;
                
                // Validar estructura
                if (!usuario || !servicio) {
                    return res.status(400).json({ mensaje: "Datos incompletos" });
                }
                
                if (!usuario.id || !servicio.id) {
                    return res.status(400).json({ mensaje: "ID usuario o servicio inválido" });
                }
                
                // Validar fechas (mismo helper que las altas, para que no puedan divergir)
                if (!validarFechasTurno(req.body, res)) return;
                
                // Validar que el usuario no supere un turno por día y que el horario no este ocupado (excluyendo este turno)
                verificarUnTurnoPorDia(db, idUsuario, fechaHoraInicio, res, id, () => {
                    db.query(
                    `select * from turnos where id_servicio = ? and id != ? and fecha_hora_inicio = ?`,
                    [servicio.id, id, fechaHoraInicio],
                    (err, result) => {
                        if (err) {
                            return res.status(500).json({ mensaje: "Error al verificar disponibilidad" });
                        }
                        
                        if (result && result.length > 0) {
                            return res.status(409).json({ 
                                mensaje: "Ese horario no está disponible" 
                            });
                        }
                        
                        // Actualizar turno
                        db.query(
                            'update turnos set id_usuario = ?, id_servicio = ?, fecha_hora_inicio = ? where id = ?',
                            [idUsuario, servicio.id, fechaHoraInicio, id],
                            (err, result) => {
                                if (err) {
                                    return res.status(500).json({ mensaje: "Error al actualizar turno" });
                                }
                                
                                if (!result || result.affectedRows === 0) {
                                    return res.status(404).json({ mensaje: "Turno no encontrado" });
                                }

                    enviarNotificacionTurno(db, {
                        idUsuario: idUsuario,
                        idServicio: servicio.id,
                        idServicioAnterior: turnoAnterior.id_servicio,
                        tipo: 'modificacion',
                        motivo,
                        anterior: turnoAnterior.fecha_hora_inicio,
                        actual: fechaHoraInicio
                    });

                                res.json({ mensaje: "Turno actualizado" });
                            }
                        );
                    }
                    );
                }, "El usuario ya tiene un turno reservado para ese día");
            });
        });
    };
};