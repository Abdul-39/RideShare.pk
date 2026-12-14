import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="rs-page">
      <header class="head">
        <div>
          <div class="chips"><span class="chip">My Profile</span></div>
          <h1>Account settings</h1>
          <p class="sub">Name, phone, gender and institution preferences.</p>
        </div>
        @if (isDriver()) {
          <a routerLink="/app/driver-profile" class="btn ghost">Driver profile</a>
        } @else {
          <a routerLink="/app/dashboard" class="btn ghost">Dashboard</a>
        }
      </header>
      <section class="card">
        @if (err()) { <p class="err">{{ err() }}</p> }
        @if (msg()) { <p class="ok">{{ msg() }}</p> }
        <div class="row2">
          <label class="lbl">First name<input class="inp" [(ngModel)]="firstName" name="fn" /></label>
          <label class="lbl">Last name<input class="inp" [(ngModel)]="lastName" name="ln" /></label>
        </div>
        <label class="lbl">Email<input class="inp" [ngModel]="email" name="em" disabled /></label>
        <label class="lbl">Phone<input class="inp" [(ngModel)]="phone" name="ph" /></label>
        <label class="lbl">Gender
          <select class="inp" [(ngModel)]="gender" name="g">
            <option value="">—</option><option value="Male">Male</option><option value="Female">Female</option><option value="1">Male (1)</option><option value="2">Female (2)</option>
          </select>
        </label>
        <button type="button" class="btn primary" (click)="save()" [disabled]="busy()">Save profile</button>
      </section>
    </div>
  `,
  styles: [`
    .head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 1rem; margin-bottom: 1rem; }
    .chip { font-size: 0.72rem; font-weight: 800; padding: 0.25rem 0.65rem; border-radius: 999px; background: #e8f8f1; color: #0b7f58; }
    h1 { margin: 0.35rem 0 0; font-size: 1.4rem; font-weight: 800; }
    .sub { margin: 0.3rem 0 0; color: #64748b; font-size: 0.9rem; }
    .card { background: #fff; border: 1px solid #b7ebc9; border-radius: 16px; padding: 1.2rem; box-shadow: 0 6px 18px rgba(15,23,42,0.04); max-width: 560px; }
    .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0.65rem; }
    @media (max-width: 560px) { .row2 { grid-template-columns: 1fr; } }
    .lbl { display: block; font-size: 0.78rem; font-weight: 700; color: #64748b; margin-bottom: 0.65rem; }
    .inp { display: block; width: 100%; margin-top: 0.3rem; min-height: 44px; padding: 0.5rem 0.75rem; border-radius: 12px; border: 1px solid #e2e8f0; }
    .btn { display: inline-flex; align-items: center; min-height: 44px; padding: 0.5rem 1.1rem; border-radius: 999px; font-weight: 800; border: none; cursor: pointer; text-decoration: none; }
    .btn.primary { background: #0d9f6e; color: #fff; margin-top: 0.35rem; }
    .btn.ghost { background: #fff; border: 1px solid #e2e8f0; color: #0f172a; }
    .err { color: #e11d48; } .ok { color: #0d9f6e; }
  

/* === Phase 6 glass === */

/* Phase 6 glass */
.rs-page,.page,.wrap{max-width:960px}
h1,h2{font-weight:800;letter-spacing:-.02em}
.sub,.muted{color:#64748b}
.glass,.card,.panel,.block,.box,.stat,.tile-card{
  background:rgba(255,255,255,.82)!important;
  backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);
  border:1px solid rgba(255,255,255,.9)!important;
  border-radius:18px!important;
  box-shadow:0 12px 36px rgba(15,23,42,.08)!important;
}
.btn,.button,button.primary,.btn-primary{
  min-height:46px;border-radius:999px!important;font-weight:800!important;border:none;
}
.btn.primary,.btn-primary,button.primary{
  background:linear-gradient(180deg,#34d399,#12b76a)!important;color:#fff!important;
  box-shadow:0 8px 18px rgba(18,183,106,.35)!important;
}
.btn.danger,.btn-danger,button.danger{
  background:linear-gradient(180deg,#fb7185,#e11d48)!important;color:#fff!important;
}
.btn.ghost,.btn-ghost{
  background:rgba(255,255,255,.85)!important;border:1px solid rgba(15,23,42,.08)!important;color:#0f172a!important;
}
.inp,input,select,textarea{
  min-height:46px;border-radius:14px!important;
  border:1px solid rgba(15,23,42,.08)!important;
  background:rgba(255,255,255,.95)!important;
}
.inp:focus,input:focus,select:focus,textarea:focus{
  border-color:rgba(18,183,106,.5)!important;
  box-shadow:0 0 0 3px rgba(18,183,106,.12)!important;outline:none;
}
.chip,.badge,.status{
  border-radius:999px;font-weight:800;font-size:.72rem;
}
.err{color:#be123c}
.ok{color:#047857}
.av,.avatar{
  background:linear-gradient(145deg,#4ade80,#16a34a)!important;
  box-shadow:0 6px 14px rgba(22,163,74,.3)!important;
}
`]
})
export class ProfileComponent implements OnInit {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');
  isDriver(): boolean {
    const a: any = this.auth;
    const roles: string[] = a.roles?.() ?? a.currentUser?.()?.roles ?? [];
    return roles.includes('Driver') || roles.includes('Admin');
  }
  firstName = ''; lastName = ''; email = ''; phone = ''; gender = '';
  busy = signal(false); err = signal(''); msg = signal('');
  ngOnInit(): void {
    this.http.get<any>(`${this.api}/users/me`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.firstName = d?.firstName || ''; this.lastName = d?.lastName || '';
        this.email = d?.email || ''; this.phone = d?.phoneNumber || d?.phone || '';
        const g = d?.gender; this.gender = g == null ? '' : String(g);
      },
      error: (e) => this.err.set(e.error?.message || 'Could not load profile')
    });
  }
  save(): void {
    this.busy.set(true); this.err.set(''); this.msg.set('');
    const headers = new HttpHeaders({ 'Content-Type': 'application/json' });
    this.http.put(`${this.api}/users/me`, { firstName: this.firstName, lastName: this.lastName, phoneNumber: this.phone, gender: this.gender || undefined }, { headers }).subscribe({
      next: () => { this.busy.set(false); this.msg.set('Profile saved'); },
      error: (e) => { this.busy.set(false); this.err.set(e.error?.message || 'Save failed'); }
    });
  }
}