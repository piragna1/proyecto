const MP_API = 'https://api.mercadopago.com';

function getToken() {
  const token = process.env.MP_ACCESS_TOKEN;
  if (!token) throw new Error('MP_ACCESS_TOKEN no configurado');
  return token;
}

export function mercadoPagoConfigurado() {
  return Boolean(process.env.MP_ACCESS_TOKEN && process.env.MP_ACCESS_TOKEN.trim());
}

export async function crearPreferenciaCancelacion({ turnoId, usuarioId, monto, descripcion, externalReference }) {
  const token = getToken();
  const frontend = (process.env.FRONTEND_URL || 'http://localhost:4200').replace(/\/$/, '');
  const backendPublic = (process.env.BACKEND_PUBLIC_URL || '').replace(/\/$/, '');
  if (!backendPublic) throw new Error('BACKEND_PUBLIC_URL no configurado (requerido para webhook de Mercado Pago)');

  const body = {
    items: [
      {
        id: String(turnoId),
        title: descripcion || 'Penalidad por cancelacion tardia de turno',
        quantity: 1,
        currency_id: 'ARS',
        unit_price: Number(monto)
      }
    ],
    external_reference: externalReference,
    metadata: {
      turno_id: Number(turnoId),
      usuario_id: Number(usuarioId),
      tipo: 'cancelacion_tardia'
    },
    back_urls: {
      success: `${backendPublic}/pagos/retorno-mp?cancelacion=success`,
      failure: `${backendPublic}/pagos/retorno-mp?cancelacion=failure`,
      pending: `${backendPublic}/pagos/retorno-mp?cancelacion=pending`
    },
    auto_return: 'approved',
    notification_url: `${backendPublic}/pagos/webhook/mercadopago`,
    binary_mode: true,
    statement_descriptor: 'TURNERA CANCELACION'
  };

  const res = await fetch(`${MP_API}/checkout/preferences`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.message || data?.error || `Error Mercado Pago (${res.status})`;
    throw new Error(msg);
  }
  return { id: data.id, initPoint: data.init_point, sandboxInitPoint: data.sandbox_init_point };
}

export async function crearPreferenciaPagoTurno({ turnoId, usuarioId, monto, descripcion, externalReference }) {
  const token = getToken();
  const frontend = (process.env.FRONTEND_URL || 'http://localhost:4200').replace(/\/$/, '');
  const backendPublic = (process.env.BACKEND_PUBLIC_URL || '').replace(/\/$/, '');
  if (!backendPublic) throw new Error('BACKEND_PUBLIC_URL no configurado (requerido para webhook de Mercado Pago)');

  const body = {
    items: [
      {
        id: String(turnoId),
        title: descripcion || 'Pago de turno',
        quantity: 1,
        currency_id: 'ARS',
        unit_price: Number(monto)
      }
    ],
    external_reference: externalReference,
    metadata: {
      turno_id: Number(turnoId),
      usuario_id: Number(usuarioId),
      tipo: 'pago_turno'
    },
    back_urls: {
      success: `${backendPublic}/pagos/retorno-mp?resultado=success`,
      failure: `${backendPublic}/pagos/retorno-mp?resultado=failure`,
      pending: `${backendPublic}/pagos/retorno-mp?resultado=pending`
    },
    auto_return: 'approved',
    notification_url: `${backendPublic}/pagos/webhook/mercadopago`,
    binary_mode: true,
    statement_descriptor: 'TURNERA PAGO TURNO'
  };

  const res = await fetch(`${MP_API}/checkout/preferences`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.message || data?.error || `Error Mercado Pago (${res.status})`;
    throw new Error(msg);
  }
  return { id: data.id, initPoint: data.init_point, sandboxInitPoint: data.sandbox_init_point };
}

export async function obtenerPagoMercadoPago(paymentId) {
  const token = getToken();
  const res = await fetch(`${MP_API}/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.message || data?.error || `Error consultando pago MP (${res.status})`;
    throw new Error(msg);
  }
  return data;
}
