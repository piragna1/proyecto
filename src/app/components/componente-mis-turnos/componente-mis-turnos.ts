import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { TurnoService } from '../../turno/services/turno-service';
import { Turno } from '../../turno/interface/turno.interface';
import { ToastService } from '../../shared/services/toast-service';
import { AuthService } from '../../auth/services/auth-service';
import { ConfirmarEliminacion } from '../../shared/components/confirmar-eliminacion/confirmar-eliminacion';

@Component({
  selector: 'app-componente-mis-turnos',
  imports: [RouterLink, ConfirmarEliminacion],
  templateUrl: './componente-mis-turnos.html',
  styleUrl: './componente-mis-turnos.css',
})
export class ComponenteMisTurnos implements OnInit {
  ts: TurnoService = inject(TurnoService);
  r: Router = inject(Router);
  route: ActivatedRoute = inject(ActivatedRoute);
  turnos = this.ts.getTurnosSignal();
  cargando = signal(true);
  private inicioCarga = Date.now();
  toastService: ToastService = inject(ToastService);
  as: AuthService = inject(AuthService);

  // Confirmación de cancelación
  itemACancelar = signal<Turno | null>(null);

  confirmarCancelacion(turno: Turno) {
    this.itemACancelar.set(turno);
  }

  cancelarCancelacion() {
    this.itemACancelar.set(null);
  }

  ejecutarCancelacion() {
    const item = this.itemACancelar();
    if (!item) return;
    this.cancelarTurno(item.id);
    this.itemACancelar.set(null);
  }

  get mensajeCancelacion(): string {
    const turno = this.itemACancelar();
    if (!turno) return '';
    const partes = turno.fechaHoraInicio.split(', ');
    if (partes.length === 2 && /^\d{1,2}:\d{2}/.test(partes[1])) {
      const horas = partes[1].split(':').slice(0, 2).join(':');
      return `Cancelar el turno de ${turno.servicio.tipo} del ${partes[0]} a las ${horas}? Si faltan 15 minutos o menos se debera abonar el 50% por Mercado Pago para confirmar la cancelacion.`;
    }
    return `Cancelar el turno de ${turno.servicio.tipo} (${turno.fechaHoraInicio})? Si faltan 15 minutos o menos se debera abonar el 50% por Mercado Pago para confirmar la cancelacion.`;
  }
  ngOnInit(): void {
    const estadoCancelacion = this.route.snapshot.queryParamMap.get('cancelacion');
    const estadoPago = this.route.snapshot.queryParamMap.get('resultado');
    if (estadoPago === 'success') {
      this.toastService.mostrarMensaje('Pago recibido. El turno se marcara como pagado en instantes.');
    } else if (estadoPago === 'pending') {
      this.toastService.mostrarMensaje('Pago pendiente. El turno se marcara como pagado cuando Mercado Pago lo apruebe.');
    } else if (estadoPago === 'failure') {
      this.toastService.mostrarMensaje('El pago no se completo. El turno sigue pendiente de pago.', true);
    } else if (estadoCancelacion === 'success') {
      this.toastService.mostrarMensaje('Pago recibido. Si el turno cumplia las condiciones, la cancelacion se confirmara en instantes.');
    } else if (estadoCancelacion === 'pending') {
      this.toastService.mostrarMensaje('Pago pendiente. La cancelacion se confirmara cuando Mercado Pago lo apruebe.');
    } else if (estadoCancelacion === 'failure') {
      this.toastService.mostrarMensaje('El pago no se completo. El turno sigue activo.', true);
    }
    if (estadoCancelacion || estadoPago) {
      this.r.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }

    this.ts.limpiarTurnosSignal();
    this.ts.getTurnos().subscribe({
      next: (turnos) => {
        const payload = this.as.obtenerPayload();
        const idUsuario = payload?.id;
        turnos.forEach((t: any) => {
          if (idUsuario && Number(t.id_usuario) !== Number(idUsuario)) return;
          const turno: Turno = {
            id: t.id,
            fechaHoraInicio: new Date(t.fecha_hora_inicio).toLocaleString('es'),
            fechaHoraInicioRaw: t.fecha_hora_inicio,
            servicio: { id: t.id_servicio, tipo: t.servicio_tipo ?? '', precio: t.servicio_precio } as any,
            usuario: { id: t.id_usuario, nombre: t.cliente_nombre ?? '', apellido: '', mail: '', contrasenia: '', rol: 'cliente', telefono: t.cliente_telefono ?? '' } as any,
            pagado: Number(t.pagado) === 1,
            monto: t.monto_pagado != null ? Number(t.monto_pagado) : undefined
          };
          this.ts.setTurnosSignal(turno);
        });
        this.ocultarLoader();
      },
      error: (e) => {
        console.log(e);
        this.ocultarLoader();
      }
    });
  };

  private ocultarLoader() {
    const transcurrido = Date.now() - this.inicioCarga;
    const restante = Math.max(0, 500 - transcurrido);
    setTimeout(() => this.cargando.set(false), restante);
  }

  esPasado(turno: Turno): boolean {
    if (!turno.fechaHoraInicioRaw) return false;
    return new Date(turno.fechaHoraInicioRaw).getTime() <= Date.now();
  }

  pagarTurno(turno: Turno) {
    if (!turno.id) return;
    this.ts.iniciarPagoTurno(turno.id).subscribe({
      next: (resp: any) => {
        if (resp?.initPoint) {
          window.location.href = resp.initPoint;
          return;
        }
        this.toastService.mostrarMensaje('No se pudo iniciar el pago.', true);
      },
      error: (err) => {
        console.log(err);
        const mensaje = err?.error?.mensaje || 'No se pudo iniciar el pago del turno.';
        this.toastService.mostrarMensaje(mensaje, true);
      }
    });
  }

  cancelarTurno(id: string | undefined) {
    if (!id) return;
    this.ts.solicitarCancelacion(id).subscribe({
      next: (resp: any) => {
        if (resp?.cancelado) {
          this.ts.removerTurno(id);
          this.toastService.mostrarMensaje('Turno cancelado correctamente.');
          return;
        }
        if (resp?.requierePago && resp?.initPoint) {
          const monto = resp?.monto != null ? ` (${resp.monto})` : '';
          const ir = window.confirm(`Faltan 15 minutos o menos para el turno. Para cancelarlo debes abonar una penalidad del 50%${monto} por Mercado Pago. ?Continuar al pago?`);
          if (ir) {
            window.location.href = resp.initPoint;
          }
          return;
        }
        this.toastService.mostrarMensaje('No se pudo procesar la cancelacion.', true);
      },
      error: (err) => {
        console.log(err);
        const mensaje = err?.error?.mensaje || 'No se pudo cancelar el turno.';
        this.toastService.mostrarMensaje(mensaje, true);
      }
    });
  };
}
