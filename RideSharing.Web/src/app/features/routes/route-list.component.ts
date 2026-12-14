import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

/** Polished glass My Routes list */
@Component({
  selector: 'app-route-list',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
<div class="page">
  <header class="head">
    <div class="head-text">
      <div class="chips">
        <span class="chip">Daily Repeat Routes</span>
        <span class="chip gold">Core Commuter Schedule</span>
      </div>
      <h1>My Routes</h1>
      <p class="sub">Automated schedule for university and office corridors in Pakistan.</p>
    </div>
    <a routerLink="/app/routes/add" class="btn-add">+ Publish Route</a>
  </header>

  @if (err()) { <p class="err">{{ err() }}</p> }
  @if (loading()) { <p class="muted">Loading routes…</p> }

  <div class="grid">
    @for (r of routes(); track r.id) {
      <article class="card">
        <div class="top">
          <span class="badge">{{ roleBadge(r) }}</span>
          <span class="id">{{ shortId(r.id) }}</span>
          <span class="tag">Corridor</span>
        </div>

        <div class="route-block">
          <div class="line">
            <span class="pin start"></span>
            <div>
              <small>From</small>
              <strong title="{{ r.sourceAddress }}">{{ shortAddr(r.sourceAddress, 'Source') }}</strong>
            </div>
          </div>
          <div class="line">
            <span class="pin end"></span>
            <div>
              <small>To</small>
              <strong title="{{ r.destinationAddress }}">{{ shortAddr(r.destinationAddress, 'Destination') }}</strong>
            </div>
          </div>
        </div>

        <p class="time">
          <span class="clock">🕒</span>
          {{ formatTime(r.preferredDepartureTime) }}
          · ±{{ r.maximumTimeToleranceMinutes ?? r.timeToleranceMinutes ?? 15 }} min
        </p>

        <div class="days">
          @for (day of week; track day.key) {
            <span class="day" [class.on]="isDayOn(r, day.key)">{{ day.label }}</span>
          }
        </div>

        <div class="actions">
          <a class="btn-edit" [routerLink]="['/app/routes/edit', r.id]">Edit</a>
          <button type="button" class="btn-del" (click)="remove(r)">Delete</button>
        </div>
      </article>
    } @empty {
      @if (!loading()) {
        <div class="empty card">
          <div class="eico">📍</div>
          <h3>No routes yet</h3>
          <p class="muted">Publish your home → campus / office corridor once — matching uses it daily.</p>
          <a routerLink="/app/routes/add" class="btn-add">+ Publish Route</a>
        </div>
      }
    }
  </div>
</div>
  `,
  styles: [`
.page{max-width:1100px}
.head{
  display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;
  margin-bottom:1.15rem;flex-wrap:wrap;
}
.chips{display:flex;flex-wrap:wrap;gap:.4rem;margin-bottom:.5rem}
.chip{
  display:inline-flex;align-items:center;min-height:28px;padding:0 .75rem;border-radius:999px;
  background:rgba(18,183,106,.12);color:#0d9f6e;font-size:.72rem;font-weight:800;
}
.chip.gold{background:rgba(245,158,11,.14);color:#b45309}
h1{margin:0;font-size:1.5rem;font-weight:800;letter-spacing:-.02em;color:#0f172a}
.sub{margin:.3rem 0 0;color:#64748b;font-size:.9rem;max-width:32rem;line-height:1.45}
.btn-add{
  display:inline-flex;align-items:center;justify-content:center;
  min-height:48px;padding:0 1.35rem;border-radius:999px;
  background:linear-gradient(180deg,#34d399,#12b76a);color:#fff;
  font-weight:800;font-size:.9rem;text-decoration:none;flex-shrink:0;
  box-shadow:0 8px 20px rgba(18,183,106,.35);
  white-space:nowrap;
}
.btn-add:active{transform:scale(.98)}

.grid{
  display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem;
}
@media(max-width:900px){.grid{grid-template-columns:1fr}}

.card{
  background:rgba(255,255,255,.88);
  backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);
  border:1px solid rgba(255,255,255,.95);
  border-radius:20px;padding:1.15rem 1.2rem;
  box-shadow:0 12px 36px rgba(15,23,42,.08);
  display:flex;flex-direction:column;min-height:0;
  transition:transform .15s ease,box-shadow .15s ease;
}
.card:hover{transform:translateY(-2px);box-shadow:0 16px 44px rgba(15,23,42,.11)}

.top{display:flex;align-items:center;gap:.45rem;margin-bottom:.85rem;flex-wrap:wrap}
.badge{
  font-size:.68rem;font-weight:800;padding:.28rem .6rem;border-radius:999px;
  background:rgba(18,183,106,.12);color:#0d9f6e;text-transform:capitalize;
}
.id{font-size:.72rem;color:#94a3b8;font-weight:600;font-family:ui-monospace,monospace}
.tag{margin-left:auto;font-size:.78rem;font-weight:800;color:#12b76a}

.route-block{display:flex;flex-direction:column;gap:.65rem;margin-bottom:.75rem}
.line{display:flex;gap:.65rem;align-items:flex-start}
.pin{
  width:12px;height:12px;border-radius:50%;margin-top:.35rem;flex-shrink:0;
}
.pin.start{background:#12b76a;box-shadow:0 0 0 4px rgba(18,183,106,.18)}
.pin.end{background:#f04438;box-shadow:0 0 0 4px rgba(240,68,56,.15)}
.line small{display:block;font-size:.68rem;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.04em}
.line strong{
  display:block;font-size:.92rem;font-weight:700;color:#0f172a;line-height:1.35;
  /* clamp long OSM addresses */
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
}

.time{
  display:flex;align-items:center;gap:.35rem;margin:0 0 .75rem;
  font-size:.85rem;color:#64748b;font-weight:600;
}
.clock{font-size:.9rem}

.days{display:flex;flex-wrap:wrap;gap:.35rem;margin-bottom:1rem}
.day{
  width:32px;height:32px;border-radius:10px;display:grid;place-items:center;
  font-size:.72rem;font-weight:800;color:#94a3b8;
  background:rgba(241,245,249,.9);border:1px solid rgba(15,23,42,.04);
}
.day.on{
  color:#fff;
  background:linear-gradient(145deg,#34d399,#12b76a);
  box-shadow:0 4px 10px rgba(18,183,106,.3);
  border-color:transparent;
}

.actions{display:flex;gap:.5rem;margin-top:auto;padding-top:.25rem}
.btn-edit,.btn-del{
  display:inline-flex;align-items:center;justify-content:center;
  min-height:40px;padding:0 1rem;border-radius:12px;
  font-weight:800;font-size:.82rem;cursor:pointer;text-decoration:none;
  border:none;line-height:1;
}
.btn-edit{
  background:rgba(18,183,106,.12);color:#0d9f6e;
}
.btn-edit:hover{background:rgba(18,183,106,.2)}
.btn-del{
  background:rgba(225,29,72,.1);color:#e11d48;
}
.btn-del:hover{background:rgba(225,29,72,.18)}

.empty{text-align:center;padding:2.5rem 1.25rem;grid-column:1/-1}
.eico{font-size:2rem;margin-bottom:.4rem}
.empty h3{margin:.2rem 0;font-size:1.1rem}
.empty p{margin:0 0 1rem}
.muted{color:#64748b}
.err{
  color:#be123c;background:rgba(255,241,242,.95);border:1px solid #fecdd3;
  border-radius:12px;padding:.6rem .85rem;font-size:.88rem;margin-bottom:.85rem;
}
@media(max-width:640px){
  .btn-add{width:100%}
  .head{flex-direction:column}
}
  `]
})
export class RouteListComponent implements OnInit {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  routes = signal<any[]>([]);
  loading = signal(true);
  err = signal('');

  week = [
    { key: 'monday', label: 'M' },
    { key: 'tuesday', label: 'T' },
    { key: 'wednesday', label: 'W' },
    { key: 'thursday', label: 'T' },
    { key: 'friday', label: 'F' },
    { key: 'saturday', label: 'S' },
    { key: 'sunday', label: 'S' }
  ];

  ngOnInit(): void {
    // Always reload when landing on list (after create/update)
    this.route.queryParamMap.subscribe(() => this.load());
  }

  load(): void {
    this.loading.set(true);
    this.http.get<any>(`${this.api}/routes/my`).subscribe({
      next: (r) => {
        const data = r?.data ?? r;
        this.routes.set(Array.isArray(data) ? data : data?.items ?? []);
        this.loading.set(false);
      },
      error: (e) => {
        this.err.set(e.error?.message || 'Could not load routes');
        this.loading.set(false);
      }
    });
  }

  isDayOn(r: any, key: string): boolean {
    const sched = r.schedules || r.rideSchedules || r.days || [];
    if (Array.isArray(sched) && sched.length && typeof sched[0] === 'object') {
      return sched.some((s: any) =>
        s[key] === true || s.dayOfWeek === key ||
        String(s.day || s.dayName || '').toLowerCase() === key
      );
    }
    if (r[key] === true) return true;
    if (!sched.length && !r.monday && ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].includes(key)) {
      return true;
    }
    return !!r[key];
  }

  roleBadge(r: any): string {
    return r.roleLabel || r.routeType || 'Route';
  }

  shortId(id: string): string {
    if (!id) return '—';
    return id.length > 8 ? id.slice(0, 8) : id;
  }

  /** Truncate long geocoded addresses for card UI */
  shortAddr(addr?: string, fallback = '—'): string {
    if (!addr) return fallback;
    const a = addr.trim();
    if (a.length <= 90) return a;
    return a.slice(0, 87) + '…';
  }

  formatTime(t?: string): string {
    if (!t) return '—';
    if (/^\d{2}:\d{2}/.test(t)) return t.slice(0, 5);
    return t;
  }

  remove(r: any): void {
    if (!confirm('Delete this route?')) return;
    this.http.delete(`${this.api}/routes/${r.id}`).subscribe({
      next: () => this.load(),
      error: (e) => this.err.set(e.error?.message || 'Delete failed')
    });
  }
}
