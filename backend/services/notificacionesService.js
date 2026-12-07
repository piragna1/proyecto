//notificacionesService.js
// Avisos de turno: arma el mensaje, lo envía por WhatsApp vía Green API
// (ver whatsappService.js) y registra el intento en la tabla `notificaciones`.
// Estados posibles: 'enviada', 'error' (falló el envío) u 'omitida'
// (notificaciones desactivadas, teléfono inválido/fuera de la lista blanca
// o Green API sin configurar).
import { enviarWhatsapp, gatewayConfigurado } from './whatsappService.js';

function formatearFecha(valor) {
    if (!valor) return null;
    const fecha = new Date(valor);
    if (isNaN(fecha.getTime())) return String(valor);
    const dia = String(fecha.getDate()).padStart(2, '0');
    const mes = String(fecha.getMonth() + 1).padStart(2, '0');
    const hora = String(fecha.getHours()).padStart(2, '0');
    const minutos = String(fecha.getMinutes()).padStart(2, '0');
    return `${dia}/${mes} ${hora}:${minutos}`;
}

export function normalizarTelefono(telefono) {
    if (!telefono) return null;
    let num = String(telefono).replace(/\D/g, '');
    const pais = process.env.PAIS_CODE || '54';
    if (num.startsWith('0')) num = num.slice(1);
    if (!num.startsWith(pais)) num = pais + num;
    // Argentina: los móviles se registran en WhatsApp como 549 + área + número (incluye el 9).
    // Los fijos no tienen WhatsApp, así que si el número no trae el 9 se asume móvil.
    if (pais === '54' && /^54(?!9)/.test(num)) {
        num = num.slice(0, 2) + '9' + num.slice(2);
    }
    return num.length >= 11 && num.length <= 15 ? num : null;
}

function esMismoDia(fecha) {
    if (!fecha) return false;
    const f = new Date(fecha);
    if (isNaN(f.getTime())) return false;
    const hoy = new Date();
    return f.getFullYear() === hoy.getFullYear() && f.getMonth() === hoy.getMonth() && f.getDate() === hoy.getDate();
}

function formatearHora(valor) {
    if (!valor) return null;
    const fecha = new Date(valor);
    if (isNaN(fecha.getTime())) return String(valor);
    const hora = String(fecha.getHours()).padStart(2, '0');
    const minutos = String(fecha.getMinutes()).padStart(2, '0');
    return `${hora}:${minutos}`;
}

export function armarMensaje(tipo, { servicio, motivo, anterior, actual, monto, metodo }) {
    const ubicacion = process.env.UBICACION_NEGOCIO || 'Consultar ubicación';
    const servicioTexto = servicio ? `${servicio.tipo} - ${servicio.precio}` : 'Servicio no disponible';
    const lineas = [];

    if (tipo === 'pago') {
        lineas.push('TURNO COBRADO');
        lineas.push(`Servicio: ${servicioTexto}`);
        if (actual) lineas.push(`Fecha: ${formatearFecha(actual)}`);
        if (monto !== undefined && monto !== null) lineas.push(`Monto: ${monto}`);
        if (metodo) lineas.push(`Método: ${metodo}`);
    } else if (tipo === 'modificacion') {
        lineas.push('TURNO MODIFICADO');
        lineas.push(`Servicio: ${servicioTexto}`);
        if (anterior) lineas.push(`Fecha anterior: ${formatearFecha(anterior)}`);
        if (actual) lineas.push(`Nueva fecha: ${formatearFecha(actual)}`);
        if (motivo) lineas.push(`Motivo: ${motivo}`);
    } else if (tipo === 'eliminacion') {
        lineas.push('TURNO CANCELADO');
        lineas.push(`Servicio: ${servicioTexto}`);
        if (anterior) lineas.push(`Fecha: ${formatearFecha(anterior)}`);
        if (motivo) lineas.push(`Motivo: ${motivo}`);
    } else if (tipo === 'deuda') {
        lineas.push('RECORDATORIO DE PAGO');
        lineas.push(`Servicio: ${servicioTexto}`);
        if (actual) lineas.push(`Fecha: ${formatearFecha(actual)}`);
        if (monto !== undefined && monto !== null) lineas.push(`Monto adeudado: ${monto}`);
    } else {
        lineas.push('NUEVO TURNO RESERVADO');
        lineas.push(`Servicio: ${servicioTexto}`);
        if (actual) lineas.push(`Fecha: ${formatearFecha(actual)}`);
    }

    lineas.push(`Dirección: ${ubicacion}`);
    return lineas.join('\n');
}

