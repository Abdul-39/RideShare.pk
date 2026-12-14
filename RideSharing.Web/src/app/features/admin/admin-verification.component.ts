import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-admin-verification',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<div class="page">
  <header class="head">
    <div>
      <h1>Verification Review</h1>
      <p class="sub">Approve or reject driver / user verification requests.</p>
    </div>
    <div class="filters">
      <button type="button" class="f" [class.on]="status==='Pending'" (click)="setStatus('Pending')">Pending</button>
      <button type="button" class="f" [class.on]="status==='Approved'" (click)="setStatus('Approved')">Approved</button>
      <button type="button" class="f" [class.on]="status==='Rejected'" (click)="setStatus('Rejected')">Rejected</button>
      <button type="button" class="f" [class.on]="status===''" (click)="setStatus('')">All</button>
    </div>
  </header>

  @if (err()) { <p class="err">{{ err() }}</p> }
  @if (busy()) { <p class="muted">Loading…</p> }

  <div class="list">
    @for (r of items(); track r.id) {
      <article class="card">
        <div class="top">
          <span class="badge" [attr.data-s]="(r.status || '').toLowerCase()">{{ r.status || 'Pending' }}</span>
          <span class="id">{{ short(r.id) }}</span>
        </div>
        <h3>{{ r.userName || r.email || r.user?.email || 'User' }}</h3>
        <p class="meta">CNIC ···{{ r.cnicLast4 || '—' }} · ID {{ r.studentOrEmployeeId || '—' }}</p>
        <p class="muted">{{ r.createdAt | date:'medium' }}</p>
        <div class="actions">
          <button type="button" class="btn ok" (click)="decide(r, true)" [disabled]="acting()">Approve</button>
          <button type="button" class="btn no" (click)="decide(r, false)" [disabled]="acting()">Reject</button>
        </div>
      </article>
    } @empty {
      @if (!busy()) {
        <div class="empty card"><p>No requests in this filter.</p></div>
      }
    }
  </div>
</div>
  `,
  styles: [`
.page{max-width:800px}
.head{margin-bottom:1rem}
h1{margin:0;font-size:1.5rem;font-weight:800}
.sub{margin:.3rem 0 .75rem;color:#64748b}
.filters{display:flex;flex-wrap:wrap;gap:.4rem}
.f{
  min-height:36px;padding:0 .9rem;border-radius:999px;border:1px solid rgba(15,23,42,.08);
  background:rgba(255,255,255,.7);font-weight:700;font-size:.8rem;color:#64748b;cursor:pointer;
}
.f.on{background:rgba(18,183,106,.14);color:#0d9f6e;border-color:rgba(18,183,106,.3)}
.list{display:flex;flex-direction:column;gap:.75rem}
.card{
  background:rgba(255,255,255,.88);backdrop-filter:blur(16px);
  border:1px solid rgba(255,255,255,.95);border-radius:18px;padding:1.1rem 1.15rem;
  box-shadow:0 12px 36px rgba(15,23,42,.08);
}
.top{display:flex;gap:.5rem;align-items:center;margin-bottom:.5rem}
.badge{font-size:.68rem;font-weight:800;padding:.25rem .6rem;border-radius:999px;background:#f1f5f9;color:#475569}
.badge[data-s*="pending"]{background:#fef3c7;color:#b45309}
.badge[data-s*="approv"]{background:rgba(18,183,106,.14);color:#0d9f6e}
.badge[data-s*="reject"]{background:#fff1f2;color:#e11d48}
.id{font-size:.72rem;color:#94a3b8;font-family:ui-monospace,monospace}
h3{margin:0;font-size:1.05rem;font-weight:800}
.meta{margin:.25rem 0;font-size:.88rem;color:#334155}
.actions{display:flex;gap:.5rem;margin-top:.85rem;flex-wrap:wrap}
.btn{
  min-height:42px;padding:0 1.1rem;border-radius:999px;border:none;font-weight:800;cursor:pointer;font-size:.85rem;
}
.btn.ok{background:linear-gradient(180deg,#34d399,#12b76a);color:#fff;box-shadow:0 6px 16px rgba(18,183,106,.3)}
.btn.no{background:rgba(225,29,72,.1);color:#e11d48}
.empty{text-align:center;padding:2rem;color:#64748b}
.muted{color:#64748b}.err{color:#be123c;background:#fff1f2;border-radius:12px;padding:.6rem .85rem}
@media(max-width:560px){.btn{flex:1}}
  `]
})
export class AdminVerificationComponent implements OnInit {
  private http = inject(HttpClient);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');
  items = signal<any[]>([]);
  status = 'Pending';
  busy = signal(false);
  acting = signal(false);
  err = signal('');

  ngOnInit(): void { this.load(); }

  setStatus(s: string): void {
    this.status = s;
    this.load();
  }

  short(id: string): string {
    return id ? String(id).slice(0, 8) : '—';
  }

  load(): void {
    this.busy.set(true); this.err.set('');
    const q = this.status ? `?status=${encodeURIComponent(this.status)}` : '';
    this.http.get<any>(`${this.api}/verification/admin/requests${q}`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.items.set(Array.isArray(d) ? d : d?.items ?? d?.requests ?? []);
        this.busy.set(false);
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || 'Failed to load requests');
      }
    });
  }

  decide(r: any, approve: boolean): void {
    this.acting.set(true);
    const path = approve ? 'approve' : 'reject';
    this.http.post(`${this.api}/verification/admin/requests/${r.id}/${path}`, {}).subscribe({
      next: () => { this.acting.set(false); this.load(); },
      error: () => {
        this.http.put(`${this.api}/verification/admin/requests/${r.id}`, {
          status: approve ? 'Approved' : 'Rejected'
        }).subscribe({
          next: () => { this.acting.set(false); this.load(); },
          error: (e) => {
            this.acting.set(false);
            this.err.set(e.error?.message || 'Action failed');
          }
        });
      }
    });
  }
}
