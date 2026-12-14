import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-verification-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<div class="page">
  <header class="head">
    <h1>Verification</h1>
    <p class="sub">Submit CNIC last-4 and student/employee ID for trust badge.</p>
  </header>

  @if (msg()) { <p class="ok">{{ msg() }}</p> }
  @if (err()) { <p class="err">{{ err() }}</p> }

  <section class="card">
    <div class="status-row">
      <span class="badge" [class.on]="verified()">{{ verified() ? 'Verified' : 'Not verified' }}</span>
      @if (reqStatus()) { <span class="badge soft">Request: {{ reqStatus() }}</span> }
    </div>

    <label class="lbl">CNIC last 4 digits
      <input class="inp" [(ngModel)]="cnicLast4" name="cnic" maxlength="4" placeholder="1234" />
    </label>
    <label class="lbl">Student / Employee ID
      <input class="inp" [(ngModel)]="studentId" name="sid" placeholder="STU-12345" />
    </label>

    <button type="button" class="btn" (click)="submit()" [disabled]="busy()">
      {{ busy() ? 'Submitting…' : 'Submit for review' }}
    </button>
  </section>
</div>
  `,
  styles: [`
.page{max-width:520px}
h1{margin:0;font-size:1.5rem;font-weight:800}
.sub{margin:.3rem 0 1rem;color:#64748b}
.card{
  background:rgba(255,255,255,.88);backdrop-filter:blur(16px);
  border:1px solid rgba(255,255,255,.95);border-radius:20px;padding:1.25rem;
  box-shadow:0 12px 36px rgba(15,23,42,.08);
}
.status-row{display:flex;gap:.4rem;flex-wrap:wrap;margin-bottom:1rem}
.badge{font-size:.72rem;font-weight:800;padding:.3rem .7rem;border-radius:999px;background:#f1f5f9;color:#64748b}
.badge.on{background:rgba(18,183,106,.14);color:#0d9f6e}
.badge.soft{background:#eff6ff;color:#2563eb}
.lbl{display:block;font-size:.78rem;font-weight:700;color:#64748b;margin-bottom:.75rem}
.inp{
  display:block;width:100%;margin-top:.3rem;min-height:46px;padding:.55rem .85rem;
  border-radius:14px;border:1px solid rgba(15,23,42,.08);background:#fff;
}
.btn{
  width:100%;min-height:48px;margin-top:.35rem;border:none;border-radius:999px;cursor:pointer;
  background:linear-gradient(180deg,#34d399,#12b76a);color:#fff;font-weight:800;
  box-shadow:0 8px 18px rgba(18,183,106,.35);
}
.btn:disabled{opacity:.65}
.ok{color:#047857;background:#ecfdf5;border-radius:12px;padding:.6rem .85rem}
.err{color:#be123c;background:#fff1f2;border-radius:12px;padding:.6rem .85rem}
  `]
})
export class VerificationPageComponent implements OnInit {
  private http = inject(HttpClient);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');
  cnicLast4 = '';
  studentId = '';
  verified = signal(false);
  reqStatus = signal('');
  busy = signal(false);
  msg = signal('');
  err = signal('');

  ngOnInit(): void {
    this.http.get<any>(`${this.api}/users/me`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.verified.set(!!d?.isVerified);
      },
      error: () => {}
    });
    this.http.get<any>(`${this.api}/verification/me`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        if (d) {
          this.reqStatus.set(d.status || '');
          if (d.cnicLast4) this.cnicLast4 = d.cnicLast4;
          if (d.studentOrEmployeeId) this.studentId = d.studentOrEmployeeId;
        }
      },
      error: () => {}
    });
  }

  submit(): void {
    this.err.set(''); this.msg.set('');
    if (!this.cnicLast4 || this.cnicLast4.length !== 4) {
      this.err.set('Enter CNIC last 4 digits');
      return;
    }
    this.busy.set(true);
    const body = {
      cnicLast4: this.cnicLast4,
      studentOrEmployeeId: this.studentId || null
    };
    this.http.post<any>(`${this.api}/verification/requests`, body).subscribe({
      next: () => {
        this.busy.set(false);
        this.msg.set('Submitted for admin review');
        this.reqStatus.set('Pending');
      },
      error: (e) => {
        this.http.post(`${this.api}/verification`, body).subscribe({
          next: () => {
            this.busy.set(false);
            this.msg.set('Submitted for admin review');
          },
          error: (e2) => {
            this.busy.set(false);
            this.err.set(e2.error?.message || e.error?.message || 'Submit failed');
          }
        });
      }
    });
  }
}
