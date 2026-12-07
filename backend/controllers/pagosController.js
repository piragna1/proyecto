//pagosController.js
// Gestión de pagos en mostrador: registra el cobro de un turno (efectivo/transferencia)
// y expone el historial con total recaudado. El pago guarda un snapshot del cliente,
// servicio y horario para conservar el historial aunque el turno luego se elimine.
import { enviarNotificacionTurno } from '../services/notificacionesService.js';
import { obtenerPagoMercadoPago } from '../services/mercadoPagoService.js';

const METODOS_MANUALES = ['efectivo', 'transferencia', 'debito', 'credito'];
const METODOS_VALIDOS = [...METODOS_MANUALES, 'mercadopago'];

export function registrarPago(db) {
    return (req, res) => {
        const { idTurno, metodo, monto } = req.body;

        if (!idTurno || isNaN(idTurno)) {
            return res.status(400).json({ mensaje: "ID de turno inválido" });
        }

        if (!metodo || !METODOS_MANUALES.includes(metodo)) {
            return res.status(400).json({ mensaje: "Metodo de pago invalido (efectivo, transferencia, debito o credito)" });
        }

        db.query(
            `select t.id as id_turno, t.id_usuario, t.id_servicio, t.fecha_hora_inicio as horario,
                    s.tipo as servicio_tipo, s.precio, u.nombre as nombre_cliente, u.telefono as telefono_cliente
             from turnos t
             join servicios s on s.id = t.id_servicio
             join usuarios u on u.id = t.id_usuario
             where t.id = ?`,
            [idTurno],
            (err, filas) => {
                if (err) {
                    return res.status(500).json({ mensaje: "Error al verificar turno" });
                }

                if (!filas || filas.length === 0) {
                    return res.status(404).json({ mensaje: "Turno no encontrado" });
                }

                db.query('select id from pagos where id_turno = ?', [idTurno], (errPago, pagos) => {
                    if (errPago) {
                        return res.status(500).json({ mensaje: "Error al verificar pago" });
                    }

                    if (pagos && pagos.length > 0) {
                        return res.status(409).json({ mensaje: "El turno ya está pagado" });
                    }

                    const turno = filas[0];
                    const montoFinal = (monto === undefined || monto === null || monto === '')
                        ? Number(turno.precio)
                        : Number(monto);

                    if (isNaN(montoFinal) || montoFinal <= 0) {
                        return res.status(400).json({ mensaje: "Monto inválido" });
                    }

                    db.query(
                        `insert into pagos (id_turno, id_usuario, monto, metodo, nombre_cliente, servicio_tipo, horario_turno, telefono_cliente)
                         values (?,?,?,?,?,?,?,?)`,
                        [idTurno, turno.id_usuario, montoFinal, metodo, turno.nombre_cliente, turno.servicio_tipo, turno.horario, turno.telefono_cliente || null],
                        (errInsert, result) => {
                            if (errInsert) {
                                console.error('Error al registrar pago:', errInsert.message);
                                return res.status(500).json({ mensaje: "Error al registrar pago" });
                            }

                            // Aviso al cliente del turno cobrado (fire-and-forget;
                            // un fallo del envío no bloquea la respuesta).
                            enviarNotificacionTurno(db, {
                                idUsuario: turno.id_usuario,
                                idServicio: turno.id_servicio,
                                tipo: 'pago',
                                monto: montoFinal,
                                metodo,
                                actual: turno.horario,
                            });

                            return res.status(201).json({ id: result.insertId, idTurno, monto: montoFinal, metodo });
                        }
                    );
                });
            }
        );
    };
}

