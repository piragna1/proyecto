import { Router } from 'express';
import { actualizarTurno, eliminarTurno, iniciarPagoTurno, insertarTurno, insertarTurnoMostrador, notificarDeudaTurno, obtenerTurnoPorId, obtenerTurnos, solicitarCancelacionTurno } from '../controllers/turnosController.js';
import { verificarToken } from '../middlewares/verificarToken.js';
import { verificarRol } from '../middlewares/verificarRol.js';

export default function (db) {
    const router = Router();

    router.get("/", verificarToken, obtenerTurnos(db));

    router.get("/:id", verificarToken, obtenerTurnoPorId(db));

    router.post('/mostrador', verificarToken, verificarRol(['administrador', 'peluquero']), insertarTurnoMostrador(db));

    router.post('/', verificarToken, insertarTurno(db));

    router.post('/:id/solicitar-cancelacion', verificarToken, solicitarCancelacionTurno(db));
    router.post('/:id/notificar-deuda', verificarToken, verificarRol(['administrador', 'peluquero']), notificarDeudaTurno(db));
    router.post('/:id/iniciar-pago', verificarToken, iniciarPagoTurno(db));

    router.delete('/:id', verificarToken, eliminarTurno(db));

    router.put('/:id', verificarToken, actualizarTurno(db));

    return router;
}

