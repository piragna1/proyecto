import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { TurnoService } from '../../turno/services/turno-service';
import { Turno } from '../../turno/interface/turno.interface';
import { ServicioService } from '../../servicio/services/servicio-service';
import { UsuarioService } from '../../usuario/services/usuario-service';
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
  ss: ServicioService = inject(ServicioService);
  us: UsuarioService = inject(UsuarioService);
  r: Router = inject(Router);
  route: ActivatedRoute = inject(ActivatedRoute);
  turnos = this.ts.getTurnosSignal();
  cargando = signal(true);
  private inicioCarga = Date.now();
  toastService: ToastService = inject(ToastService);
  as:AuthService = inject(AuthService);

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
    this.ts.limpiarTurnosSignal();
    this.ts.getTurnos().subscribe({
      next: (turnos) => {
        console.log(turnos);
        turnos.forEach(t => {
          this.ss.getServicioById(t.id_servicio).subscribe({
            next: (servicio) => {
              console.log(servicio);
              this.us.getUsuarioById(t.id_usuario).subscribe({
                next: (usuario) => {
                  console.log(usuario);
                  const turno: Turno = {
                    id: t.id,
                    fechaHoraInicio: new Date(t.fecha_hora_inicio).toLocaleString('es'),
                    servicio: servicio,
                    usuario: usuario
                  };
                  console.log('turno recuperado:', turno)
                  //Corroborar que el id del usuario coincida con el del usuario logueado.
                  const payload = this.as.obtenerPayload();
                  const id = payload.id;
                  if (id !== usuario.id) return;
                  this.ts.setTurnosSignal(turno);
                }, error: (err) => {
                  console.log(err);
                }
              })
            },
            error: (err) => {
              console.log(err);
            }
          })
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
          const monto = resp?.monto != null ? ` ($${resp.monto})` : '';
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
