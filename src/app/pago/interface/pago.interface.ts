export interface Pago {
  id?: string;
  id_turno?: string | null;
  id_usuario?: string | null;
  monto: number;
  metodo: 'efectivo' | 'transferencia' | 'debito' | 'credito' | 'mercadopago';
  fecha_pago?: string;
  nombre_cliente?: string;
  telefono_cliente?: string;
  servicio_tipo?: string;
  horario_turno?: string;
}

export interface PagosResponse {
  pagos: Pago[];
  total: number;
}

export interface PagosFiltros {
  fecha?: string;
  desde?: string;
  hasta?: string;
  cliente?: string;
  telefono?: string;
  servicio?: string;
  horario?: string;
  metodo?: string;
  montoMin?: string;
  montoMax?: string;
}