export function obtenerPagos(db) {
    return (req, res) => {
        const { fecha, desde, hasta, cliente, telefono, servicio, horario, metodo, montoMin, montoMax } = req.query;

        const condiciones = [];
        const params = [];

        if (fecha !== undefined) {
            if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
                return res.status(400).json({ mensaje: "Formato de fecha inválido. Use YYYY-MM-DD" });
            }
            if (desde !== undefined || hasta !== undefined) {
                return res.status(400).json({ mensaje: "No se puede combinar 'fecha' con el rango de fechas" });
            }
            condiciones.push('date(fecha_pago) = ?');
            params.push(fecha);
        }

        if (desde !== undefined) {
            if (typeof desde !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(desde)) {
                return res.status(400).json({ mensaje: "Formato de 'desde' inválido. Use YYYY-MM-DD" });
            }
            condiciones.push('date(fecha_pago) >= ?');
            params.push(desde);
        }

        if (hasta !== undefined) {
            if (typeof hasta !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) {
                return res.status(400).json({ mensaje: "Formato de 'hasta' inválido. Use YYYY-MM-DD" });
            }
            condiciones.push('date(fecha_pago) <= ?');
            params.push(hasta);
        }

        if (desde !== undefined && hasta !== undefined && desde > hasta) {
            return res.status(400).json({ mensaje: "El rango de fechas está invertido" });
        }

        if (cliente !== undefined && cliente !== '') {
            condiciones.push('nombre_cliente like ?');
            params.push(`%${cliente}%`);
        }

        if (telefono !== undefined && telefono !== '') {
            condiciones.push('telefono_cliente like ?');
            params.push(`%${telefono}%`);
        }

        if (servicio !== undefined && servicio !== '') {
            condiciones.push('servicio_tipo like ?');
            params.push(`%${servicio}%`);
        }

        if (horario !== undefined && horario !== '') {
            condiciones.push('horario_turno like ?');
            params.push(`%${horario}%`);
        }

        if (metodo !== undefined && metodo !== '') {
            if (!METODOS_VALIDOS.includes(metodo)) {
                return res.status(400).json({ mensaje: "Metodo de pago invalido" });
            }
            condiciones.push('metodo = ?');
            params.push(metodo);
        }

        if (montoMin !== undefined && montoMin !== '') {
            const min = Number(montoMin);
            if (isNaN(min)) {
                return res.status(400).json({ mensaje: "Monto mínimo inválido" });
            }
            condiciones.push('monto >= ?');
            params.push(min);
        }

        if (montoMax !== undefined && montoMax !== '') {
            const max = Number(montoMax);
            if (isNaN(max)) {
                return res.status(400).json({ mensaje: "Monto máximo inválido" });
            }
            condiciones.push('monto <= ?');
            params.push(max);
        }

        let query = 'select * from pagos';
        if (condiciones.length > 0) {
            query += ' where ' + condiciones.join(' and ');
        }
        query += ' order by fecha_pago desc';

        db.query(query, params, (err, pagos) => {
            if (err) {
                return res.status(500).json({ mensaje: "Error al obtener pagos" });
            }

            const total = (pagos || []).reduce((acc, p) => acc + Number(p.monto), 0);
            return res.json({ pagos: pagos || [], total });
        });
    };
}

export function webhookMercadoPago(db) {
    return async (req, res) => {
        try {
            const topic = req.query?.topic || req.query?.type || req.body?.type || req.body?.topic;
            const paymentId = req.query?.['data.id'] || req.query?.id || req.body?.data?.id || (topic === 'payment' ? req.body?.id : null);

            // MP puede enviar otros tipos de notificaciones; responder 200 para no reintentar innecesariamente.
            if (topic && topic !== 'payment') {
                return res.status(200).json({ recibido: true });
            }
            if (!paymentId) {
                return res.status(200).json({ recibido: true });
            }

            let pagoMp;
            try {
                pagoMp = await obtenerPagoMercadoPago(paymentId);
            } catch (e) {
                console.error('[mp-webhook] No se pudo consultar el pago:', e.message);
                return res.status(200).json({ recibido: true });
            }

            const estado = pagoMp?.status;
            const externalReference = pagoMp?.external_reference || '';
            const metadata = pagoMp?.metadata || {};
            let turnoId = metadata.turno_id || metadata.turnoId;
            let usuarioId = metadata.usuario_id || metadata.usuarioId;
            if ((!turnoId || !usuarioId) && externalReference) {
                const parts = String(externalReference).split('-');
                if (parts[0] === 'pago' && parts[1] === 'turno') {
                    turnoId = turnoId || Number(parts[2]);
                    usuarioId = usuarioId || Number(parts[3]);
                } else if (parts[0] === 'cancelacion') {
                    turnoId = turnoId || Number(parts[1]);
                    usuarioId = usuarioId || Number(parts[2]);
                }
            }
            const esPagoTurno = metadata.tipo === 'pago_turno' || String(externalReference).startsWith('pago-turno-');

            if (!turnoId) {
                console.error('[mp-webhook] Pago sin turno asociado:', paymentId);
                return res.status(200).json({ recibido: true });
            }

            if (esPagoTurno) {
                return procesarPagoTurnoOnline(db, { paymentId, pagoMp, estado, turnoId, usuarioId, res });
            }

            return procesarCancelacionTardia(db, { paymentId, pagoMp, estado, turnoId, usuarioId, res });
        } catch (e) {
            console.error('[mp-webhook] Error inesperado:', e.message);
            return res.status(200).json({ recibido: true });
        }
    };
}

