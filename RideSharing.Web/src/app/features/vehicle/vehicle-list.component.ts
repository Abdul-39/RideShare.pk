import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-vehicle-list',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
<div class="page">
  <header class="head">
    <div>
      <div class="chips">
        <span class="chip">Fleet Management</span>
        <span class="chip gold">Commute vehicles</span>
      </div>
      <h1>My Vehicles</h1>
      <p class="sub">Register cars, bikes, or vans used on daily corridors.</p>
    </div>
    <a routerLink="/app/vehicles/add" class="btn-add">+ Add Vehicle</a>
  </header>

  @if (err()) { <p class="err">{{ err() }}</p> }
  @if (loading()) { <p class="muted">Loading…</p> }

  <div class="grid">
    @for (v of vehicles(); track v.id) {
      <article class="card">
        <div class="top">
          <span class="badge">{{ typeLabel(v) }}</span>
          @if (v.isActive !== false) { <span class="badge green">Active</span> }
        </div>
        <div class="ico">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2">
            <path d="M5 17h14"/><path d="M7 17l1.4-5.5a2 2 0 0 1 1.9-1.5h5.4a2 2 0 0 1 1.9 1.5L19 17"/>
            <circle cx="8.5" cy="17" r="1.4"/><circle cx="15.5" cy="17" r="1.4"/>
          </svg>
        </div>
        <h2>{{ v.make }} {{ v.model }}</h2>
        <p class="plate">{{ v.registrationNumber }}</p>
        <div class="meta">
          <span>{{ v.color || '—' }}</span>
          <span>·</span>
          <span>{{ v.seatingCapacity || '?' }} seats</span>
        </div>
        <div class="actions">
          <a class="btn-edit" [routerLink]="['/app/vehicles/edit', v.id]">Edit</a>
          <button type="button" class="btn-del" (click)="remove(v)">Delete</button>
        </div>
      </article>
    } @empty {
      @if (!loading()) {
        <div class="empty card">
          <h3>No vehicles</h3>
          <p class="muted">Add at least one vehicle before publishing driver routes.</p>
          <a routerLink="/app/vehicles/add" class="btn-add">Add vehicle</a>
        </div>
      }
    }
  </div>
</div>
  `,
  styles: [`
.page{max-width:1100px}
.head{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;margin-bottom:1.15rem;flex-wrap:wrap}
.chips{display:flex;gap:.4rem;flex-wrap:wrap;margin-bottom:.45rem}
.chip{font-size:.72rem;font-weight:800;padding:.25rem .7rem;border-radius:999px;background:rgba(18,183,106,.12);color:#0d9f6e}
.chip.gold{background:rgba(245,158,11,.14);color:#b45309}
h1{margin:0;font-size:1.5rem;font-weight:800;letter-spacing:-.02em}
.sub{margin:.3rem 0 0;color:#64748b;font-size:.9rem;max-width:28rem}
.btn-add{
  display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 1.25rem;
  border-radius:999px;background:linear-gradient(180deg,#34d399,#12b76a);color:#fff;
  font-weight:800;font-size:.9rem;text-decoration:none;flex-shrink:0;
  box-shadow:0 8px 20px rgba(18,183,106,.35);white-space:nowrap;
}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:1rem}
.card{
  background:rgba(255,255,255,.88);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);
  border:1px solid rgba(255,255,255,.95);border-radius:20px;padding:1.15rem 1.2rem;
  box-shadow:0 12px 36px rgba(15,23,42,.08);display:flex;flex-direction:column;
}
.top{display:flex;gap:.4rem;flex-wrap:wrap;margin-bottom:.65rem}
.badge{font-size:.68rem;font-weight:800;padding:.25rem .55rem;border-radius:999px;background:#f1f5f9;color:#475569}
.badge.green{background:rgba(18,183,106,.14);color:#0d9f6e}
.ico{
  width:44px;height:44px;border-radius:14px;display:grid;place-items:center;margin-bottom:.55rem;
  background:linear-gradient(145deg,#4ade80,#16a34a);
  box-shadow:0 6px 14px rgba(22,163,74,.35),inset 0 1px 0 rgba(255,255,255,.35);
}
h2{margin:0;font-size:1.15rem;font-weight:800}
.plate{margin:.25rem 0;font-weight:800;color:#12b76a;font-size:1rem;letter-spacing:.02em}
.meta{display:flex;gap:.35rem;color:#64748b;font-size:.88rem;margin-bottom:1rem}
.actions{display:flex;gap:.5rem;margin-top:auto}
.btn-edit,.btn-del{
  display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:0 1rem;
  border-radius:12px;font-weight:800;font-size:.82rem;cursor:pointer;text-decoration:none;border:none;line-height:1;
}
.btn-edit{background:rgba(18,183,106,.12);color:#0d9f6e}
.btn-del{background:rgba(225,29,72,.1);color:#e11d48}
.empty{text-align:center;padding:2.5rem 1rem;grid-column:1/-1}
.muted{color:#64748b}
.err{color:#be123c;background:#fff1f2;border:1px solid #fecdd3;border-radius:12px;padding:.6rem .85rem;margin-bottom:.85rem}
@media(max-width:640px){.btn-add{width:100%}.head{flex-direction:column}}
  `]
})
export class VehicleListComponent implements OnInit {
  private http = inject(HttpClient);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');
  vehicles = signal<any[]>([]);
  loading = signal(true);
  err = signal('');

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true);
    this.http.get<any>(`${this.api}/vehicles`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.vehicles.set(Array.isArray(d) ? d : d?.items ?? []);
        this.loading.set(false);
      },
      error: (e) => {
        this.err.set(e.error?.message || 'Could not load vehicles');
        this.loading.set(false);
      }
    });
  }

  typeLabel(v: any): string {
    return v.vehicleTypeName || v.vehicleType?.name || v.type || 'Vehicle';
  }

  remove(v: any): void {
    if (!confirm('Delete this vehicle?')) return;
    this.http.delete(`${this.api}/vehicles/${v.id}`).subscribe({
      next: () => this.load(),
      error: (e) => this.err.set(e.error?.message || 'Delete failed')
    });
  }
}