function armarMensajePeluquero(tipo, { nombreCliente, servicio, servicioAnterior, anterior, actual }) {
    const nombre = nombreCliente || 'Un cliente';
    const servicioTexto = servicio ? `${servicio.tipo} por $${servicio.precio}` : 'un servicio';
    if (tipo === 'modificacion') {
        const servicioAnteriorTexto = servicioAnterior ? `${servicioAnterior.tipo}` : (servicio ? servicio.tipo : 'un servicio');
        return `El cliente ${nombre} ha modificado su turno de ${servicioAnteriorTexto} a las ${formatearHora(anterior) || '-'} por ${servicioTexto} a las ${formatearHora(actual) || '-'}`;
    }
    return `El cliente ${nombre} ha reservado un turno para ${servicioTexto} a las ${formatearHora(actual) || '-'}`;
}

function registrar(db, { idUsuario, tipo, motivo, telefonoDestino, mensaje, estado, fechaEnvio }) {
    db.query(
        'insert into notificaciones (id_usuario, tipo, motivo, telefono, mensaje, estado, fecha_envio) values (?,?,?,?,?,?,?)',
        [idUsuario, tipo, motivo || null, telefonoDestino || null, mensaje, estado, fechaEnvio || null],
        (err) => {
            if (err) console.error('[notificaciones] Error al registrar:', err.message);
        }
    );
}

function enviarNotificacionPeluqueros(db, { idUsuario, tipo, anterior, actual, servicio, servicioAnterior, nombreCliente }) {
    if (process.env.NOTIFICACIONES_ACTIVO !== 'true') return;
    if (!gatewayConfigurado()) return;
    const aplica = (tipo === 'creación' && esMismoDia(actual)) || (tipo === 'modificacion' && (esMismoDia(actual) || esMismoDia(anterior)));
    if (!aplica) return;

    db.query('select id, nombre, telefono from usuarios where rol = ? and telefono is not null', ['peluquero'], (errPel, peluqueros) => {
        if (errPel) {
            console.error('[notificaciones] No se pudieron obtener peluqueros:', errPel.message);
            return;
        }
        if (!peluqueros || peluqueros.length === 0) return;

        const mensaje = armarMensajePeluquero(tipo, { nombreCliente, servicio, servicioAnterior, anterior, actual });
        peluqueros.forEach((peluquero) => {
            const telefonoDestino = normalizarTelefono(peluquero.telefono);
            const base = { idUsuario, tipo, motivo: null, telefonoDestino, mensaje, fechaEnvio: new Date() };
            if (!telefonoDestino) {
                console.log('[notificaciones] Aviso a peluquero omitido (telefono invalido): ' + peluquero.nombre);
                return registrar(db, { ...base, estado: 'omitida' });
            }
            enviarWhatsapp(telefonoDestino, mensaje)
                .then((sid) => {
                    console.log(`[notificaciones] WhatsApp a peluquero ${peluquero.nombre} (+${telefonoDestino}) (sid: ${sid}):\n${mensaje}`);
                    registrar(db, { ...base, estado: 'enviada' });
                })
                .catch((err) => {
                    console.error(`[notificaciones] Error enviando WhatsApp a peluquero ${peluquero.nombre}:`, err.message);
                    registrar(db, { ...base, estado: 'error' });
                });
        });
    });
}

