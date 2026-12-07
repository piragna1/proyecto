import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, signal } from '@angular/core';
import { Turno } from '../interface/turno.interface';
import { Observable } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class TurnoService {
  url: string = 'http://localhost:3000/turnos';
  turnos = signal<Turno[]>([]);
  constructor(private http: HttpClient) { }
  getTurnosSignal() {
    return this.turnos;
  };
  setTurnosSignal(turno: Turno) {
    this.turnos.update((actuales) => {
      if (actuales.find((t) => t.id === turno.id)) return actuales;
      return [...actuales, turno];
    });
  };
  removerTurno(id: string | null) {
    this.turnos.update((actuales) => {
      return actuales.filter((t) => t.id !== id);
    });
  };
  limpiarTurnosSignal() {
    this.turnos.set([]);
  }
  postTurno(turno: Turno): Observable<Turno> {
    return this.http.post<Turno>(this.url, turno);
  };
  postTurnoMostrador(payload: {
    idServicio: string | undefined;
    fechaHoraInicio: string;
    nombre: string;
    telefono: string;
  }): Observable<unknown> {
    return this.http.post(this.url + '/mostrador', payload);
  };
  getTurnos(filtros?: string | { fecha?: string; desde?: string; hasta?: string; cliente?: string; telefono?: string; servicio?: string; horario?: string; estadoPago?: string }): Observable<any[]> {
    let params = new HttpParams();
    if (typeof filtros === 'string') {
      if (filtros) params = params.set('fecha', filtros);
    } else if (filtros) {
      Object.entries(filtros).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          params = params.set(key, value);
        }
      });
    }
    const hasParams = params.keys().length > 0;
    return this.http.get<any[]>(this.url, hasParams ? { params } : undefined);
  };
  getTurnoById(id: string | null): Observable<Turno> {
    return this.http.get<Turno>(this.url + '/' + id);
  };
  putTurno(t: Turno, id: string | null): Observable<Turno> {
    return this.http.put<Turno>(this.url + '/' + id, t);
  };
  deleteTurno(id: string | null): Observable<Turno> {
    return this.http.delete<Turno>(this.url + '/' + id);
  };
  solicitarCancelacion(id: string): Observable<any> {
    return this.http.post<any>(this.url + '/' + id + '/solicitar-cancelacion', {});
  };
  iniciarPagoTurno(id: string): Observable<any> {
    return this.http.post<any>(this.url + '/' + id + '/iniciar-pago', {});
  };
  notificarDeudaTurno(id: string): Observable<any> {
    return this.http.post<any>(this.url + '/' + id + '/notificar-deuda', {});
  };
};
