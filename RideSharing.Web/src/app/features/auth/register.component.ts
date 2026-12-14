import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

/** UI Phase 2 — Glass register */
@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <div class="auth-card" style="max-width:480px">
        <div class="brand">
          <span class="logo">R</span>
          <div>
            <strong>RideShare.pk</strong>
            <small>Daily Repeat Commutes</small>
          </div>
        </div>

        <h1>Create account</h1>
        <p class="sub">Join as passenger or driver for daily corridors.</p>

        @if (err()) { <p class="err">{{ err() }}</p> }
        @if (msg()) { <p class="ok">{{ msg() }}</p> }

        <div class="row2">
          <label class="lbl">First name
            <input class="inp" [(ngModel)]="firstName" name="fn" placeholder="First" />
          </label>
          <label class="lbl">Last name
            <input class="inp" [(ngModel)]="lastName" name="ln" placeholder="Last" />
          </label>
        </div>

        <label class="lbl">Email
          <input class="inp" type="email" [(ngModel)]="email" name="email" placeholder="you@email.com" />
        </label>

        <label class="lbl">Phone
          <input class="inp" [(ngModel)]="phone" name="phone" placeholder="03XXXXXXXXX" />
        </label>

        <div class="row2">
          <label class="lbl">Password
            <input class="inp" type="password" [(ngModel)]="password" name="password" autocomplete="new-password" />
          </label>
          <label class="lbl">Confirm
            <input class="inp" type="password" [(ngModel)]="confirm" name="confirm" autocomplete="new-password" />
          </label>
        </div>

        <label class="lbl">I am a
          <div class="role-pills">
            <button type="button" class="role-pill" [class.on]="role === 'Passenger'" (click)="role = 'Passenger'">Passenger</button>
            <button type="button" class="role-pill" [class.on]="role === 'Driver'" (click)="role = 'Driver'">Driver</button>
          </div>
        </label>

        <label class="lbl">Gender
          <select class="inp" [(ngModel)]="gender" name="gender">
            <option [ngValue]="4">Prefer not to say</option>
            <option [ngValue]="1">Male</option>
            <option [ngValue]="2">Female</option>
            <option [ngValue]="3">Other</option>
          </select>
        </label>

        <button type="button" class="btn primary full" (click)="register()" [disabled]="busy()">
          {{ busy() ? 'Creating…' : 'Create account' }}
        </button>

        <p class="foot">
          Already have an account?
          <a routerLink="/auth/login">Sign in</a>
        </p>
      </div>
    </div>
  `,
  styles: [`