// Fire-and-forget: arma el aviso de turno, lo envía por WhatsApp a travAcs de
// Green API y lo registra en `notificaciones` con el estado resultante. Un fallo
// del envío nunca bloquea la operación del turno.
export function enviarNotificacionTurno(db, datos) {
    const { idUsuario, idServicio, tipo, motivo, anterior, actual, monto, metodo, idServicioAnterior } = datos;

    db.query('select nombre, telefono from usuarios where id = ?', [idUsuario], (errUsr, usuarios) => {
        if (errUsr || !usuarios || usuarios.length === 0) {
            console.error('[notificaciones] No se pudo notificar: usuario', idUsuario, errUsr ? errUsr.message : 'no encontrado');
            return;
        }
        const usuario = usuarios[0];

        db.query('select tipo, precio from servicios where id = ?', [idServicio], (errServ, servicios) => {
            const servicio = (!errServ && servicios && servicios.length > 0) ? servicios[0] : null;
            const mensaje = armarMensaje(tipo, { usuario, servicio, motivo, anterior, actual, monto, metodo });
            const telefonoDestino = normalizarTelefono(usuario.telefono);
            const base = { idUsuario, tipo, motivo, telefonoDestino, mensaje, fechaEnvio: new Date() };

            // Aviso extra a peluqueros solo cuando el turno es/reserva para el mismo dia
            // (creación o modificacion). Se dispara una vez conocido el cliente y el servicio.
            if (tipo === 'modificacion' && idServicioAnterior) {
                db.query('select tipo, precio from servicios where id = ?', [idServicioAnterior], (errPrev, prevs) => {
                    const servicioAnterior = (!errPrev && prevs && prevs.length > 0) ? prevs[0] : null;
                    enviarNotificacionPeluqueros(db, { idUsuario, tipo, anterior, actual, servicio, servicioAnterior, nombreCliente: usuario.nombre });
                });
            } else {
                enviarNotificacionPeluqueros(db, { idUsuario, tipo, anterior, actual, servicio, servicioAnterior: null, nombreCliente: usuario.nombre });
            }

            if (process.env.NOTIFICACIONES_ACTIVO !== 'true') {
                console.log('[notificaciones] Aviso omitido (notificaciones desactivadas):\n' + mensaje);
                return registrar(db, { ...base, estado: 'omitida' });
            }

            if (!telefonoDestino) {
                console.log('[notificaciones] Aviso omitido (telefono invalido):\n' + mensaje);
                return registrar(db, { ...base, estado: 'omitida' });
            }

            // Lista blanca demo (WHATSAPP_WHITELIST): si está definida, solo se
            // envía a los números listados (separados por coma, normalizados).
            // Vacía o inexistente = sin restricción (comportamiento de producción).
            const listaBruta = process.env.WHATSAPP_WHITELIST;
            if (listaBruta && listaBruta.trim() && !listaBruta.split(',').map((tel) => normalizarTelefono(tel)).includes(telefonoDestino)) {
                console.log('[notificaciones] Aviso omitido (telefono fuera de la lista blanca):\n' + mensaje);
                return registrar(db, { ...base, estado: 'omitida' });
            }

            if (!gatewayConfigurado()) {
                console.log('[notificaciones] Aviso omitido (Green API sin configurar):\n' + mensaje);
                return registrar(db, { ...base, estado: 'omitida' });
            }

            return enviarWhatsapp(telefonoDestino, mensaje)
                .then((sid) => {
                    console.log(`[notificaciones] WhatsApp enviado a +${telefonoDestino} (sid: ${sid}):\n${mensaje}`);
                    registrar(db, { ...base, estado: 'enviada' });
                })
                .catch((err) => {
                    console.error('[notificaciones] Error enviando WhatsApp:', err.message);
                    registrar(db, { ...base, estado: 'error' });
                });
        });
    });
}
