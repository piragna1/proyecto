import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from "@angular/router";
import { FormsModule } from '@angular/forms';
import { TurnoService } from '../../turno/services/turno-service';
import { ServicioService } from '../../servicio/services/servicio-service';
import { UsuarioService } from '../../usuario/services/usuario-service';
import { Turno } from '../../turno/interface/turno.interface';
import { PagoService } from '../../pago/services/pago-service';
import { ToastService } from '../../shared/services/toast-service';
import { mensajeDeError } from '../../shared/utils/errorMessages';

@Component({
  selector: 'app-componente-turnos-peluquero',
  imports: [RouterLink, FormsModule],
  templateUrl: './componente-turnos-peluquero.html',
  styleUrl: './componente-turnos-peluquero.css',
})
export class ComponenteTurnosPeluquero implements OnInit {
  ts: TurnoService = inject(TurnoService);
  ss: ServicioService = inject(ServicioService);
  us: UsuarioService = inject(UsuarioService);
  ps: PagoService = inject(PagoService);
  toast: ToastService = inject(ToastService);
  turnos = this.ts.getTurnosSignal();
  cobrarTurno: Turno | null = null;
  cerrandoCobro = false;
  metodo: string = 'efectivo';
  monto: number | null = null;

  cliente = signal('');
  telefono = signal('');
  servicio = signal('');
  estadoPago = signal('');
  desde = signal('');
  hasta = signal('');
  mostrarDesde = signal(false);
  mostrarHasta = signal(false);
  diasSemana = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
  mesDesde = signal(this.inicioMes(new Date()));
  mesHasta = signal(this.inicioMes(new Date()));
  nombreMesDesde = computed(() => this.nombreMesDe(this.mesDesde()));
  nombreMesHasta = computed(() => this.nombreMesDe(this.mesHasta()));
  diasMesDesde = computed(() => this.construirCeldas(this.mesDesde().getFullYear(), this.mesDesde().getMonth(), this.desde()));
  diasMesHasta = computed(() => this.construirCeldas(this.mesHasta().getFullYear(), this.mesHasta().getMonth(), this.hasta()));
  private filtroTimer: any;

  orden = signal<'cliente' | 'telefono' | 'servicio' | 'horario' | 'pago'>('horario');
  direccion = signal<'asc' | 'desc'>('asc');
  turnosOrdenados = computed(() => {
    const dir = this.direccion() === 'asc' ? 1 : -1;
    return this.turnos()
      .slice()
      .sort((a, b) => {
        let r = 0;
        switch (this.orden()) {
          case 'cliente':
            r = (a.usuario?.nombre ?? '').localeCompare(b.usuario?.nombre ?? '', 'es');
            break;
          case 'telefono':
            r = (a.usuario?.telefono ?? '').localeCompare(b.usuario?.telefono ?? '');
            break;
          case 'servicio':
            r = a.servicio.tipo.localeCompare(b.servicio.tipo, 'es');
            break;
          case 'pago':
            r = Number(a.pagado ?? false) - Number(b.pagado ?? false);
            break;
          default:
            r = (a.fechaHoraInicioRaw ?? a.fechaHoraInicio).localeCompare(b.fechaHoraInicioRaw ?? b.fechaHoraInicio);
        }
        return r * dir;
      });
  });

  ngOnInit(): void {
    this.cargarTurnos();
  }

  accionOrdenar(campo: 'cliente' | 'telefono' | 'servicio' | 'horario' | 'pago') {
    if (this.orden() === campo) {
      this.direccion.set(this.direccion() === 'asc' ? 'desc' : 'asc');
    } else {
      this.orden.set(campo);
      this.direccion.set('asc');
    }
  }

  cargarTurnos() {
    const filtros: any = {
      desde: this.desde() || undefined,
      hasta: this.hasta() || undefined,
      cliente: this.cliente() || undefined,
      telefono: this.telefono() || undefined,
      servicio: this.servicio() || undefined,
      estadoPago: this.estadoPago() || undefined,
    };
    this.ts.getTurnos(filtros).subscribe({
      next: (t: any[]) => {
        this.ts.limpiarTurnosSignal();
        t.forEach(element => {
          const turno: Turno = {
            id: element.id,
            usuario: { id: element.id_usuario, nombre: element.cliente_nombre, apellido: '', mail: '', contrasenia: '', rol: 'cliente', telefono: element.cliente_telefono } as any,
            fechaHoraInicio: new Date(element.fecha_hora_inicio).toLocaleString('es'),
            fechaHoraInicioRaw: element.fecha_hora_inicio,
            servicio: { id: element.id_servicio, tipo: element.servicio_tipo, precio: element.servicio_precio } as any,
            pagado: Number(element.pagado) === 1,
            monto: element.monto_pagado != null ? Number(element.monto_pagado) : undefined,
            estado: element.estado || 'activo',
            motivoCancelacion: element.motivo_cancelacion || null,
            turnosReservados: Number(element.turnos_reservados ?? 0),
            turnosPagados: Number(element.turnos_pagados ?? 0)
          };
          this.ts.setTurnosSignal(turno);
        });
      },
      error: (err) => {
        console.log(err);
      }
    });
  }

  onFiltroChange() {
    clearTimeout(this.filtroTimer);
    this.filtroTimer = setTimeout(() => this.cargarTurnos(), 400);
  }

  verTodos() {
    this.cliente.set('');
    this.telefono.set('');
    this.servicio.set('');
    this.estadoPago.set('');
    this.desde.set('');
    this.hasta.set('');
    this.mostrarDesde.set(false);
    this.mostrarHasta.set(false);
    this.cargarTurnos();
  }