.auth-page {
  min-height: 100dvh;
  display: grid;
  place-items: center;
  padding: 1.25rem;
  background: linear-gradient(160deg, #e8faf3 0%, #e0f2fe 45%, #f0fdf4 100%);
  background-attachment: fixed;
  font-family: var(--rs-font, 'Plus Jakarta Sans', system-ui, sans-serif);
  color: #0f172a;
}
.auth-card {
  width: 100%;
  max-width: 440px;
  background: rgba(255, 255, 255, 0.78);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.85);
  border-radius: 24px;
  padding: 1.75rem 1.5rem 1.5rem;
  box-shadow:
    0 20px 50px rgba(15, 23, 42, 0.1),
    0 4px 12px rgba(15, 23, 42, 0.04);
}
.brand {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  margin-bottom: 1.35rem;
}
.logo {
  width: 48px;
  height: 48px;
  border-radius: 16px;
  display: grid;
  place-items: center;
  background: linear-gradient(145deg, #4ade80 0%, #22c55e 42%, #16a34a 100%);
  color: #fff;
  font-weight: 900;
  font-size: 1.15rem;
  box-shadow:
    0 1px 0 rgba(255,255,255,.45) inset,
    0 -3px 6px rgba(0,0,0,.12) inset,
    0 8px 18px rgba(22,163,74,.38);
  position: relative;
}
.logo::before {
  content: '';
  position: absolute;
  left: 4px; right: 4px; top: 3px; height: 42%;
  border-radius: 12px 12px 40% 40%;
  background: linear-gradient(180deg, rgba(255,255,255,.5), transparent);
  pointer-events: none;
}
.brand strong { display: block; color: #12b76a; font-size: 1.12rem; font-weight: 800; }
.brand small { color: #64748b; font-size: 0.75rem; }
h1 { margin: 0; font-size: 1.5rem; font-weight: 800; letter-spacing: -0.02em; }
.sub { margin: 0.35rem 0 1.15rem; color: #64748b; font-size: 0.9rem; line-height: 1.45; }
.row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0.65rem; }
@media (max-width: 480px) {
  .row2 { grid-template-columns: 1fr; }
  .auth-card { padding: 1.4rem 1.15rem; border-radius: 20px; }
}
.lbl {
  display: block;
  font-size: 0.78rem;
  font-weight: 700;
  color: #64748b;
  margin-bottom: 0.7rem;
}
.inp {
  display: block;
  width: 100%;
  margin-top: 0.3rem;
  min-height: 48px;
  padding: 0.55rem 0.9rem;
  border-radius: 14px;
  border: 1px solid rgba(15, 23, 42, 0.08);
  background: rgba(255, 255, 255, 0.9);
  font-size: 0.95rem;
  color: #0f172a;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}
.inp:focus {
  border-color: rgba(18, 183, 106, 0.55);
  box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.15);
}
select.inp { cursor: pointer; }
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  min-height: 50px;
  padding: 0 1.2rem;
  border-radius: 999px;
  border: none;
  font-weight: 800;
  font-size: 0.95rem;
  cursor: pointer;
  transition: transform 0.15s, box-shadow 0.15s, opacity 0.15s;
}
.btn:active { transform: scale(0.98); }
.btn:disabled { opacity: 0.65; cursor: not-allowed; }
.btn.primary {
  background: linear-gradient(180deg, #34d399, #12b76a);
  color: #fff;
  box-shadow: 0 8px 20px rgba(18, 183, 106, 0.35);
}
.btn.primary:hover:not(:disabled) {
  box-shadow: 0 10px 24px rgba(18, 183, 106, 0.45);
}
.btn.full { width: 100%; margin-top: 0.35rem; }
.foot {
  margin: 1.15rem 0 0;
  text-align: center;
  font-size: 0.88rem;
  color: #64748b;
}
.foot a { color: #12b76a; font-weight: 700; text-decoration: none; }
.foot a:hover { text-decoration: underline; }
.err {
  background: rgba(255, 241, 242, 0.95);
  border: 1px solid #fecdd3;
  color: #be123c;
  border-radius: 12px;
  padding: 0.6rem 0.85rem;
  font-size: 0.88rem;
  margin-bottom: 0.9rem;
}
.ok {
  background: rgba(236, 253, 245, 0.95);
  border: 1px solid #a7f3d0;
  color: #047857;
  border-radius: 12px;
  padding: 0.6rem 0.85rem;
  font-size: 0.88rem;
  margin-bottom: 0.9rem;
}
.role-pills {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
  margin-top: 0.3rem;
}
.role-pill {
  min-height: 44px;
  border-radius: 12px;
  border: 1px solid rgba(15, 23, 42, 0.08);
  background: rgba(255, 255, 255, 0.85);
  font-weight: 700;
  font-size: 0.88rem;
  cursor: pointer;
  color: #475569;
  transition: all 0.15s ease;
}
.role-pill.on {
  background: rgba(18, 183, 106, 0.14);
  border-color: rgba(18, 183, 106, 0.35);
  color: #0d9f6e;
  box-shadow: inset 0 0 0 1px rgba(18, 183, 106, 0.15);
}
`]
})
export class RegisterComponent {
  private auth = inject(AuthService);
  private router = inject(Router);

  firstName = '';
  lastName = '';
  email = '';
  phone = '';
  password = '';
  confirm = '';
  role: 'Passenger' | 'Driver' = 'Passenger';
  /** Backend enum: Male=1, Female=2, Other=3, PreferNotToSay=4 */
  gender = 4;
  busy = signal(false);
  err = signal('');
  msg = signal('');

  register(): void {
    this.err.set('');
    this.msg.set('');

    if (!this.email || !this.password || !this.firstName) {
      this.err.set('Fill required fields');
      return;
    }
    if (this.password !== this.confirm) {
      this.err.set('Passwords do not match');
      return;
    }

    this.busy.set(true);

    const body = {
      firstName: this.firstName.trim(),
      lastName: this.lastName.trim(),
      email: this.email.trim(),
      phoneNumber: this.phone?.trim() || null,
      password: this.password,
      confirmPassword: this.confirm,
      role: this.role,
      gender: Number(this.gender)
    };

    const a: any = this.auth;
    const call = a.register?.(body) ?? a.signUp?.(body);

    if (call?.subscribe) {
      call.subscribe({
        next: () => {
          this.busy.set(false);
          this.msg.set('Account created — sign in');
          this.router.navigateByUrl('/auth/login');
        },
        error: (e: any) => {
          this.busy.set(false);
          const errors = e.error?.errors;
          let detail = e.error?.message || e.message || 'Registration failed';
          if (errors && typeof errors === 'object') {
            const parts = Object.entries(errors)
              .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
              .join(' | ');
            if (parts) detail = parts;
          }
          this.err.set(detail);
        }
      });
    } else {
      this.busy.set(false);
      this.err.set('AuthService.register not found — wire to your method');
    }
  }
}
