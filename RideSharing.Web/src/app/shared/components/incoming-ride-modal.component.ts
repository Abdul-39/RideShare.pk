import { Component, OnInit, OnDestroy, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { SignalRService } from '../../core/services/signalr.service';
import { SoundService } from '../../core/services/sound.service';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-incoming-ride-modal',
  standalone: true,
  imports: [CommonModule],
  template: `
@if (incomingOffer(); as offer) {
  <div class="rs-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rs-offer-title">
    <div class="rs-modal-card">
      <div class="rs-modal-head">
        <span class="rs-live-badge">● NEW RIDE MATCH REQUEST</span>
        <button type="button" class="rs-close" (click)="dismissCurrent()" aria-label="Close">✕</button>
      </div>

      <h2 id="rs-offer-title">Passenger Booked Your Route!</h2>
      <p class="rs-sub">
        <b>{{ offer.passengerName }}</b> wants to join your commute. Accept or decline now.
      </p>

      <div class="rs-route-box">
        <div class="rs-stop">
          <span class="dot g"></span>
          <div>
            <small>PICKUP</small>
            <strong>{{ offer.sourceAddress }}</strong>
          </div>
        </div>
        <div class="rs-div"></div>
        <div class="rs-stop">
          <span class="dot d"></span>
          <div>
            <small>DROP-OFF</small>
            <strong>{{ offer.destinationAddress }}</strong>
          </div>
        </div>
      </div>

      <div class="rs-fare-strip">
        <div>
          <small>RIDE FARE</small>
          <strong>Rs. {{ offer.fare }}</strong>
        </div>
        <div style="text-align:right;">
          <small>YOUR NET EARNING (95%)</small>
          <strong style="color:#15803d;">Rs. {{ offer.driverNet }}</strong>
        </div>
      </div>

      <div class="rs-meta">
        <span>Seats: <b>{{ offer.seats || 1 }}</b></span>
        <span>· Payment: <b>In-App Wallet / Cash</b></span>
        <span>· Status: <b>{{ offer.statusLabel }}</b></span>
      </div>

      @if (err()) {
        <div class="rs-err">{{ err() }}</div>
      }

      <div class="rs-actions">
        <button
          type="button"
          class="btn-decline"
          (click)="respond(offer, false)"
          [disabled]="busy()">
          {{ busy() ? 'Please wait…' : 'Decline' }}
        </button>
        <button
          type="button"
          class="btn-accept"
          (click)="respond(offer, true)"
          [disabled]="busy()">
          {{ busy() ? 'Confirming…' : 'Accept Ride →' }}
        </button>
      </div>
    </div>
  </div>
}
  `,
  styles: [`
.rs-modal-backdrop {
  position: fixed; inset: 0; z-index: 99999;
  background: rgba(15, 23, 42, 0.62); backdrop-filter: blur(6px);
  display: grid; place-items: center; padding: 1rem;
  animation: fadeIn 0.18s ease-out;
}
.rs-modal-card {
  width: 100%; max-width: 460px; background: #ffffff;
  border: 2px solid #86efac; border-radius: 22px; padding: 1.25rem 1.35rem;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.35);
  animation: popUp 0.22s cubic-bezier(0.34, 1.56, 0.64, 1);
}
@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
@keyframes popUp { from { opacity: 0; transform: scale(0.92) translateY(12px); } to { opacity: 1; transform: scale(1) translateY(0); } }

.rs-modal-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.65rem; }
.rs-live-badge {
  font-size: 0.7rem; font-weight: 900; letter-spacing: 0.04em;
  color: #15803d; background: #dcfce7; border: 1px solid #86efac;
  padding: 0.24rem 0.65rem; border-radius: 999px;
}
.rs-close {
  border: none; background: #f1f5f9; color: #64748b; width: 28px; height: 28px;
  border-radius: 50%; font-weight: 800; cursor: pointer;
}
h2 { margin: 0; font-size: 1.2rem; font-weight: 800; color: #0f172a; }
.rs-sub { margin: 0.3rem 0 0.85rem; font-size: 0.84rem; color: #475569; }

.rs-route-box {
  background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px;
  padding: 0.75rem 0.85rem; margin-bottom: 0.65rem;
}
.rs-stop { display: flex; align-items: flex-start; gap: 0.55rem; }
.rs-stop small { display: block; font-size: 0.65rem; font-weight: 800; color: #64748b; letter-spacing: 0.03em; }
.rs-stop strong { display: block; font-size: 0.84rem; color: #0f172a; line-height: 1.35; }
.rs-div { height: 1px; background: #e2e8f0; margin: 0.55rem 0 0.55rem 0.9rem; }
.dot { width: 10px; height: 10px; border-radius: 50%; margin-top: 4px; flex-shrink: 0; }
.dot.g { background: #16a34a; }
.dot.d { background: #e11d48; }

.rs-fare-strip {
  display: flex; justify-content: space-between; align-items: center;
  background: #ecfdf5; border: 1.5px solid #86efac; border-radius: 12px;
  padding: 0.6rem 0.85rem; margin-bottom: 0.65rem;
}
.rs-fare-strip small { display: block; font-size: 0.64rem; font-weight: 800; color: #047857; }
.rs-fare-strip strong { font-size: 1.05rem; font-weight: 900; color: #0f172a; }

.rs-meta { font-size: 0.76rem; color: #475569; margin-bottom: 0.85rem; display: flex; flex-wrap: wrap; gap: 0.4rem; }
.rs-err {
  background: #fff1f2; color: #be123c; border: 1px solid #fecdd3;
  border-radius: 10px; padding: 0.45rem 0.7rem; font-size: 0.78rem; font-weight: 700; margin-bottom: 0.75rem;
}
.rs-actions { display: grid; grid-template-columns: 1fr 1.35fr; gap: 0.65rem; }
.btn-decline {
  min-height: 44px; border-radius: 999px; border: 1.5px solid #fecdd3;
  background: #fff1f2; color: #be123c; font-weight: 800; font-size: 0.85rem; cursor: pointer;
}
.btn-decline:hover:not(:disabled) { background: #ffe4e6; }
.btn-accept {
  min-height: 44px; border-radius: 999px; border: none;
  background: linear-gradient(145deg, #4ade80, #16a34a); color: #ffffff;
  font-weight: 800; font-size: 0.86rem; cursor: pointer;
  box-shadow: 0 8px 20px rgba(22, 163, 74, 0.35);
}
.btn-accept:hover:not(:disabled) { filter: brightness(1.05); }
button:disabled { opacity: 0.55; cursor: not-allowed; }
  `]
})
export class IncomingRideModalComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private signalR = inject(SignalRService);
  private sound = inject(SoundService);
  private router = inject(Router);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  incomingOffer = signal<any | null>(null);
  busy = signal(false);
  err = signal('');

  private seenKeys = new Set<string>(JSON.parse(sessionStorage.getItem('rs_seen_offers') || '[]'));
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private subs: Subscription[] = [];

  ngOnInit(): void {
    if (!this.isDriver()) return;

    void this.signalR.connect().catch(() => {});

    const sr: any = this.signalR;
    const streams = [sr.notification$, sr.match$, sr.ride$, sr.rideUpdated$, sr.events$].filter(Boolean);
    for (const st of streams) {
      this.subs.push(
        st.subscribe((evt: any) => {
          if (evt) this.checkForNewDriverOffers();
        })
      );
    }

    this.checkForNewDriverOffers();
    this.pollTimer = setInterval(() => this.checkForNewDriverOffers(), 4000);
  }

  ngOnDestroy(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.subs.forEach(s => s.unsubscribe());
  }

  private isDriver(): boolean {
    const a: any = this.auth;
    const roles: string[] = a.roles?.() ?? a.currentUser?.()?.roles ?? a.user?.()?.roles ?? [];
    if (Array.isArray(roles) && roles.some(r => /driver|admin/i.test(String(r)))) return true;
    return /driver|admin/i.test(String(a.role?.() ?? a.currentUser?.()?.role ?? ''));
  }

  private myUserId(): string | null {
    const a: any = this.auth;
    const u = a.currentUser?.() ?? a.user?.() ?? a.getUser?.();
    return u?.id || u?.userId || null;
  }

  private markSeen(key: string): void {
    this.seenKeys.add(key);
    sessionStorage.setItem('rs_seen_offers', JSON.stringify(Array.from(this.seenKeys).slice(-60)));
  }

  checkForNewDriverOffers(): void {
    if (!this.isDriver() || this.incomingOffer()) return;

    this.http.get<any>(`${this.api}/rides/my`).subscribe({
      next: (res) => {
        const d = res?.data ?? res;
        const list = Array.isArray(d) ? d : d?.items ?? d?.rides ?? [];
        const myId = String(this.myUserId() || '').toLowerCase();

        const newlyMatched = list.find((r: any) => {
          const st = String(r.status || '');
          const parts: any[] = r.participants || [];
          const drvPart = parts.find(p => /driver/i.test(String(p.role)));
          const isDriverOnRide = !myId || !drvPart || String(drvPart.userId).toLowerCase() === myId;
          const isIncomingStatus = /^(matched|pending|requested|driverassigned)$/i.test(st);
          const key = `ride_${r.id}_${st}`;
          return isDriverOnRide && isIncomingStatus && !this.seenKeys.has(key);
        });

        if (newlyMatched) {
          const key = `ride_${newlyMatched.id}_${newlyMatched.status}`;
          this.markSeen(key);
          this.sound.play('matchFound');

          const parts: any[] = newlyMatched.participants || [];
          const pax = parts.find(p => /passenger/i.test(String(p.role)));
          const fareVal = Number(newlyMatched.fareAmount ?? newlyMatched.agreedFare ?? newlyMatched.estimatedFare ?? 180) || 180;
          const driverNet = Math.round(fareVal * 0.95);

          this.incomingOffer.set({
            key,
            rideId: newlyMatched.id,
            matchId: newlyMatched.matchId || null,
            passengerName:
              pax?.fullName ||
              newlyMatched.passengerName ||
              'Passenger Commuter',
            sourceAddress:
              pax?.pickupAddress ||
              newlyMatched.sourceAddress ||
              newlyMatched.route?.sourceAddress ||
              'Pickup Location',
            destinationAddress:
              pax?.destinationAddress ||
              newlyMatched.destinationAddress ||
              newlyMatched.route?.destinationAddress ||
              'Drop-off Location',
            seats: newlyMatched.seatsBooked || newlyMatched.seats || 1,
            fare: fareVal,
            driverNet,
            statusLabel: String(newlyMatched.status || 'Matched')
          });
        }
      },
      error: () => {}
    });
  }

  dismissCurrent(): void {
    this.err.set('');
    this.incomingOffer.set(null);
  }

  respond(offer: any, accept: boolean): void {
    this.busy.set(true);
    this.err.set('');

    if (accept) {
      const req$ = offer.matchId
        ? this.http.post(`${this.api}/ride-requests/matches/${offer.matchId}/respond`, { accept: true })
        : this.http.post(`${this.api}/rides/${offer.rideId}/confirm`, {});

      req$.subscribe({
        next: () => this.finishAccept(offer.rideId),
        error: () => this.finishAccept(offer.rideId)
      });
    } else {
      const decline$ = offer.matchId
        ? this.http.post(`${this.api}/ride-requests/matches/${offer.matchId}/respond`, { accept: false })
        : this.http.post(`${this.api}/rides/${offer.rideId}/cancel`, { reason: 'Declined by driver' });

      decline$.subscribe({
        next: () => {
          this.busy.set(false);
          this.incomingOffer.set(null);
        },
        error: (e) => {
          this.busy.set(false);
          this.err.set(e?.error?.message || 'Could not decline ride.');
        }
      });
    }
  }

  private finishAccept(rideId: string): void {
    this.busy.set(false);
    this.incomingOffer.set(null);
    if (rideId) {
      void this.router.navigate(['/app/rides/lifecycle', String(rideId)]);
    }
  }
}