  inicioMes(fecha: Date): Date { return new Date(fecha.getFullYear(), fecha.getMonth(), 1); }

  construirCeldas(anio: number, mes: number, seleccionada: string) {
    const offset = (new Date(anio, mes, 1).getDay() + 6) % 7;
    const ultimoDia = new Date(anio, mes + 1, 0).getDate();
    const hoyStr = this.aYYYYMMDD(new Date());
    const celdas: { num: number | null; fecha: string; esHoy: boolean }[] = [];
    for (let i = 0; i < offset; i++) celdas.push({ num: null, fecha: '', esHoy: false });
    for (let d = 1; d <= ultimoDia; d++) {
      const fechaStr = this.aYYYYMMDD(new Date(anio, mes, d));
      celdas.push({ num: d, fecha: fechaStr, esHoy: fechaStr === hoyStr, seleccionado: fechaStr === seleccionada } as any);
    }
    while (celdas.length < 42) celdas.push({ num: null, fecha: '', esHoy: false });
    return celdas;
  }

  nombreMesDe(fecha: Date): string {
    const n = fecha.toLocaleString('es', { month: 'long' });
    return n.charAt(0).toUpperCase() + n.slice(1) + ' ' + fecha.getFullYear();
  }

  aYYYYMMDD(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  toggleCalendario(cual: 'desde' | 'hasta') {
    if (cual === 'desde') {
      const abrir = !this.mostrarDesde();
      this.mostrarHasta.set(false);
      this.mostrarDesde.set(abrir);
      if (abrir) this.mesDesde.set(this.inicioMes(this.desde() ? new Date(this.desde() + 'T12:00:00') : new Date()));
    } else {
      const abrir = !this.mostrarHasta();
      this.mostrarDesde.set(false);
      this.mostrarHasta.set(abrir);
      if (abrir) this.mesHasta.set(this.inicioMes(this.hasta() ? new Date(this.hasta() + 'T12:00:00') : new Date()));
    }
  }

  cambiarMes(cual: 'desde' | 'hasta', delta: number) {
    const objetivo = cual === 'desde' ? this.mesDesde : this.mesHasta;
    const actual = objetivo();
    objetivo.set(new Date(actual.getFullYear(), actual.getMonth() + delta, 1));
  }

  seleccionarFechaRango(cual: 'desde' | 'hasta', fechaStr: string) {
    if (cual === 'desde') {
      this.desde.set(fechaStr);
      this.mostrarDesde.set(false);
      if (this.hasta() && this.hasta() < fechaStr) this.hasta.set(fechaStr);
    } else {
      this.hasta.set(fechaStr);
      this.mostrarHasta.set(false);
      if (this.desde() && this.desde() > fechaStr) this.desde.set(fechaStr);
    }
    this.cargarTurnos();
  }

  formatearFecha(fechaStr: string): string {
    if (!fechaStr) return '';
    const [y, m, d] = fechaStr.split('-');
    return `${d}/${m}/${y}`;
  }

  abrirCobro(turno: Turno) {
    this.cobrarTurno = turno;
    this.metodo = 'efectivo';
    this.monto = turno.servicio.precio;
  };

  cerrarCobro() {
    if (!this.cobrarTurno || this.cerrandoCobro) return;
    this.cerrandoCobro = true;
    setTimeout(() => {
      this.cobrarTurno = null;
      this.cerrandoCobro = false;
    }, 200);
  };

  confirmarCobro() {
    if (!this.cobrarTurno || !this.cobrarTurno.id || this.monto === null || this.monto <= 0) {
      this.toast.mostrarMensaje('El monto debe ser mayor a cero', true);
      return;
    }
    const idTurno = this.cobrarTurno.id;
    this.ps.postPago({ idTurno, metodo: this.metodo, monto: this.monto }).subscribe({
      next: (p) => {
        console.log('pago registrado:', p);
        this.marcarPagado(idTurno);
        this.cerrarCobro();
        this.toast.mostrarMensaje('Pago registrado');
      },
      error: (err) => {
        console.log(err);
        this.toast.mostrarMensaje(mensajeDeError(err, 'No se pudo registrar el pago'), true);
      }
    });
  };

  marcarPagado(id: string) {
    this.turnos.update(actuales =>
      actuales.map(t => t.id === id ? { ...t, pagado: true } : t)
    );
  };

  notificandoId = signal<string | null>(null);
  infoCliente = signal<{ nombre: string; reservados: number; pagados: number } | null>(null);

  esPasado(fechaHoraInicioRaw: string | undefined): boolean {
    if (!fechaHoraInicioRaw) return false;
    return new Date(fechaHoraInicioRaw) <= new Date();
  }

  notificarDeuda(turno: Turno) {
    if (!turno.id || this.notificandoId()) return;
    this.notificandoId.set(turno.id);
    this.ts.notificarDeudaTurno(turno.id).subscribe({
      next: () => {
        this.notificandoId.set(null);
        this.toast.mostrarMensaje('Aviso de deuda enviado');
      },
      error: (err) => {
        this.notificandoId.set(null);
        this.toast.mostrarMensaje(mensajeDeError(err, 'No se pudo enviar el aviso de deuda'), true);
      }
    });
  }

  abrirInfoCliente(turno: Turno) {
    this.infoCliente.set({
      nombre: turno.usuario?.nombre || 'Cliente',
      reservados: turno.turnosReservados ?? 0,
      pagados: turno.turnosPagados ?? 0
    });
  }

  cerrarInfoCliente() {
    this.infoCliente.set(null);
  }
}
