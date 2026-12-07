import { Router } from 'express';
import { obtenerPagos, registrarPago, webhookMercadoPago } from '../controllers/pagosController.js';
import { verificarToken } from '../middlewares/verificarToken.js';
import { verificarRol } from '../middlewares/verificarRol.js';

export default function (db) {
    const router = Router();

    router.post('/', verificarToken, verificarRol(['administrador', 'peluquero']), registrarPago(db));

    router.get('/', verificarToken, verificarRol(['administrador', 'peluquero']), obtenerPagos(db));

    // Webhook publico para notificaciones de Mercado Pago (sin JWT)
    router.post('/webhook/mercadopago', webhookMercadoPago(db));

    // Retorno publico desde Mercado Pago: redirige al frontend (evita back_urls localhost)
    router.get('/retorno-mp', (req, res) => {
        const frontend = (process.env.FRONTEND_URL || 'http://localhost:4200').replace(/\/$/, '');
        const valor = req.query.resultado || req.query.cancelacion || 'pending';
        const estado = ['success', 'failure', 'pending'].includes(String(valor)) ? String(valor) : 'pending';
        const key = req.query.resultado ? 'resultado' : 'cancelacion';
        return res.redirect(`${frontend}/mis-turnos?${key}=${encodeURIComponent(estado)}`);
    });

    return router;
}