function procesarCancelacionTardia(db, { paymentId, pagoMp, estado, turnoId, usuarioId, res }) {
    db.query(
        "select * from cancelaciones_turno where id_turno = ? and (id_usuario = ? or ? is null) order by id desc limit 1",
        [turnoId, usuarioId, usuarioId],
        (errBusq, filas) => {
            if (errBusq) {
                console.error('[mp-webhook] Error buscando cancelacion:', errBusq.message);
                return res.status(200).json({ recibido: true });
            }
            const cancelacion = filas && filas[0];
            if (!cancelacion) {
                console.error('[mp-webhook] No hay cancelacion pendiente para turno:', turnoId);
                return res.status(200).json({ recibido: true });
            }

            if (cancelacion.estado === 'aprobada') {
                return res.status(200).json({ recibido: true, ok: true });
            }

            if (estado !== 'approved') {
                const nuevoEstado = (estado === 'rejected' || estado === 'cancelled') ? 'rechazada' : 'pendiente';
                db.query('update cancelaciones_turno set estado = ?, mp_payment_id = ?, fecha_actualizacion = now() where id = ?', [nuevoEstado, String(paymentId), cancelacion.id]);
                return res.status(200).json({ recibido: true, estado: nuevoEstado });
            }

            const montoAprobado = Number(pagoMp?.transaction_amount || 0);
            const montoEsperado = Number(cancelacion.monto || 0);
            if (montoAprobado < montoEsperado) {
                console.error('[mp-webhook] Monto insuficiente:', montoAprobado, '<', montoEsperado);
                return res.status(200).json({ recibido: true });
            }

            db.query('select id from cancelaciones_turno where mp_payment_id = ? and id <> ?', [String(paymentId), cancelacion.id], (errDup, dup) => {
                if (errDup) {
                    console.error('[mp-webhook] Error verificando duplicado:', errDup.message);
                    return res.status(200).json({ recibido: true });
                }
                if (dup && dup.length > 0) {
                    return res.status(200).json({ recibido: true, ok: true });
                }

                db.query(
                    "update cancelaciones_turno set estado = 'aprobada', mp_payment_id = ?, fecha_actualizacion = now() where id = ? and estado <> 'aprobada'",
                    [String(paymentId), cancelacion.id],
                    (errUpd, upd) => {
                        if (errUpd) {
                            console.error('[mp-webhook] Error actualizando cancelacion:', errUpd.message);
                            return res.status(200).json({ recibido: true });
                        }
                        if (!upd || upd.affectedRows === 0) {
                            return res.status(200).json({ recibido: true, ok: true });
                        }

                        db.query('select id, id_usuario, id_servicio, fecha_hora_inicio, estado from turnos where id = ?', [cancelacion.id_turno], (errT, turnos) => {
                            if (errT) {
                                console.error('[mp-webhook] Error buscando turno para borrar:', errT.message);
                                return res.status(200).json({ recibido: true });
                            }
                            const turno = turnos && turnos[0];
                            if (!turno) {
                                console.log('[mp-webhook] Pago aprobado pero el turno ya no existe (idempotente). turno=', cancelacion.id_turno);
                                return res.status(200).json({ recibido: true, ok: true });
                            }

                            if (turno.estado === 'cancelado') {
                                console.log('[mp-webhook] Turno ya estaba cancelado (idempotente). turno=', turno.id);
                                return res.status(200).json({ recibido: true, ok: true });
                            }
                            db.query("update turnos set estado = 'cancelado', motivo_cancelacion = ?, cancelado_en = now() where id = ? and estado = 'activo'", ['Cancelacion tardia (penalidad 50% abonada por Mercado Pago)', turno.id], (errDel, upd) => {
                                if (errDel) {
                                    console.error('[mp-webhook] Error cancelando turno tras pago:', errDel.message);
                                    return res.status(200).json({ recibido: true });
                                }
                                if (!upd || upd.affectedRows === 0) {
                                    console.log('[mp-webhook] Turno ya estaba cancelado (idempotente). turno=', turno.id);
                                    return res.status(200).json({ recibido: true, ok: true });
                                }
                                enviarNotificacionTurno(db, {
                                    idUsuario: turno.id_usuario,
                                    idServicio: turno.id_servicio,
                                    tipo: 'eliminacion',
                                    anterior: turno.fecha_hora_inicio,
                                    motivo: 'Cancelacion tardia (penalidad 50% abonada por Mercado Pago)'
                                });
                                console.log('[mp-webhook] Turno cancelado por penalidad aprobada. turno=', turno.id, 'payment=', paymentId);
                                return res.status(200).json({ recibido: true, ok: true, turnoCancelado: true });
                            });
                        });
                    }
                );
            });
        }
    );
}

