import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { SoundService } from '../../core/services/sound.service';

@Component({
  selector: 'app-safety-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="rs-page">
      <section class="sos-banner">
        <div>
          <div class="chips">
            <span class="chip red">Emergency SOS System</span>
            <span class="chip gold">Rescue 1122 Integration</span>
          </div>
          <h1>Emergency SOS Guardrails</h1>
          <p>
            During an active ride, tap SOS. The system stores ride ID, timestamp, and live GPS,
            and notifies registered contacts / system channels.
          </p>
        </div>
        <button type="button" class="btn sos" (click)="triggerSos()" [disabled]="sosBusy()">
          🛡 TRIGGER 1122 EMERGENCY SOS
        </button>
      </section>
      @if (sosMsg()) { <p class="ok">{{ sosMsg() }}</p> }
      @if (sosErr()) { <p class="err">{{ sosErr() }}</p> }

      <section class="card">
        <div class="pref-head">
          <div>
            <h2>Ride Matching Preferences</h2>
            <p class="muted">Safety score and demographic matching criteria.</p>
          </div>
          <div class="meta">Gender: {{ genderLabel() }}</div>
        </div>
        <label class="check">
          <input type="checkbox" [(ngModel)]="womenOnly" [disabled]="!canWomenOnly()" />
          <span>
            <strong>Women-only ride matching</strong>
            <small>Only female accounts can enable this. (Disabled for incompatible accounts)</small>
          </span>
        </label>
        <button type="button" class="btn primary" (click)="savePref()" [disabled]="prefBusy() || !canWomenOnly()">
          Save Preference
        </button>
        @if (prefMsg()) { <p class="ok">{{ prefMsg() }}</p> }
        @if (!canWomenOnly()) {
          <p class="muted">Women-only is available only for accounts with gender Female.</p>
        }
      </section>

      <section class="card">
        <h2>Emergency Contacts</h2>
        <p class="muted">Kin and institution safety coordinators notified when SOS triggers.</p>
        <div class="contacts">
          @for (c of contacts(); track c.id || c.phoneNumber) {
            <article class="contact">
              <div>
                <strong>{{ c.name }}</strong>
                @if (c.isPrimary) { <span class="chip gold">Primary</span> }
                <p class="muted">{{ c.phoneNumber }} · {{ c.relationship || 'Contact' }}</p>
              </div>
              <button type="button" class="x" (click)="removeContact(c)" title="Remove">🗑</button>
            </article>
          } @empty {
            <p class="muted">No contacts yet. Add family or campus security.</p>
          }
        </div>

        <h3>Add Emergency Contact</h3>
        <div class="row3">
          <label class="lbl">Name
            <input class="inp" [(ngModel)]="newName" name="n" placeholder="Tariq Khan (Father)" />
          </label>
          <label class="lbl">Phone
            <input class="inp" [(ngModel)]="newPhone" name="p" placeholder="0300XXXXXXX" />
          </label>
          <label class="lbl">Relationship
            <select class="inp" [(ngModel)]="newRel" name="r">
              <option>Parent</option>
              <option>Sibling</option>
              <option>Spouse</option>
              <option>Friend</option>
              <option>Institution Safety</option>
              <option>Other</option>
            </select>
          </label>
        </div>
        <label class="check">
          <input type="checkbox" [(ngModel)]="newPrimary" />
          <span>Set as primary emergency contact</span>
        </label>
        <button type="button" class="btn primary" (click)="addContact()" [disabled]="contactBusy()">+ Add Contact</button>
        @if (contactErr()) { <p class="err">{{ contactErr() }}</p> }
      </section>

      <p class="hint">Active ride SOS also appears on Ride Detail and the top SOS PANIC button.</p>
    </div>
  `,
  styles: [`
.page,.rs-page{max-width:960px}
.sos-banner{
  display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:1rem;
  background:linear-gradient(135deg,#fb7185,#e11d48);color:#fff;
  border-radius:20px;padding:1.25rem 1.35rem;margin-bottom:1rem;
  box-shadow:0 12px 32px rgba(225,29,72,.3);
}
.sos-banner h1{margin:.4rem 0 .35rem;font-size:clamp(1.15rem,3vw,1.5rem);font-weight:800}
.sos-banner p{margin:0;opacity:.95;font-size:.9rem;max-width:36rem;line-height:1.45}
.chips{display:flex;flex-wrap:wrap;gap:.4rem}
.chip{font-size:.72rem;font-weight:800;padding:.3rem .7rem;border-radius:999px;background:rgba(255,255,255,.25)}
.chip.gold{background:rgba(254,243,199,.95);color:#92400e}
.btn.sos{
  min-height:48px;padding:0 1.25rem;border-radius:14px;border:none;cursor:pointer;
  background:rgba(255,255,255,.2);color:#fff;font-weight:800;font-size:.82rem;
  backdrop-filter:blur(8px);white-space:normal;text-align:center;max-width:100%;
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.35);
}
.btn.sos:disabled{opacity:.6}
.card{
  background:rgba(255,255,255,.88);backdrop-filter:blur(16px);
  border:1px solid rgba(255,255,255,.95);border-radius:20px;padding:1.15rem 1.2rem;
  box-shadow:0 12px 36px rgba(15,23,42,.08);margin-bottom:1rem;
}
.pref-head{display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap;margin-bottom:.75rem}
.check{display:flex;gap:.65rem;align-items:flex-start;padding:.85rem;border:1px solid rgba(15,23,42,.08);border-radius:14px;margin-bottom:.5rem;background:rgba(255,255,255,.7)}
.check strong{display:block}.check small{display:block;color:#64748b;font-size:.8rem;margin-top:.15rem}
.contacts{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:.65rem;margin:.75rem 0}
.contact{display:flex;justify-content:space-between;gap:.5rem;border:1px solid rgba(15,23,42,.08);border-radius:14px;padding:.85rem;background:rgba(255,255,255,.75)}
.x{border:none;background:transparent;cursor:pointer;font-size:1rem}
.row3{display:grid;grid-template-columns:repeat(3,1fr);gap:.55rem}
@media(max-width:700px){
  .row3{grid-template-columns:1fr}
  .sos-banner{flex-direction:column}
  .btn.sos{width:100%}
}
.lbl{display:block;font-size:.78rem;font-weight:700;color:#64748b;margin-bottom:.55rem}
.inp{display:block;width:100%;margin-top:.3rem;min-height:46px;padding:.5rem .75rem;border-radius:14px;border:1px solid rgba(15,23,42,.08);background:#fff}
.btn.primary{
  min-height:44px;padding:0 1.15rem;border-radius:999px;border:none;cursor:pointer;
  background:linear-gradient(180deg,#34d399,#12b76a);color:#fff;font-weight:800;
  box-shadow:0 6px 16px rgba(18,183,106,.3);
}
.muted{color:#64748b;font-size:.88rem}.hint{color:#64748b;font-size:.85rem}
.err{color:#be123c}.ok{color:#0d9f6e}
`]
})
export class SafetyPageComponent implements OnInit {
  private http = inject(HttpClient);
  private sound = inject(SoundService);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  contacts = signal<any[]>([]);
  womenOnly = false;
  gender = '';
  newName = '';
  newPhone = '';
  newRel = 'Parent';
  newPrimary = false;
  sosBusy = signal(false);
  prefBusy = signal(false);
  contactBusy = signal(false);
  sosMsg = signal('');
  sosErr = signal('');
  prefMsg = signal('');
  contactErr = signal('');

  ngOnInit(): void {
    this.loadContacts();
    this.loadSettings();
    this.http.get<any>(`${this.api}/users/me`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.gender = d?.gender ?? '';
        if (d?.womenOnlyPreference != null || d?.womenOnly != null) {
          this.womenOnly = !!(d?.womenOnlyPreference || d?.womenOnly);
        }
      },
      error: () => {}
    });
  }

  loadSettings(): void {
    this.http.get<any>(`${this.api}/safety/settings`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        if (d) {
          this.womenOnly = !!d.womenOnlyPreference;
          if (d.gender) this.gender = d.gender;
        }
      },
      error: () => {}
    });
  }

  loadContacts(): void {
    this.http.get<any>(`${this.api}/safety/contacts`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.contacts.set(Array.isArray(d) ? d : d?.items ?? []);
      },
      error: () => this.contacts.set([])
    });
  }

  canWomenOnly(): boolean {
    const g = String(this.gender).toLowerCase();
    return g === 'female' || g === '2' || g === 'f';
  }

  genderLabel(): string {
    const g = String(this.gender);
    if (!g) return '—';
    if (g === '1' || g.toLowerCase() === 'male') return 'Male';
    if (g === '2' || g.toLowerCase() === 'female') return 'Female';
    return g;
  }

  triggerSos(): void {
    if (!confirm('Trigger emergency SOS? This will notify your contacts and system.')) return;
    this.sound.play('sosAlarm');
    this.sosBusy.set(true);
    this.sosErr.set('');
    this.sosMsg.set('');
    navigator.geolocation.getCurrentPosition(
      (pos) => this.postSos(pos.coords.latitude, pos.coords.longitude),
      () => this.postSos(undefined, undefined),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  private postSos(lat?: number, lng?: number): void {
    const body = { latitude: lat, longitude: lng, note: 'SOS from Safety page' };
    this.http.post<any>(`${this.api}/safety/sos`, body).subscribe({
      next: (r) => {
        this.sosBusy.set(false);
        this.sosMsg.set(r?.message || 'SOS alert created');
      },
      error: (e) => {
        this.sosBusy.set(false);
        this.sosErr.set(e.error?.message || 'SOS failed');
      }
    });
  }

  savePref(): void {
    if (!this.canWomenOnly() && this.womenOnly) {
      this.prefMsg.set('Only female accounts can enable women-only matching.');
      return;
    }
    this.prefBusy.set(true);
    this.prefMsg.set('');
    this.http
      .put<any>(`${this.api}/safety/settings`, {
        womenOnlyPreference: !!this.womenOnly
      })
      .subscribe({
        next: (r) => {
          this.prefBusy.set(false);
          this.prefMsg.set(r?.message || 'Preference saved');
        },
        error: (e) => {
          this.prefBusy.set(false);
          this.prefMsg.set(e.error?.message || 'Could not save preference');
        }
      });
  }

  addContact(): void {
    if (!this.newName?.trim() || !this.newPhone?.trim()) {
      this.contactErr.set('Name and phone required');
      return;
    }
    this.contactBusy.set(true);
    this.contactErr.set('');
    const body = {
      name: this.newName.trim(),
      phoneNumber: this.newPhone.trim(),
      relationship: this.newRel || 'Other',
      isPrimary: !!this.newPrimary
    };
    this.http.post<any>(`${this.api}/safety/contacts`, body).subscribe({
      next: () => {
        this.contactBusy.set(false);
        this.newName = '';
        this.newPhone = '';
        this.newPrimary = false;
        this.loadContacts();
      },
      error: (e) => {
        this.contactBusy.set(false);
        this.contactErr.set(e.error?.message || e.error?.title || 'Add failed');
      }
    });
  }

  removeContact(c: any): void {
    const id = c.id;
    if (!id || !confirm('Remove contact?')) return;
    this.http.delete(`${this.api}/safety/contacts/${id}`).subscribe({
      next: () => this.loadContacts(),
      error: () => {}
    });
  }
}