function procesarPagoTurnoOnline(db, { paymentId, pagoMp, estado, turnoId, usuarioId, res }) {
    db.query(
        "select * from pagos_online_turno where id_turno = ? and (id_usuario = ? or ? is null) order by id desc limit 1",
        [turnoId, usuarioId, usuarioId],
        (errBusq, filas) => {
            if (errBusq) {
                console.error('[mp-webhook] Error buscando pago online:', errBusq.message);
                return res.status(200).json({ recibido: true });
            }
            const pagoOnline = filas && filas[0];
            if (!pagoOnline) {
                console.error('[mp-webhook] No hay pago online pendiente para turno:', turnoId);
                return res.status(200).json({ recibido: true });
            }
            if (pagoOnline.estado === 'aprobada') {
                return res.status(200).json({ recibido: true, ok: true });
            }

            if (estado !== 'approved') {
                const nuevoEstado = (estado === 'rejected' || estado === 'cancelled') ? 'rechazada' : 'pendiente';
                db.query('update pagos_online_turno set estado = ?, mp_payment_id = ?, fecha_actualizacion = now() where id = ?', [nuevoEstado, String(paymentId), pagoOnline.id]);
                return res.status(200).json({ recibido: true, estado: nuevoEstado });
            }

            const montoAprobado = Number(pagoMp?.transaction_amount || 0);
            const montoEsperado = Number(pagoOnline.monto || 0);
            if (montoAprobado < montoEsperado) {
                console.error('[mp-webhook] Monto insuficiente (pago turno):', montoAprobado, '<', montoEsperado);
                return res.status(200).json({ recibido: true });
            }

            db.query('select id from pagos_online_turno where mp_payment_id = ? and id <> ?', [String(paymentId), pagoOnline.id], (errDup, dup) => {
                if (errDup) {
                    console.error('[mp-webhook] Error verificando duplicado pago online:', errDup.message);
                    return res.status(200).json({ recibido: true });
                }
                if (dup && dup.length > 0) {
                    return res.status(200).json({ recibido: true, ok: true });
                }

                db.query(
                    "update pagos_online_turno set estado = 'aprobada', mp_payment_id = ?, fecha_actualizacion = now() where id = ? and estado <> 'aprobada'",
                    [String(paymentId), pagoOnline.id],
                    (errUpd, upd) => {
                        if (errUpd) {
                            console.error('[mp-webhook] Error actualizando pago online:', errUpd.message);
                            return res.status(200).json({ recibido: true });
                        }
                        if (!upd || upd.affectedRows === 0) {
                            return res.status(200).json({ recibido: true, ok: true });
                        }

                        db.query('select id from pagos where id_turno = ?', [turnoId], (errPagoExist, pagosExist) => {
                            if (errPagoExist) {
                                console.error('[mp-webhook] Error verificando pago existente:', errPagoExist.message);
                                return res.status(200).json({ recibido: true });
                            }
                            if (pagosExist && pagosExist.length > 0) {
                                console.log('[mp-webhook] Pago de turno ya registrado (idempotente). turno=', turnoId);
                                return res.status(200).json({ recibido: true, ok: true });
                            }

                            db.query(
                                `select t.id as id_turno, t.id_usuario, t.id_servicio, t.fecha_hora_inicio as horario,
                                        s.tipo as servicio_tipo, s.precio, u.nombre as nombre_cliente, u.telefono as telefono_cliente
                                 from turnos t
                                 join servicios s on s.id = t.id_servicio
                                 join usuarios u on u.id = t.id_usuario
                                 where t.id = ?`,
                                [turnoId],
                                (errTurno, turnos) => {
                                    if (errTurno) {
                                        console.error('[mp-webhook] Error buscando turno para registrar pago:', errTurno.message);
                                        return res.status(200).json({ recibido: true });
                                    }
                                    const turno = turnos && turnos[0];
                                    if (!turno) {
                                        console.log('[mp-webhook] Pago aprobado pero el turno ya no existe. turno=', turnoId);
                                        return res.status(200).json({ recibido: true, ok: true });
                                    }

                                    db.query(
                                        `insert into pagos (id_turno, id_usuario, monto, metodo, nombre_cliente, servicio_tipo, horario_turno, telefono_cliente)
                                         values (?,?,?,?,?,?,?,?)`,
                                        [turno.id_turno, turno.id_usuario, montoAprobado || montoEsperado, 'mercadopago', turno.nombre_cliente, turno.servicio_tipo, turno.horario, turno.telefono_cliente || null],
                                        (errIns) => {
                                            if (errIns) {
                                                console.error('[mp-webhook] Error registrando pago de turno:', errIns.message);
                                                return res.status(200).json({ recibido: true });
                                            }

                                            enviarNotificacionTurno(db, {
                                                idUsuario: turno.id_usuario,
                                                idServicio: turno.id_servicio,
                                                tipo: 'pago',
                                                monto: montoAprobado || montoEsperado,
                                                metodo: 'mercadopago',
                                                actual: turno.horario,
                                            });
                                            console.log('[mp-webhook] Pago de turno registrado. turno=', turno.id_turno, 'payment=', paymentId);
                                            return res.status(200).json({ recibido: true, ok: true, pagoRegistrado: true });
                                        }
                                    );
                                }
                            );
                        });
                    }
                );
            });
        }
    );
}
