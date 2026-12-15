import {
  Component, OnInit, OnDestroy, AfterViewInit,
  inject, signal, computed, ElementRef, ViewChild, NgZone
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription, firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { SignalRService } from '../../core/services/signalr.service';
import { LocationStateService } from '../../core/services/location-state.service';
import { SoundService } from '../../core/services/sound.service';
import { environment } from '../../../environments/environment';

declare const L: any;
declare const google: any;

@Component({
  selector: 'app-ride-lifecycle-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
<div class="lc-page">
  @if (!selectedMode()) {
    <header class="list-head">
      <div>
        <h1>My Rides</h1>
        <p>{{ isDriver() ? 'Manage your active corridor and passenger rides.' : 'View your active, matched, and previous rides.' }}</p>
      </div>
      <a routerLink="/app/dashboard" class="btn-green-sm">
        {{ isDriver() ? '+ Update Corridor' : '+ Find Ride' }}
      </a>
    </header>

    @if (isDriver()) {
      <section class="corridor-banner">
        <div class="cb-top">
          <span class="cb-badge">● ACTIVE DRIVER CORRIDOR</span>
          <a routerLink="/app/dashboard" class="cb-edit">Edit on Map →</a>
        </div>
        @if (activeCorridor(); as cor) {
          <div class="cb-route">
            <div class="cb-stop">
              <span class="dot g"></span>
              <span>{{ cor.sourceAddress || 'Corridor Start' }}</span>
            </div>
            <div class="cb-arrow">↓</div>
            <div class="cb-stop">
              <span class="dot d"></span>
              <span>{{ cor.destinationAddress || 'Corridor End' }}</span>
            </div>
          </div>
          <div class="cb-meta">
            @if (cor.preferredDepartureTime) {
              <span>Departure: <b>{{ cor.preferredDepartureTime }}</b></span>
            }
            @if (cor.availableSeats) {
              <span>· Seats: <b>{{ cor.availableSeats }}</b></span>
            }
            <span>· Active &amp; Matching</span>
          </div>
        } @else {
          <p class="cb-empty">No corridor route saved yet. Set your corridor route on the Dashboard to receive passenger matches.</p>
        }
      </section>
    }

    <div class="filter-bar">
      <button type="button" class="ftab" [class.on]="listFilter() === 'active'" (click)="listFilter.set('active')">
        Active / Current ({{ activeCount() }})
      </button>
      <button type="button" class="ftab" [class.on]="listFilter() === 'all'" (click)="listFilter.set('all')">
        All Rides ({{ allRides().length }})
      </button>
      <button type="button" class="ftab" [class.on]="listFilter() === 'previous'" (click)="listFilter.set('previous')">
        Previous ({{ previousCount() }})
      </button>
    </div>

    @if (loading()) {
      <div class="glass-card"><p class="muted">Loading your rides…</p></div>
    } @else if (err() && !allRides().length) {
      <div class="glass-card">
        <p class="err">{{ err() }}</p>
        <a routerLink="/app/dashboard" class="btn-soft">Go to Dashboard</a>
      </div>
    } @else if (!filteredRides().length) {
      <div class="glass-card empty-box">
        <p class="muted">
          @if (listFilter() === 'active') {
            No active or matched rides right now.
          } @else if (listFilter() === 'previous') {
            No completed or cancelled rides yet.
          } @else {
            No rides found yet.
          }
        </p>
        <a routerLink="/app/dashboard" class="btn-green">
          {{ isDriver() ? 'Go to Driver Dashboard' : 'Find a Ride on Dashboard' }}
        </a>
      </div>
    } @else {
      <div class="rides-grid">
        @for (item of filteredRides(); track item.id) {
          <article class="ride-card" [class.active-card]="!isRideClosed(item)">
            <div class="rc-top">
              <div style="display:flex;gap:.35rem;align-items:center;flex-wrap:wrap;">
                <span class="status-pill" [class.done]="isRideCompleted(item)" [class.canc]="isRideCancelled(item)">
                  {{ formatStatus(item.status) }}
                </span>
                @if (isItemShared(item)) {
                  <span class="shared-pill">Shared Ride ({{ itemPassengerCount(item) }} Pax)</span>
                }
              </div>
              <span class="rc-id">#{{ String(item.id).slice(0, 8) }}</span>
            </div>

            <div class="rc-stops">
              <div class="rc-line">
                <span class="dot g"></span>
                <strong>{{ item.sourceAddress || item.route?.sourceAddress || 'Pickup Location' }}</strong>
              </div>
              <div class="rc-line">
                <span class="dot d"></span>
                <strong>{{ item.destinationAddress || item.route?.destinationAddress || 'Drop-off Location' }}</strong>
              </div>
            </div>

            <div class="rc-meta">
              <span>
                {{ isDriver() ? 'Passenger(s):' : 'Driver:' }}
                <b>{{ peerDisplayName(item) }}</b>
              </span>
              @if (itemFare(item)) {
                <span>· Fare: <b>{{ itemFare(item) }}</b></span>
              }
            </div>

            <div class="rc-foot">
              <small class="muted">{{ formatRideDate(item) }}</small>
              <button type="button" class="btn-green-sm" (click)="openRideDetail(item)">
                {{ isRideClosed(item) ? 'View Details →' : 'Track & Manage →' }}
              </button>
            </div>
          </article>
        }
      </div>
    }
  } @else {
    <div class="detail-nav-bar">
      <button type="button" class="btn-back" (click)="backToList()">
        ← Back to My Rides
      </button>

      @if (allRides().length > 1) {
        <select class="sw-sel" [ngModel]="rideId" (ngModelChange)="switchRide($event)" aria-label="Switch ride">
          @for (item of allRides(); track item.id) {
            <option [value]="item.id">
              {{ item.sourceAddress || item.route?.sourceAddress || 'Ride' }} → {{ item.destinationAddress || item.route?.destinationAddress || '' }} ({{ formatStatus(item.status) }})
            </option>
          }
        </select>
      }
    </div>

    @if (loading()) {
      <div class="glass-card"><p class="muted">Loading ride details…</p></div>
    } @else if (!ride()) {
      <div class="glass-card">
        <p class="err">{{ err() || 'Ride not found.' }}</p>
        <button type="button" class="btn-soft" (click)="backToList()">Back to My Rides</button>
      </div>
    } @else {
      @if (isSharedTrip()) {
        <div class="shared-banner">
          <div class="sb-icon">🤝</div>
          <div class="sb-text">
            <strong>Shared Ride Active ({{ passengerParticipants().length }} Passengers · 35% Fare Split Discount)</strong>
            <span>
              Fare is distributed across shared passengers based on their route leg. As each passenger is dropped off, their individual shared fare is automatically settled from their wallet.
            </span>
          </div>
        </div>
      }

      <section class="lc-map-card">
        <div class="lc-map-shell" #shell>
          <div #mapEl class="lc-map-root"></div>
        </div>

        <div class="lc-map-top">
          <div class="live-chip">
            <span class="pulse-dot" [class.active]="liveSharing()"></span>
            <span>{{ liveSharing() ? 'Live Directions Active' : 'Real-Time Route Map' }}</span>
          </div>

          <div class="dist-chip">
            @if (driverPassengerKm() != null) {
              <span>Driver ↔ Passenger: <b>{{ driverPassengerKm() | number:'1.2-2' }} km</b></span>
              <span class="sep">·</span>
            }
            <span>Total: <b>{{ totalRouteKm() | number:'1.1-2' }} km</b></span>
            <span class="sep">·</span>
            <span>Covered: <b>{{ coveredKm() | number:'1.1-2' }} km</b></span>
            <span class="sep">·</span>
            <span>Remaining: <b>{{ remainingKm() | number:'1.1-2' }} km</b></span>
            @if (etaMinutes() != null) {
              <span class="sep">·</span>
              <span>~{{ etaMinutes() }} min</span>
            }
          </div>
        </div>

        <div class="lc-legend">
          <span><i class="dot g"></i> Pickup (A)</span>
          <span><i class="dot d"></i> Drop-off (B)</span>
          <span><i class="dot drv"></i> Driver Car</span>
          <span><i class="dot pax"></i> Passenger</span>
          <span><i class="line-dotted"></i> Driver–Passenger</span>
          <span><i class="line-blue"></i> Directions</span>
        </div>
      </section>

      <section class="glass-card">
        <div class="badge-row">
          <span class="status-pill" [class.done]="isCompleted()" [class.canc]="isCancelled()">
            {{ statusLabel() }}
          </span>
          @if (!isCompleted() && !isCancelled()) {
            <span class="live-tag">• LIVE</span>
          }
          @if (isSharedTrip()) {
            <span class="shared-pill">Shared Ride ({{ participants().length }} Participants)</span>
          }
        </div>

        <h1 class="route-title">
          {{ sourceAddress() }} <span class="arrow">→</span> {{ destAddress() }}
        </h1>
        <div class="ride-id">Ride #{{ shortId() }}</div>

        <div class="prog-wrap">
          <div class="prog-label">LIVE COMMUTE TRANSIT PROGRESSION</div>
          <div class="prog-steps">
            <div class="step" [class.done]="stepIndex() > 1" [class.active]="stepIndex() === 1">
1. Driver En Route
            </div>
            <div class="step" [class.done]="stepIndex() > 2" [class.active]="stepIndex() === 2">
2. Driver Arrived
            </div>
            <div class="step" [class.done]="stepIndex() > 3" [class.active]="stepIndex() === 3">
3. In Progress
            </div>
            <div class="step" [class.done]="stepIndex() >= 4" [class.active]="stepIndex() === 4">
4. Complete Trip
            </div>
          </div>
        </div>
      </section>

      <div class="two-col">
        <section class="glass-card">
          <div class="sec-title">ON THIS RIDE ({{ participants().length }})</div>
          @for (p of participants(); track p.id || $index) {
            <div class="person-row" [class.leg-done]="p.legCompleted">
              <div class="avatar" [class.drv-av]="p.role === 'Driver'">{{ initials(p.name) }}</div>
              <div class="p-info">
                <strong>
                  {{ p.name }}
                  @if (p.isYou) { <span class="you-tag">(You)</span> }
                </strong>
                <small>
                  {{ p.role }} ·
                  @if (p.role === 'Passenger' && p.legCompleted) {
                    <b style="color:#059669;">Dropped Off / Paid (Rs. {{ perPassengerFare() }})</b>
                  } @else if (p.role === 'Passenger' && stepIndex() === 3) {
                    <b style="color:#2563eb;">Onboard · Share: Rs. {{ perPassengerFare() }}</b>
                  } @else if (p.role === 'Passenger') {
                    <span>{{ p.confirmed ? 'Confirmed' : 'Pending' }} · Share: Rs. {{ perPassengerFare() }}</span>
                  } @else {
                    {{ p.confirmed ? 'Confirmed' : 'Pending Confirm' }}
                  }
                </small>
                @if (p.pickupAddress || p.destinationAddress) {
                  <small class="leg-route">
                    {{ p.pickupAddress || 'Pickup' }} → {{ p.destinationAddress || 'Drop-off' }}
                  </small>
                }
              </div>

              <div class="p-right">
                <span class="role-badge" [class.drv]="p.role === 'Driver'">{{ p.role }}</span>

                @if (stepIndex() === 3 && p.role === 'Passenger' && !p.legCompleted && (isDriver() || p.isYou)) {
                  <button
                    type="button"
                    class="btn-leg-done"
                    (click)="completePassengerLeg(p.id, p.name)"
                    [disabled]="actionBusy()">
                    {{ isDriver() ? 'Drop Off & Settle' : 'Complete My Ride' }}
                  </button>
                }

                @if (p.role === 'Passenger' && p.legCompleted && p.isYou) {
                  <a routerLink="/app/payments" [queryParams]="{ rideId: rideId }" class="btn-pay-chip">
                    Receipt / Pay →
                  </a>
                }
              </div>
            </div>
          }
        </section>

        <section class="glass-card">
          <div class="sec-title">VEHICLE &amp; FARE</div>
          <div class="kv">
            <span>Vehicle</span>
            <strong>{{ vehicleText() }}</strong>
          </div>
          <div class="kv">
            <span>Fare</span>
            <strong>{{ fareText() }}</strong>
          </div>
          @if (isSharedTrip()) {
            <div class="kv">
              <span>Per-passenger share</span>
              <strong style="color:#059669;">Rs. {{ perPassengerFare() }} each (35% OFF)</strong>
            </div>
          }
          <div class="kv">
            <span>Payment</span>
            <strong>{{ ride()!.paymentMethod || 'In-App Wallet / Cash' }}</strong>
          </div>
          <div class="kv">
            <span>Locked dest</span>
            <strong>{{ destAddress() }}</strong>
          </div>
        </section>
      </div>

      <section class="glass-card">
        <div class="sec-title">Actions</div>

        @if (sosBanner()) {
          <div class="banner sos-alert">
            <span>🚨 {{ sosBanner() }}</span>
            <button type="button" class="sos-dismiss" (click)="sosBanner.set('')">Dismiss</button>
          </div>
        }
        @if (msg()) { <div class="banner ok">{{ msg() }}</div> }
        @if (err()) { <div class="banner err">{{ err() }}</div> }

        @if (!isDriver() && isMatchedOnly() && !isCompleted() && !isCancelled()) {
          <div class="driver-controls">
            <button type="button" class="btn-green" (click)="confirmRide()" [disabled]="actionBusy()">
              {{ actionBusy() ? 'Confirming…' : 'Confirm Ride' }}
            </button>
          </div>
        }

        @if (isDriver() && !isCompleted() && !isCancelled()) {
          <div class="driver-controls">
            @if (stepIndex() === 1) {
              @if (isMatchedOnly()) {
                <button type="button" class="btn-soft" (click)="confirmRide()" [disabled]="actionBusy()">
                  Confirm Ride
                </button>
              }
              <button type="button" class="btn-green" (click)="markArrived()" [disabled]="actionBusy()">
                {{ actionBusy() ? 'Updating…' : 'Mark Driver Arrived' }}
              </button>
            }
            @if (stepIndex() === 2) {
              <button type="button" class="btn-green" (click)="startRide()" [disabled]="actionBusy()">
                {{ actionBusy() ? 'Starting…' : 'Start Trip' }}
              </button>
            }
            @if (stepIndex() === 3) {
              <button type="button" class="btn-green" (click)="completeRide()" [disabled]="actionBusy()">
                {{ actionBusy() ? 'Completing…' : (activePassengerCount() > 1 ? 'Complete All & End Trip' : 'Complete Trip') }}
              </button>
            }
          </div>
        }

        <div class="action-btns">
          <a [routerLink]="['/app/chat']" [queryParams]="{ rideId: rideId }" class="btn-soft">
            Ride Chat
          </a>
          <a [routerLink]="['/app/payments']" [queryParams]="{ rideId: rideId }" class="btn-soft">
            Payments &amp; Wallet
          </a>
          <button
            type="button"
            class="btn-sos"
            [class.ringing]="sosActive()"
            (click)="openSosModal()"
            [disabled]="sosBusy()">
            {{ sosBusy() ? 'Sending SOS…' : 'Trigger SOS' }}
          </button>

          @if (canCancelRide()) {
            <button type="button" class="btn-soft" (click)="cancelRide()" [disabled]="actionBusy()">
              Cancel
            </button>
          }
        </div>
      </section>

      @if (showSosModal()) {
        <div class="sos-modal-backdrop" (click)="closeSosModal()">
          <div class="sos-modal-card" (click)="$event.stopPropagation()">
            <div class="sos-modal-head">
              <h3>🚨 Trigger Emergency SOS</h3>
              <button type="button" class="sos-close" (click)="closeSosModal()">✕</button>
            </div>
            <p class="sos-modal-sub">
              Your live GPS location, ride details, and reason will be immediately sent to ride participants and the Admin Safety Desk.
            </p>

            <div class="sos-presets">
              @for (preset of sosPresets; track preset) {
                <button
                  type="button"
                  class="preset-chip"
                  [class.selected]="sosReason() === preset"
                  (click)="sosReason.set(preset)">
                  {{ preset }}
                </button>
              }
            </div>

            <label class="sos-field">
              <span>Describe what happened (required)</span>
              <textarea
                rows="3"
                [ngModel]="sosReason()"
                (ngModelChange)="sosReason.set($event)"
                placeholder="Explain why you are triggering SOS…"></textarea>
            </label>

            @if (sosModalError()) {
              <div class="banner err" style="margin-bottom:0.5rem;">{{ sosModalError() }}</div>
            }

            <div class="sos-modal-actions">
              <button type="button" class="btn-soft" (click)="closeSosModal()" [disabled]="sosBusy()">
                Cancel
              </button>
              <button type="button" class="btn-sos" (click)="submitSosWithReason()" [disabled]="sosBusy()">
                {{ sosBusy() ? 'Sending SOS…' : '🚨 Send SOS Alert Now' }}
              </button>
            </div>
          </div>
        </div>
      }
    }
  }
</div>
  `,
  styles: [`
*, *::before, *::after { box-sizing: border-box; }
.lc-page { max-width: 1180px; width: 100%; display: flex; flex-direction: column; gap: 0.9rem; overflow-x: hidden; }

.list-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.65rem; }
.list-head h1 { margin: 0; font-size: 1.32rem; font-weight: 800; color: #0f172a; }
.list-head p { margin: 0.15rem 0 0; font-size: 0.84rem; color: #64748b; }

.shared-banner {
  display: flex; align-items: flex-start; gap: 0.75rem;
  background: linear-gradient(135deg, #f5f3ff 0%, #ede9fe 100%);
  border: 1.5px solid #a78bfa; border-radius: 16px; padding: 0.85rem 1rem;
  color: #4c1d95; box-shadow: 0 6px 18px rgba(124, 58, 237, 0.10);
}
.sb-icon { font-size: 1.35rem; line-height: 1.2; }
.sb-text { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.82rem; }
.sb-text strong { font-size: 0.9rem; font-weight: 800; color: #5b21b6; }

.corridor-banner {
  background: linear-gradient(135deg, #ecfdf5 0%, #f0fdf4 55%, #ffffff 100%);
  border: 1.5px solid #86efac; border-radius: 18px; padding: 0.95rem 1.1rem;
  box-shadow: 0 8px 24px rgba(22, 163, 74, 0.10);
}
.cb-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.55rem; }
.cb-badge {
  font-size: 0.7rem; font-weight: 900; letter-spacing: 0.04em;
  color: #15803d; background: #dcfce7; border: 1px solid #86efac;
  padding: 0.22rem 0.65rem; border-radius: 999px;
}
.cb-edit { font-size: 0.78rem; font-weight: 800; color: #0d9f6e; text-decoration: none; }
.cb-edit:hover { text-decoration: underline; }
.cb-route { display: flex; flex-direction: column; gap: 0.25rem; }
.cb-stop { display: flex; align-items: flex-start; gap: 0.5rem; font-size: 0.86rem; font-weight: 700; color: #0f172a; }
.cb-arrow { font-size: 0.78rem; color: #16a34a; font-weight: 900; padding-left: 0.1rem; line-height: 1; }
.cb-meta { margin-top: 0.55rem; font-size: 0.76rem; color: #475569; display: flex; flex-wrap: wrap; gap: 0.4rem; }
.cb-empty { margin: 0.2rem 0 0; font-size: 0.82rem; color: #475569; font-weight: 600; }

.filter-bar { display: flex; flex-wrap: wrap; gap: 0.55rem; width: fit-content; max-width: 100%; }
.ftab {
  min-height: 38px; padding: 0 1.05rem; border-radius: 999px;
  border: 1.5px solid #bbf7d0; background: rgba(255, 255, 255, 0.92);
  color: #15803d; font-size: 0.8rem; font-weight: 800; cursor: pointer;
  transition: all 0.16s ease; box-shadow: 0 3px 10px rgba(22, 163, 74, 0.06);
}
.ftab:hover:not(.on) { background: #f0fdf4; border-color: #4ade80; }
.ftab.on {
  border-color: transparent; background: linear-gradient(145deg, #4ade80, #16a34a);
  color: #ffffff; box-shadow: 0 6px 16px rgba(22, 163, 74, 0.30);
}

.rides-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.85rem; }
@media (max-width: 760px) { .rides-grid { grid-template-columns: minmax(0, 1fr); } }

.ride-card {
  background: rgba(255, 255, 255, 0.92); border: 1px solid rgba(255, 255, 255, 0.95);
  border-radius: 18px; padding: 0.95rem 1.05rem; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);
  display: flex; flex-direction: column; gap: 0.65rem; transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.ride-card:hover { transform: translateY(-2px); box-shadow: 0 12px 28px rgba(15, 23, 42, 0.1); }
.ride-card.active-card { border-left: 4px solid #16a34a; }

.rc-top { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
.rc-id { font-size: 0.74rem; font-weight: 700; color: #94a3b8; }
.rc-stops { display: flex; flex-direction: column; gap: 0.4rem; }
.rc-line { display: flex; align-items: flex-start; gap: 0.5rem; font-size: 0.84rem; color: #0f172a; line-height: 1.35; }
.rc-line strong { font-weight: 700; word-break: break-word; }
.rc-meta { font-size: 0.78rem; color: #64748b; display: flex; flex-wrap: wrap; gap: 0.35rem; }
.rc-foot {
  display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0.5rem;
  padding-top: 0.55rem; border-top: 1px solid #f1f5f9;
}

.empty-box { display: flex; flex-direction: column; align-items: flex-start; gap: 0.7rem; }

.detail-nav-bar {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.65rem;
  background: rgba(255, 255, 255, 0.92); border: 1px solid rgba(255, 255, 255, 0.95);
  border-radius: 14px; padding: 0.55rem 0.85rem; box-shadow: 0 6px 18px rgba(15, 23, 42, 0.05);
}
.btn-back {
  display: inline-flex; align-items: center; gap: 0.35rem; min-height: 36px; padding: 0 0.85rem;
  border-radius: 999px; background: #f1f5f9; border: 1px solid #e2e8f0; color: #0f172a;
  font-size: 0.8rem; font-weight: 800; cursor: pointer;
}
.btn-back:hover { background: #e2e8f0; }
.sw-sel {
  flex: 1; min-width: 220px; max-width: 480px; min-height: 36px; border-radius: 10px;
  border: 1px solid #cbd5e1; padding: 0 0.65rem; font-size: 0.8rem; font-weight: 700; background: #fff;
}

.lc-map-card {
  position: relative; width: 100%; height: 375px; border-radius: 20px; overflow: hidden;
  background: #e2e8f0; border: 1px solid rgba(255, 255, 255, 0.95);
  box-shadow: 0 12px 34px rgba(15, 23, 42, 0.09);
}
@media (max-width: 640px) { .lc-map-card { height: 285px; } }
.lc-map-shell { position: relative; width: 100%; height: 100%; }
.lc-map-root { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 1; }

.lc-map-top {
  position: absolute; top: 12px; left: 12px; right: 12px; z-index: 900;
  display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0.5rem;
  pointer-events: none;
}
.live-chip, .dist-chip {
  pointer-events: auto; display: inline-flex; align-items: center; gap: 0.45rem;
  padding: 0.4rem 0.85rem; border-radius: 999px; background: rgba(15, 23, 42, 0.88);
  color: #fff; font-size: 0.74rem; font-weight: 700; backdrop-filter: blur(10px);
}
.dist-chip b { color: #4ade80; font-weight: 800; }
.dist-chip .sep { opacity: 0.55; }
.pulse-dot { width: 8px; height: 8px; border-radius: 50%; background: #94a3b8; }
.pulse-dot.active { background: #12b76a; box-shadow: 0 0 0 4px rgba(18, 183, 106, 0.35); }

.lc-legend {
  position: absolute; bottom: 12px; left: 12px; z-index: 900;
  display: flex; flex-wrap: wrap; gap: 0.6rem; padding: 0.36rem 0.8rem; border-radius: 999px;
  background: rgba(255, 255, 255, 0.94); backdrop-filter: blur(8px);
  box-shadow: 0 4px 16px rgba(15, 23, 42, 0.14); font-size: 0.7rem; font-weight: 700; color: #334155;
}
.lc-legend span { display: inline-flex; align-items: center; gap: 0.3rem; }

.glass-card {
  background: rgba(255, 255, 255, 0.92); backdrop-filter: blur(16px);
  border: 1px solid rgba(255, 255, 255, 0.95); border-radius: 18px;
  padding: 1.05rem 1.2rem; box-shadow: 0 8px 26px rgba(15, 23, 42, 0.06);
}

.badge-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-bottom: 0.55rem; }
.status-pill {
  padding: 0.25rem 0.7rem; border-radius: 999px; font-size: 0.74rem; font-weight: 800;
  background: #dcfce7; color: #15803d;
}
.status-pill.done { background: #dbeafe; color: #1d4ed8; }
.status-pill.canc { background: #ffe4e6; color: #be123c; }
.live-tag {
  padding: 0.25rem 0.65rem; border-radius: 999px; font-size: 0.72rem; font-weight: 800;
  background: #ecfdf5; color: #059669;
}
.shared-pill {
  padding: 0.25rem 0.7rem; border-radius: 999px; font-size: 0.74rem; font-weight: 800;
  background: #ede9fe; color: #6d28d9;
}

.route-title { margin: 0; font-size: 1.18rem; font-weight: 800; color: #0f172a; line-height: 1.35; }
.route-title .arrow { color: #64748b; margin: 0 0.25rem; }
.ride-id { font-size: 0.78rem; color: #64748b; margin-top: 0.2rem; font-weight: 600; }

.prog-wrap { margin-top: 0.9rem; padding: 0.8rem; border-radius: 14px; background: #f8fafc; border: 1px solid #e2e8f0; }
.prog-label { font-size: 0.72rem; font-weight: 800; color: #475569; letter-spacing: 0.03em; margin-bottom: 0.55rem; }
.prog-steps { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.5rem; }
@media (max-width: 720px) { .prog-steps { grid-template-columns: 1fr 1fr; } }
.step {
  text-align: center; padding: 0.55rem 0.5rem; border-radius: 12px;
  font-size: 0.78rem; font-weight: 800; background: #e2e8f0; color: #64748b;
}
.step.done { background: #dcfce7; color: #15803d; }
.step.active { background: #facc15; color: #0f172a; box-shadow: 0 4px 12px rgba(250, 204, 21, 0.35); }

.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 0.9rem; }
@media (max-width: 760px) { .two-col { grid-template-columns: 1fr; } }

.sec-title { font-size: 0.75rem; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 0.03em; margin-bottom: 0.7rem; }

.person-row { display: flex; align-items: center; gap: 0.7rem; padding: 0.55rem 0; border-bottom: 1px solid #f1f5f9; }
.person-row:last-child { border-bottom: none; }
.person-row.leg-done { opacity: 0.88; }
.avatar {
  width: 38px; height: 38px; border-radius: 50%; flex-shrink: 0; display: grid; place-items: center;
  font-weight: 800; font-size: 0.85rem; color: #fff; background: linear-gradient(145deg, #22c55e, #16a34a);
}
.avatar.drv-av { background: linear-gradient(145deg, #3b82f6, #1d4ed8); }
.p-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.p-info strong { font-size: 0.9rem; color: #0f172a; }
.you-tag { font-size: 0.75rem; color: #059669; font-weight: 800; }
.p-info small { font-size: 0.76rem; color: #64748b; }
.leg-route { font-size: 0.72rem; color: #475569; }
.p-right { display: flex; flex-direction: column; align-items: flex-end; gap: 0.35rem; flex-shrink: 0; }
.role-badge { padding: 0.22rem 0.6rem; border-radius: 999px; font-size: 0.72rem; font-weight: 800; background: #dcfce7; color: #15803d; }
.role-badge.drv { background: #dbeafe; color: #1d4ed8; }
.btn-leg-done {
  padding: 0.28rem 0.65rem; border-radius: 999px; border: none;
  background: #0d9f6e; color: #fff; font-size: 0.7rem; font-weight: 800; cursor: pointer;
}
.btn-leg-done:hover:not(:disabled) { background: #047857; }
.btn-leg-done:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-pay-chip {
  padding: 0.24rem 0.6rem; border-radius: 999px; background: #ecfdf5;
  border: 1px solid #86efac; color: #047857; font-size: 0.68rem; font-weight: 800; text-decoration: none;
}

.kv {
  display: flex; justify-content: space-between; align-items: baseline; gap: 0.75rem;
  padding: 0.42rem 0; border-bottom: 1px solid #f1f5f9; font-size: 0.84rem;
}
.kv:last-child { border-bottom: none; }
.kv span { color: #64748b; font-weight: 600; flex-shrink: 0; }
.kv strong { color: #0f172a; font-weight: 800; text-align: right; }

.driver-controls { display: flex; flex-wrap: wrap; gap: 0.6rem; margin-bottom: 0.75rem; }

.action-btns { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: center; }
.btn-soft {
  display: inline-flex; align-items: center; justify-content: center; min-height: 40px; padding: 0 1.05rem;
  border-radius: 999px; background: #f8fafc; border: 1px solid #e2e8f0; color: #0f172a;
  font-size: 0.82rem; font-weight: 800; text-decoration: none; cursor: pointer;
}
.btn-soft:hover:not(:disabled) { background: #f1f5f9; }
.btn-green, .btn-green-sm {
  display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; border: none;
  background: linear-gradient(145deg, #4ade80, #16a34a); color: #fff; font-weight: 800;
  text-decoration: none; cursor: pointer; box-shadow: 0 6px 16px rgba(22, 163, 74, 0.3);
}
.btn-green { min-height: 40px; padding: 0 1.15rem; font-size: 0.82rem; }
.btn-green-sm { min-height: 36px; padding: 0 0.9rem; font-size: 0.76rem; }
.btn-green:disabled, .btn-soft:disabled, .btn-sos:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-sos {
  display: inline-flex; align-items: center; justify-content: center; min-height: 40px; padding: 0 1.15rem;
  border-radius: 999px; border: none; background: #e11d48; color: #fff; font-size: 0.82rem; font-weight: 800;
  cursor: pointer; box-shadow: 0 6px 16px rgba(225, 29, 72, 0.28); transition: transform 0.15s ease;
}
.btn-sos:hover:not(:disabled) { background: #be123c; }
.btn-sos.ringing { animation: sosPulse 0.8s infinite alternate; }
@keyframes sosPulse {
  from { box-shadow: 0 0 0 0 rgba(225, 29, 72, 0.65); }
  to { box-shadow: 0 0 0 10px rgba(225, 29, 72, 0); }
}

.dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; flex-shrink: 0; margin-top: 4px; }
.dot.g { background: #16a34a; }
.dot.d { background: #e11d48; }
.dot.drv { background: #16a34a; border: 1.5px solid #065f46; }
.dot.pax { background: #3b82f6; }
.line-blue { display: inline-block; width: 16px; height: 3px; border-radius: 2px; background: #2563eb; }
.line-dotted { display: inline-block; width: 16px; height: 0; border-top: 3px dotted #16a34a; }

.banner { padding: 0.55rem 0.8rem; border-radius: 12px; font-size: 0.8rem; font-weight: 700; margin-bottom: 0.65rem; }
.banner.ok { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
.banner.err { background: #fff1f2; color: #be123c; border: 1px solid #fecdd3; }
.banner.sos-alert {
  display: flex; align-items: center; justify-content: space-between; gap: 0.6rem;
  background: #ffe4e6; color: #9f1239; border: 1.5px solid #fb7185; font-weight: 800;
}
.sos-dismiss {
  background: #be123c; color: #fff; border: none; border-radius: 999px;
  padding: 0.25rem 0.65rem; font-size: 0.72rem; font-weight: 800; cursor: pointer;
}
.muted { color: #64748b; font-size: 0.84rem; }
.err { color: #be123c; font-size: 0.84rem; font-weight: 700; }

.sos-modal-backdrop {
  position: fixed; inset: 0; z-index: 2000;
  background: rgba(15, 23, 42, 0.58); backdrop-filter: blur(4px);
  display: grid; place-items: center; padding: 1rem;
}
.sos-modal-card {
  width: 100%; max-width: 480px; background: #ffffff;
  border-radius: 20px; border: 2px solid #fda4af;
  padding: 1.15rem 1.25rem; box-shadow: 0 24px 48px rgba(15, 23, 42, 0.25);
  display: flex; flex-direction: column; gap: 0.75rem;
}
.sos-modal-head { display: flex; justify-content: space-between; align-items: center; }
.sos-modal-head h3 { margin: 0; font-size: 1.08rem; font-weight: 900; color: #be123c; }
.sos-close {
  border: none; background: #f1f5f9; border-radius: 999px; width: 30px; height: 30px;
  font-weight: 800; cursor: pointer;
}
.sos-modal-sub { margin: 0; font-size: 0.8rem; color: #475569; line-height: 1.4; }
.sos-presets { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.preset-chip {
  padding: 0.35rem 0.7rem; border-radius: 999px; font-size: 0.74rem; font-weight: 700;
  border: 1px solid #fecdd3; background: #fff1f2; color: #9f1239; cursor: pointer;
}
.preset-chip.selected { background: #e11d48; color: #fff; border-color: #e11d48; }
.sos-field { display: flex; flex-direction: column; gap: 0.3rem; }
.sos-field span { font-size: 0.78rem; font-weight: 800; color: #0f172a; }
.sos-field textarea {
  width: 100%; border-radius: 12px; border: 1.5px solid #cbd5e1;
  padding: 0.6rem 0.75rem; font-family: inherit; font-size: 0.84rem; resize: vertical;
}
.sos-field textarea:focus { outline: none; border-color: #e11d48; }
.sos-modal-actions { display: flex; justify-content: flex-end; gap: 0.55rem; margin-top: 0.2rem; }
  `]
})
export class RideLifecycleListComponent implements OnInit, OnDestroy, AfterViewInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private signalR = inject(SignalRService);
  private locState = inject(LocationStateService);
  private sound = inject(SoundService);
  private zone = inject(NgZone);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  readonly String = String;

  @ViewChild('mapEl') mapEl!: ElementRef<HTMLDivElement>;
  @ViewChild('shell') shellEl!: ElementRef<HTMLDivElement>;

  selectedMode = signal(false);
  listFilter = signal<'active' | 'all' | 'previous'>('active');
  myRoutes = signal<any[]>([]);

  rideId = '';
  allRides = signal<any[]>([]);
  ride = signal<any | null>(null);
  loading = signal(true);
  actionBusy = signal(false);
  sosBusy = signal(false);
  sosActive = signal(false);
  sosBanner = signal('');
  msg = signal('');
  err = signal('');

  showSosModal = signal(false);
  sosReason = signal('');
  sosModalError = signal('');
  readonly sosPresets = [
    'Driver deviated from route',
    'Unsafe / reckless driving',
    'Harassment or inappropriate behavior',
    'Vehicle breakdown / accident',
    'Medical emergency'
  ];

  mapProvider = signal<'google' | 'leaflet'>('leaflet');
  liveSharing = signal(false);
  myLat = signal<number | null>(this.locState.lat());
  myLng = signal<number | null>(this.locState.lng());
  peerLat = signal<number | null>(null);
  peerLng = signal<number | null>(null);
  totalRouteKm = signal<number>(0);

  private gMap: any = null;
  private gMarkers: any[] = [];
  private gPolyline: any = null;
  private gDottedLine: any = null;
  private gInfoWindow: any = null;

  private lMap: any = null;
  private lLayer: any = null;

  private routeCoords: [number, number][] = [];
  private pushTimer: ReturnType<typeof setInterval> | null = null;
  private pollRideTimer: ReturnType<typeof setInterval> | null = null;
  private resizeObs: ResizeObserver | null = null;
  private subs: Subscription[] = [];
  private hasFittedBounds = false;

  activeCorridor = computed(() => {
    const list = this.myRoutes();
    if (!list.length) return null;
    return list.find((r: any) => (r.isDriverRoute || r.routeType === 'Driver') && r.isActive !== false)
      || list.find((r: any) => r.isActive !== false)
      || list[0];
  });

  activeCount = computed(() => this.allRides().filter(r => !this.isRideClosed(r)).length);
  previousCount = computed(() => this.allRides().filter(r => this.isRideClosed(r)).length);

  filteredRides = computed(() => {
    const list = this.allRides();
    const f = this.listFilter();
    if (f === 'active') return list.filter(r => !this.isRideClosed(r));
    if (f === 'previous') return list.filter(r => this.isRideClosed(r));
    return list;
  });

  driverPassengerKm = computed(() => {
    const { drvLat, drvLng, paxLat, paxLng } = this.resolvedLivePositions();
    if (drvLat == null || drvLng == null || paxLat == null || paxLng == null) return null;
    return +this.haversineKm([drvLat, drvLng], [paxLat, paxLng]).toFixed(2);
  });

  remainingKm = computed(() => {
    const total = this.totalRouteKm();
    if (total <= 0) return 0;
    const { dstLat, dstLng } = this.resolvedEndpoints();
    if (dstLat == null || dstLng == null) return total;

    const { drvLat, drvLng } = this.resolvedLivePositions();
    if (drvLat == null || drvLng == null) return total;

    const rem = this.haversineKm([drvLat, drvLng], [dstLat, dstLng]);
    return +Math.min(total, Math.max(0, rem)).toFixed(2);
  });

  coveredKm = computed(() => {
    const total = this.totalRouteKm();
    const rem = this.remainingKm();
    return +Math.max(0, total - rem).toFixed(2);
  });

  etaMinutes = computed(() => {
    const rem = this.driverPassengerKm() ?? this.remainingKm();
    if (rem <= 0) return null;
    return Math.max(1, Math.round((rem / 28) * 60));
  });

  ngOnInit(): void {
    this.loadMyRoutes();
    this.loadAllRides();

    this.subs.push(
      this.route.paramMap.subscribe(params => {
        const paramId = params.get('id') || this.route.snapshot.queryParamMap.get('rideId') || '';
        if (paramId) {
          this.cleanupMapAndTracking();
          this.peerLat.set(null);
          this.peerLng.set(null);
          this.hasFittedBounds = false;
          this.rideId = String(paramId);
          this.selectedMode.set(true);
          this.loading.set(true);
          this.loadRide();
        } else {
          this.cleanupMapAndTracking();
          this.rideId = '';
          this.ride.set(null);
          this.selectedMode.set(false);
        }
      })
    );
  }

  ngAfterViewInit(): void {
    if (this.selectedMode()) {
      setTimeout(() => void this.initMap(), 120);
    }
  }

  ngOnDestroy(): void {
    this.cleanupMapAndTracking();
    this.subs.forEach(s => s.unsubscribe());
  }

  private cleanupMapAndTracking(): void {
    if (this.pushTimer) {
      clearInterval(this.pushTimer);
      this.pushTimer = null;
    }
    if (this.pollRideTimer) {
      clearInterval(this.pollRideTimer);
      this.pollRideTimer = null;
    }
    if (this.rideId) {
      void this.signalR.leaveRide(this.rideId).catch(() => {});
    }
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    if (this.lMap) {
      try { this.lMap.remove(); } catch { /* */ }
      this.lMap = null;
    }
    this.gMap = null;
    this.gMarkers = [];
    this.gPolyline = null;
    this.gDottedLine = null;
    this.liveSharing.set(false);
  }

  openRideDetail(item: any): void {
    const id = String(item?.id || '');
    if (!id) return;
    this.msg.set('');
    this.err.set('');
    this.sosBanner.set('');
    void this.router.navigate(['/app/rides/lifecycle', id]);
  }

  backToList(): void {
    this.cleanupMapAndTracking();
    this.rideId = '';
    this.ride.set(null);
    this.selectedMode.set(false);
    this.msg.set('');
    this.err.set('');
    this.sosBanner.set('');
    this.loadAllRides();
    void this.router.navigate(['/app/rides/lifecycle']);
  }

  switchRide(newId: string): void {
    if (!newId || newId === this.rideId) return;
    this.cleanupMapAndTracking();
    this.peerLat.set(null);
    this.peerLng.set(null);
    void this.router.navigate(['/app/rides/lifecycle', newId]);
  }

  openSosModal(): void {
    this.sosReason.set('');
    this.sosModalError.set('');
    this.showSosModal.set(true);
  }

  closeSosModal(): void {
    if (this.sosBusy()) return;
    this.showSosModal.set(false);
    this.sosModalError.set('');
  }

  submitSosWithReason(): void {
    const reasonText = this.sosReason().trim();
    if (!reasonText) {
      this.sosModalError.set('Please select or write a reason for triggering SOS.');
      return;
    }
    if (this.sosBusy()) return;

    this.sosBusy.set(true);
    this.sosModalError.set('');
    this.sosActive.set(true);
    this.playSosAlarmSound();

    const lat = this.myLat() ?? this.locState.lat() ?? 33.6844;
    const lng = this.myLng() ?? this.locState.lng() ?? 73.0479;
    const roleLabel = this.isDriver() ? 'Driver' : 'Passenger';

    const payload = {
      rideId: this.rideId,
      latitude: lat,
      longitude: lng,
      note: reasonText
    };

    this.http.post<any>(`${this.api}/safety/sos`, payload).subscribe({
      next: () => {
        this.sosBusy.set(false);
        this.showSosModal.set(false);
        this.sosBanner.set(`SOS Emergency Alert sent by ${roleLabel} ("${reasonText}")! Admin & ride participants notified.`);
        setTimeout(() => this.sosActive.set(false), 6000);
      },
      error: (e) => {
        this.sosBusy.set(false);
        this.sosActive.set(false);
        this.sosModalError.set(e?.error?.message || 'Failed to send SOS alert. Please try again.');
      }
    });
  }

  private playSosAlarmSound(): void {
    try {
      const snd: any = this.sound;
      if (typeof snd.playSos === 'function') {
        snd.playSos();
      } else if (typeof snd.play === 'function') {
        snd.play('sos');
      }
    } catch { }

    try {
      const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const freqs = [880, 1180, 880, 1180, 880, 1180];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, now + idx * 0.16);
        gain.gain.setValueAtTime(0.18, now + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.001, now + (idx + 1) * 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.16);
        osc.stop(now + (idx + 1) * 0.16);
      });
    } catch { }
  }

  private loadMyRoutes(): void {
    this.http.get<any>(`${this.api}/routes/my`).subscribe({
      next: (res) => {
        const d = res?.data ?? res;
        const list = Array.isArray(d) ? d : d?.items ?? [];
        this.myRoutes.set(list);
      },
      error: () => {}
    });
  }

  private loadAllRides(): void {
    this.http.get<any>(`${this.api}/rides/my`).subscribe({
      next: (res) => {
        const d = res?.data ?? res;
        const list = Array.isArray(d) ? d : d?.items ?? d?.rides ?? [];
        this.allRides.set(list);
        if (!this.selectedMode()) {
          this.loading.set(false);
          if (this.activeCount() === 0 && list.length > 0) {
            this.listFilter.set('all');
          }
        }
      },
      error: () => {
        if (!this.selectedMode()) {
          this.loading.set(false);
          this.err.set('Unable to load your rides.');
        }
      }
    });
  }

  isRideCompleted(item: any): boolean {
    return /complete|done/i.test(String(item?.status || ''));
  }

  isRideCancelled(item: any): boolean {
    return /cancel|declin|expir/i.test(String(item?.status || ''));
  }

  isRideClosed(item: any): boolean {
    return this.isRideCompleted(item) || this.isRideCancelled(item);
  }

  isItemShared(item: any): boolean {
    const parts: any[] = item?.participants || item?.Participants || [];
    const paxCount = parts.filter(p => /passenger/i.test(String(p.role ?? p.Role))).length;
    return !!(item?.isSharedTrip || paxCount > 1);
  }

  itemPassengerCount(item: any): number {
    const parts: any[] = item?.participants || item?.Participants || [];
    return parts.filter(p => /passenger/i.test(String(p.role ?? p.Role))).length || 1;
  }

  formatStatus(status: any): string {
    const raw = String(status || 'Scheduled');
    return raw.replace(/([a-z])([A-Z])/g, '$1 $2');
  }

  peerDisplayName(item: any): string {
    const parts: any[] = item?.participants || item?.Participants || [];
    if (this.isDriver()) {
      const paxList = parts
        .filter(p => /passenger/i.test(String(p.role ?? p.Role)))
        .map(p => (p.fullName || p.FullName || p.name || '').trim())
        .filter(Boolean);
      if (paxList.length) return paxList.join(', ');
      return item.passengerName || 'Commuter';
    }
    const drv = parts.find(p => /driver/i.test(String(p.role ?? p.Role)));
    if (drv) {
      return (drv.fullName || drv.FullName || drv.name || '').trim() || 'Assigned Driver';
    }
    return item.driverName || 'Assigned Driver';
  }

  itemFare(item: any): string {
    const f = Number(item?.fareAmount ?? item?.agreedFare ?? item?.fare ?? item?.estimatedFare ?? 0);
    return f > 0 ? `Rs. ${Math.round(f)}` : 'Rs. 180';
  }

  formatRideDate(item: any): string {
    const dt = item?.scheduledDepartureTime || item?.scheduledTime || item?.departureTime || item?.rideDate || item?.createdAt || item?.createdAtUtc;
    if (!dt) return 'Daily Commute';
    const parsed = new Date(dt);
    if (Number.isNaN(parsed.getTime())) return 'Daily Commute';
    return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  isDriver(): boolean {
    const r = this.ride();
    const myId = String(this.myUserId() || '').toLowerCase();
    const parts: any[] = r?.participants || r?.Participants || [];
    if (myId && parts.length) {
      const mine = parts.find(p => String(p.userId ?? p.UserId).toLowerCase() === myId);
      if (mine) {
        return /driver|1/i.test(String(mine.role ?? mine.Role));
      }
    }
    const a: any = this.auth;
    const roles: string[] = a.roles?.() ?? a.currentUser?.()?.roles ?? a.user?.()?.roles ?? [];
    return Array.isArray(roles) && roles.some(x => /driver|admin/i.test(String(x)));
  }

  private myUserId(): string | null {
    const a: any = this.auth;
    const u = a.currentUser?.() ?? a.user?.() ?? a.getUser?.();
    return u?.id || u?.userId || null;
  }

  private myFullName(): string {
    const a: any = this.auth;
    const u = a.currentUser?.() ?? a.user?.() ?? a.getUser?.();
    return `${u?.firstName || ''} ${u?.lastName || ''}`.trim() || 'You';
  }

  shortId(): string {
    return this.rideId ? this.rideId.slice(0, 10) : '';
  }

  sourceAddress(): string {
    const r = this.ride();
    return r?.sourceAddress || r?.route?.sourceAddress || r?.pickupAddress || 'Pickup Location';
  }

  destAddress(): string {
    const r = this.ride();
    return r?.destinationAddress || r?.route?.destinationAddress || r?.dropoffAddress || 'Drop-off Location';
  }

  statusLabel(): string {
    const raw = String(this.ride()?.status || 'Scheduled');
    return raw.replace(/([a-z])([A-Z])/g, '$1 $2');
  }

  isMatchedOnly(): boolean {
    return /^matched$/i.test(String(this.ride()?.status || ''));
  }

  stepIndex(): number {
    const st = String(this.ride()?.status || '').toLowerCase();
    if (/complete|done/.test(st)) return 4;
    if (/progress|start|ongoing/.test(st)) return 3;
    if (/arrived/.test(st)) return 2;
    return 1;
  }

  isCompleted(): boolean {
    return /complete|done/i.test(String(this.ride()?.status || ''));
  }

  isCancelled(): boolean {
    return /cancel/i.test(String(this.ride()?.status || ''));
  }

  canCancelRide(): boolean {
    const st = String(this.ride()?.status || '').toLowerCase();
    return !['inprogress', 'completed', 'cancelled', 'canceled'].includes(st);
  }

  isSharedTrip(): boolean {
    return !!(this.ride()?.isSharedTrip || this.passengerParticipants().length > 1);
  }

  passengerParticipants() {
    return this.participants().filter(p => p.role === 'Passenger');
  }

  activePassengerCount(): number {
    return this.passengerParticipants().filter(p => !p.legCompleted).length;
  }

  vehicleText(): string {
    const r = this.ride();
    if (r?.vehicleInfo) return r.vehicleInfo;
    const v = r?.vehicle || r?.driverVehicle;
    if (!v) return r?.vehicleModel || 'Assigned Vehicle';
    return `${v.make || ''} ${v.model || ''} ${v.year || ''}`.trim();
  }

  totalFareNumeric(): number {
    const r = this.ride();
    const apiFare = Number(r?.fareAmount ?? r?.agreedFare ?? r?.fare ?? r?.estimatedFare ?? 0);
    if (apiFare > 0) return Math.round(apiFare);

    const km = this.totalRouteKm() > 0 ? this.totalRouteKm() : 8;
    const solo = Math.max(100, Math.round(50 + km * 18));
    const paxCount = Math.max(1, this.passengerParticipants().length);
    return paxCount > 1 ? Math.round(solo * 0.65 * paxCount) : solo;
  }

  perPassengerFare(): number {
    const total = this.totalFareNumeric();
    const paxCount = Math.max(1, this.passengerParticipants().length);
    return Math.round(total / paxCount);
  }

  fareText(): string {
    const total = this.totalFareNumeric();
    return `Rs. ${total}`;
  }

  initials(name: string): string {
    return String(name || 'U')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map(s => s[0].toUpperCase())
      .join('');
  }

  participants(): {
    id: string;
    name: string;
    role: 'Driver' | 'Passenger';
    isYou: boolean;
    confirmed: boolean;
    legCompleted: boolean;
    pickupAddress?: string;
    destinationAddress?: string;
  }[] {
    const r = this.ride();
    if (!r) return [];
    const myId = String(this.myUserId() || '').toLowerCase();
    const apiParts: any[] = r.participants || r.Participants || [];

    if (apiParts.length > 0) {
      const sorted = [...apiParts].sort((a, b) => {
        const aDrv = /driver|1/i.test(String(a.role ?? a.Role)) ? 0 : 1;
        const bDrv = /driver|1/i.test(String(b.role ?? b.Role)) ? 0 : 1;
        return aDrv - bDrv;
      });

      return sorted.map(p => {
        const pid = String(p.userId ?? p.UserId ?? '');
        const isDrv = /driver|1/i.test(String(p.role ?? p.Role));
        const name = (p.fullName || p.FullName || p.name || '').trim()
          || [p.firstName, p.lastName].filter(Boolean).join(' ').trim()
          || (isDrv ? 'Driver' : 'Passenger');
        const legStatus = String(p.status ?? p.Status ?? 'Active').toLowerCase();

        return {
          id: pid,
          name,
          role: isDrv ? 'Driver' : 'Passenger',
          isYou: !!myId && pid.toLowerCase() === myId,
          confirmed: !!(p.hasConfirmed ?? p.HasConfirmed),
          legCompleted: legStatus === 'completed',
          pickupAddress: p.pickupAddress || p.PickupAddress || undefined,
          destinationAddress: p.destinationAddress || p.DestinationAddress || undefined
        };
      });
    }

    return [];
  }

  private numOrNull(v: any): number | null {
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) && n !== 0 ? n : null;
  }

  private resolvedEndpoints(): {
    srcLat: number | null; srcLng: number | null;
    dstLat: number | null; dstLng: number | null;
  } {
    const r = this.ride();
    if (!r) return { srcLat: null, srcLng: null, dstLat: null, dstLng: null };

    const srcLat = this.numOrNull(r.sourceLatitude ?? r.pickupLatitude ?? r.route?.sourceLatitude);
    const srcLng = this.numOrNull(r.sourceLongitude ?? r.pickupLongitude ?? r.route?.sourceLongitude);
    const dstLat = this.numOrNull(r.destinationLatitude ?? r.dropoffLatitude ?? r.route?.destinationLatitude);
    const dstLng = this.numOrNull(r.destinationLongitude ?? r.dropoffLongitude ?? r.route?.destinationLongitude);

    return { srcLat, srcLng, dstLat, dstLng };
  }

  private resolvedLivePositions(): {
    drvLat: number | null; drvLng: number | null;
    paxLat: number | null; paxLng: number | null;
  } {
    const r = this.ride();
    const { srcLat, srcLng } = this.resolvedEndpoints();

    const apiDrvLat = this.numOrNull(r?.driverLatitude ?? r?.driverCurrentLatitude ?? r?.driver?.latitude);
    const apiDrvLng = this.numOrNull(r?.driverLongitude ?? r?.driverCurrentLongitude ?? r?.driver?.longitude);
    const apiPaxLat = this.numOrNull(r?.passengerLatitude ?? r?.passengerCurrentLatitude ?? srcLat);
    const apiPaxLng = this.numOrNull(r?.passengerLongitude ?? r?.passengerCurrentLongitude ?? srcLng);

    if (this.isDriver()) {
      const drvLat = this.myLat() ?? apiDrvLat ?? srcLat;
      const drvLng = this.myLng() ?? apiDrvLng ?? srcLng;
      const paxLat = this.peerLat() ?? apiPaxLat;
      const paxLng = this.peerLng() ?? apiPaxLng;
      return { drvLat, drvLng, paxLat, paxLng };
    } else {
      const paxLat = this.myLat() ?? apiPaxLat;
      const paxLng = this.myLng() ?? apiPaxLng;
      const drvLat = this.peerLat() ?? apiDrvLat;
      const drvLng = this.peerLng() ?? apiDrvLng;
      return { drvLat, drvLng, paxLat, paxLng };
    }
  }

  loadRide(): void {
    if (!this.rideId) {
      this.loading.set(false);
      this.err.set('Missing ride ID');
      return;
    }

    this.http.get<any>(`${this.api}/rides/${this.rideId}`).subscribe({
      next: (res) => {
        const data = res?.data ?? res;
        this.ride.set(data);
        this.loading.set(false);
        setTimeout(() => {
          void this.initMap();
          void this.drawDirectionsOnMap();
          void this.connectRealtimeMovement();
        }, 120);
      },
      error: (e) => {
        this.loading.set(false);
        this.err.set(e.error?.message || 'Unable to load ride details.');
      }
    });
  }

  confirmRide(): void {
    this.postLifecycleAction('confirm', {}, 'Ride confirmed', 'rideConfirm');
  }

  async markArrived(): Promise<void> {
    this.actionBusy.set(true);
    this.err.set('');
    this.msg.set('');

    try {
      let currentStatus = String(this.ride()?.status || '').toLowerCase();

      if (currentStatus === 'matched' || currentStatus === 'scheduled') {
        const confirmRes: any = await firstValueFrom(
          this.http.post(`${this.api}/rides/${this.rideId}/confirm`, {})
        );
        const updatedAfterConfirm = confirmRes?.data ?? confirmRes;
        if (updatedAfterConfirm?.status) {
          this.ride.set(updatedAfterConfirm);
          currentStatus = String(updatedAfterConfirm.status).toLowerCase();
        }

        if (currentStatus === 'matched' || currentStatus === 'scheduled') {
          this.actionBusy.set(false);
          this.err.set('Waiting for passenger to confirm the ride first.');
          return;
        }
      }

      if (currentStatus === 'confirmed') {
        try {
          const arrRes: any = await firstValueFrom(
            this.http.post(`${this.api}/rides/${this.rideId}/driver-arriving`, {})
          );
          const updatedArr = arrRes?.data ?? arrRes;
          if (updatedArr?.status) {
            this.ride.set(updatedArr);
            currentStatus = String(updatedArr.status).toLowerCase();
          }
        } catch { }
      }

      await firstValueFrom(this.http.post(`${this.api}/rides/${this.rideId}/driver-arrived`, {}));

      this.actionBusy.set(false);
      this.sound.play('driverArrived');
      this.msg.set('Marked as Driver Arrived');
      this.loadRide();
    } catch (e: any) {
      this.actionBusy.set(false);
      this.err.set(this.extractErr(e));
    }
  }

  startRide(): void {
    this.postLifecycleAction('start', {}, 'Trip started', 'rideStart');
  }

  completePassengerLeg(passengerUserId: string, passengerName: string): void {
    this.postLifecycleAction(
      'complete-passenger',
      { passengerUserId },
      `${passengerName} dropped off & shared fare settled!`,
      'rideConfirm'
    );
  }

  completeRide(): void {
    this.postLifecycleAction('complete', {}, 'Trip completed & fare settled!', 'rideConfirm');
  }

  cancelRide(): void {
    if (!this.canCancelRide()) {
      this.err.set('Ride cannot be cancelled once it has started.');
      return;
    }
    this.postLifecycleAction('cancel', { reason: null }, 'Ride cancelled', 'rideCancel');
  }

  private postLifecycleAction(
    endpoint: string,
    body: any,
    successMsg: string,
    soundName?: 'rideConfirm' | 'driverArrived' | 'rideStart' | 'rideCancel'
  ): void {
    this.actionBusy.set(true);
    this.err.set('');
    this.msg.set('');

    this.http.post<any>(`${this.api}/rides/${this.rideId}/${endpoint}`, body).subscribe({
      next: (res) => {
        this.actionBusy.set(false);
        if (soundName) this.sound.play(soundName);
        this.msg.set(res?.message || successMsg);
        if (res?.data) {
          this.ride.set(res.data);
        }
        this.loadRide();
      },
      error: (e) => {
        this.actionBusy.set(false);
        this.err.set(this.extractErr(e));
      }
    });
  }

  private extractErr(e: any): string {
    const err = e?.error;
    if (typeof err === 'string' && err.trim()) return err;
    if (err?.errors) {
      return Object.values(err.errors).flat().join(' | ');
    }
    return err?.message || err?.title || `Action failed (${e?.status || 'Network Error'})`;
  }

  private async connectRealtimeMovement(): Promise<void> {
    if (!this.rideId) return;

    try {
      await this.signalR.connect();
      await this.signalR.joinRide(this.rideId);

      this.subs.push(
        this.signalR.location$.subscribe((e: any) => {
          if (String(e.rideId) !== String(this.rideId)) return;
          const myId = this.myUserId();
          if (myId && String(e.userId) === String(myId)) return;
          this.peerLat.set(Number(e.latitude));
          this.peerLng.set(Number(e.longitude));
          this.redraw();
        })
      );
    } catch { }

    if (!this.isCompleted() && !this.isCancelled()) {
      const savedLat = this.locState.lat();
      const savedLng = this.locState.lng();
      if (savedLat != null && savedLng != null) {
        this.myLat.set(savedLat);
        this.myLng.set(savedLng);
        this.liveSharing.set(true);
        this.redraw();
        void this.pushMyGps();
      }

      if (this.locState.permissionGranted() || savedLat != null) {
        this.liveSharing.set(true);
        this.locState.ensureBackgroundTracking((la, ln) => {
          this.zone.run(() => {
            this.myLat.set(la);
            this.myLng.set(ln);
            this.redraw();
            void this.pushMyGps();
          });
        });
      } else if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            this.zone.run(() => {
              const la = +Number(pos.coords.latitude).toFixed(6);
              const ln = +Number(pos.coords.longitude).toFixed(6);
              this.locState.savePosition(la, ln);
              this.myLat.set(la);
              this.myLng.set(ln);
              this.liveSharing.set(true);
              this.redraw();
              void this.pushMyGps();
              this.locState.ensureBackgroundTracking((nLa, nLn) => {
                this.zone.run(() => {
                  this.myLat.set(nLa);
                  this.myLng.set(nLn);
                  this.redraw();
                  void this.pushMyGps();
                });
              });
            });
          },
          () => { this.redraw(); },
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 10000 }
        );
      }

      this.pushTimer = setInterval(() => void this.pushMyGps(), 4000);
      this.pollRideTimer = setInterval(() => {
        if (!this.selectedMode() || !this.rideId) return;
        this.http.get<any>(`${this.api}/rides/${this.rideId}`).subscribe({
          next: (res) => {
            const data = res?.data ?? res;
            if (data) {
              this.ride.set(data);
              if (!this.routeCoords.length) void this.drawDirectionsOnMap();
              this.redraw();
            }
          },
          error: () => {}
        });
      }, 6000);
    }
  }

  private async pushMyGps(): Promise<void> {
    const la = this.myLat(), ln = this.myLng();
    if (!this.rideId || la == null || ln == null) return;
    try { await this.signalR.sendLocation(this.rideId, la, ln, 20); } catch { }
  }

  private getGoogleApiKey(): string {
    const env: any = environment;
    return String(env.googleMapsApiKey || env.googleMapsKey || env.mapsApiKey || '').trim();
  }

  private loadGoogleMapsScript(apiKey: string): Promise<boolean> {
    return new Promise((resolve) => {
      if (typeof google !== 'undefined' && google?.maps?.Map) { resolve(true); return; }
      if (!apiKey) { resolve(false); return; }
      const existing = document.getElementById('rs-gmaps-sdk');
      if (existing) {
        setTimeout(() => resolve(typeof google !== 'undefined' && !!google?.maps?.Map), 1500);
        return;
      }
      const script = document.createElement('script');
      script.id = 'rs-gmaps-sdk';
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places`;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve(typeof google !== 'undefined' && !!google?.maps?.Map);
      script.onerror = () => resolve(false);
      document.head.appendChild(script);
    });
  }

  private async initMap(): Promise<void> {
    if (!this.mapEl?.nativeElement || this.gMap || this.lMap) return;
    const savedCenter = this.locState.mapCenter();
    const savedZoom = this.locState.mapZoom();

    const ok = await this.loadGoogleMapsScript(this.getGoogleApiKey());
    if (ok) {
      this.zone.runOutsideAngular(() => {
        this.gMap = new google.maps.Map(this.mapEl.nativeElement, {
          center: { lat: savedCenter[0], lng: savedCenter[1] },
          zoom: savedZoom,
          gestureHandling: 'greedy',
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true
        });
        this.gInfoWindow = new google.maps.InfoWindow();
        this.gMap.addListener('idle', () => {
          const c = this.gMap.getCenter();
          if (c) this.locState.saveMapView(c.lat(), c.lng(), this.gMap.getZoom());
        });
        this.mapProvider.set('google');
        this.bindResize();
        this.redraw();
      });
    } else if (typeof L !== 'undefined') {
      this.zone.runOutsideAngular(() => {
        this.lMap = L.map(this.mapEl.nativeElement, { center: savedCenter, zoom: savedZoom, scrollWheelZoom: true });
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(this.lMap);
        this.lLayer = L.layerGroup().addTo(this.lMap);
        this.lMap.on('moveend', () => {
          const c = this.lMap.getCenter();
          this.locState.saveMapView(c.lat, c.lng, this.lMap.getZoom());
        });
        this.mapProvider.set('leaflet');
        this.bindResize();
        this.redraw();
      });
    }
  }

  private bindResize(): void {
    const shell = this.shellEl?.nativeElement;
    if (shell && typeof ResizeObserver !== 'undefined' && !this.resizeObs) {
      this.resizeObs = new ResizeObserver(() => {
        if (this.mapProvider() === 'google' && this.gMap) {
          try { google.maps.event.trigger(this.gMap, 'resize'); } catch { }
        } else if (this.lMap) {
          try { this.lMap.invalidateSize(); } catch { }
        }
      });
      this.resizeObs.observe(shell);
    }
  }

  private haversineKm(a: [number, number], b: [number, number]): number {
    const R = 6371;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(b[0] - a[0]);
    const dLng = toRad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  private async drawDirectionsOnMap(): Promise<void> {
    const { srcLat, srcLng, dstLat, dstLng } = this.resolvedEndpoints();
    if (srcLat == null || srcLng == null || dstLat == null || dstLng == null) {
      this.redraw();
      return;
    }

    const endpoints = [
      `https://router.project-osrm.org/route/v1/driving/${srcLng},${srcLat};${dstLng},${dstLat}?overview=full&geometries=geojson`,
      `https://routing.openstreetmap.de/routed-car/route/v1/driving/${srcLng},${srcLat};${dstLng},${dstLat}?overview=full&geometries=geojson`
    ];

    for (const url of endpoints) {
      try {
        const resp = await fetch(url, { method: 'GET', mode: 'cors' });
        if (!resp.ok) continue;
        const data = await resp.json();
        const coords = data?.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length > 2) {
          this.routeCoords = coords.map((c: number[]) => [c[1], c[0]] as [number, number]);
          this.totalRouteKm.set(+((data.routes[0].distance || 0) / 1000).toFixed(2));
          this.redraw();
          return;
        }
      } catch { }
    }

    this.routeCoords = [[srcLat, srcLng], [dstLat, dstLng]];
    this.totalRouteKm.set(+this.haversineKm([srcLat, srcLng], [dstLat, dstLng]).toFixed(2));
    this.redraw();
  }

  private carSvgDataUrl(): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">
      <circle cx="22" cy="22" r="20" fill="#16a34a" stroke="#ffffff" stroke-width="3"/>
      <path d="M12 24l2.2-6.5A2.5 2.5 0 0 1 16.6 16h10.8a2.5 2.5 0 0 1 2.4 1.5L32 24v5a1.5 1.5 0 0 1-1.5 1.5h-1A1.5 1.5 0 0 1 28 29v-1H16v1a1.5 1.5 0 0 1-1.5 1.5h-1A1.5 1.5 0 0 1 12 29v-5z" fill="#ffffff"/>
      <circle cx="16.5" cy="24.5" r="1.6" fill="#16a34a"/>
      <circle cx="27.5" cy="24.5" r="1.6" fill="#16a34a"/>
    </svg>`;
    return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
  }

  private passengerSvgDataUrl(): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">
      <circle cx="20" cy="20" r="18" fill="#2563eb" stroke="#ffffff" stroke-width="3"/>
      <circle cx="20" cy="14" r="4.2" fill="#ffffff"/>
      <path d="M12.5 28c1.4-4.2 13.6-4.2 15 0" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" fill="none"/>
    </svg>`;
    return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
  }

  private openGInfo(marker: any, title: string, detail: string): void {
    if (!this.gInfoWindow || !this.gMap) return;
    this.gInfoWindow.setContent(`
      <div style="font-family:system-ui,sans-serif;padding:2px 4px;min-width:110px;">
        <div style="font-weight:800;font-size:13px;color:#0f172a;">${title}</div>
        ${detail ? `<div style="font-size:11px;color:#475569;margin-top:2px;">${detail}</div>` : ''}
      </div>
    `);
    this.gInfoWindow.open({ anchor: marker, map: this.gMap });
  }

  private redraw(): void {
    const r = this.ride();
    if (!r) return;

    const { srcLat, srcLng, dstLat, dstLng } = this.resolvedEndpoints();
    const { drvLat, drvLng, paxLat, paxLng } = this.resolvedLivePositions();

    const driverTitle = this.isDriver() ? 'You (Driver Car)' : 'Driver Car';
    const paxTitle = !this.isDriver() ? `You (${this.myFullName()})` : 'Passenger';
    const distKm = this.driverPassengerKm();

    if (this.mapProvider() === 'google' && this.gMap) {
      this.zone.runOutsideAngular(() => {
        this.gMarkers.forEach(m => m.setMap(null));
        this.gMarkers = [];
        if (this.gPolyline) { this.gPolyline.setMap(null); this.gPolyline = null; }
        if (this.gDottedLine) { this.gDottedLine.setMap(null); this.gDottedLine = null; }

        const bounds = new google.maps.LatLngBounds();
        let count = 0;

        if (this.routeCoords.length > 1) {
          const path = this.routeCoords.map(c => ({ lat: c[0], lng: c[1] }));
          this.gPolyline = new google.maps.Polyline({
            path,
            geodesic: true,
            strokeColor: '#2563eb',
            strokeOpacity: 0.9,
            strokeWeight: 5
          });
          this.gPolyline.setMap(this.gMap);
          path.forEach(p => { bounds.extend(p); count++; });
        }

        if (drvLat != null && drvLng != null && paxLat != null && paxLng != null) {
          const lineSymbol = {
            path: 'M 0,-1 0,1',
            strokeOpacity: 1,
            strokeColor: '#16a34a',
            scale: 3.5
          };
          this.gDottedLine = new google.maps.Polyline({
            path: [
              { lat: drvLat, lng: drvLng },
              { lat: paxLat, lng: paxLng }
            ],
            strokeOpacity: 0,
            icons: [{ icon: lineSymbol, offset: '0', repeat: '14px' }],
            zIndex: 1200
          });
          this.gDottedLine.setMap(this.gMap);
        }

        const addPin = (lat: number, lng: number, color: string, title: string, detail: string) => {
          const m = new google.maps.Marker({
            position: { lat, lng },
            map: this.gMap,
            title,
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              scale: 8.5,
              fillColor: color,
              fillOpacity: 1,
              strokeColor: '#ffffff',
              strokeWeight: 2.5
            }
          });
          m.addListener('click', () => this.openGInfo(m, title, detail));
          this.gMarkers.push(m);
          bounds.extend({ lat, lng });
          count++;
        };

        if (srcLat != null && srcLng != null) {
          addPin(srcLat, srcLng, '#16a34a', 'Pickup (A)', this.sourceAddress());
        }
        if (dstLat != null && dstLng != null) {
          addPin(dstLat, dstLng, '#e11d48', 'Drop-off (B)', this.destAddress());
        }

        if (drvLat != null && drvLng != null) {
          const car = new google.maps.Marker({
            position: { lat: drvLat, lng: drvLng },
            map: this.gMap,
            title: driverTitle,
            zIndex: 1400,
            icon: {
              url: this.carSvgDataUrl(),
              scaledSize: new google.maps.Size(42, 42),
              anchor: new google.maps.Point(21, 21)
            }
          });
          const distLabel = distKm != null ? `${this.vehicleText()} · ${distKm} km from passenger` : this.vehicleText();
          car.addListener('click', () => this.openGInfo(car, driverTitle, distLabel));
          this.gMarkers.push(car);
          bounds.extend({ lat: drvLat, lng: drvLng });
          count++;
        }

        if (paxLat != null && paxLng != null) {
          const paxMarker = new google.maps.Marker({
            position: { lat: paxLat, lng: paxLng },
            map: this.gMap,
            title: paxTitle,
            zIndex: 1350,
            icon: {
              url: this.passengerSvgDataUrl(),
              scaledSize: new google.maps.Size(38, 38),
              anchor: new google.maps.Point(19, 19)
            }
          });
          const paxDetail = distKm != null ? `${distKm} km from driver` : 'Passenger Live Location';
          paxMarker.addListener('click', () => this.openGInfo(paxMarker, paxTitle, paxDetail));
          this.gMarkers.push(paxMarker);
          bounds.extend({ lat: paxLat, lng: paxLng });
          count++;
        }

        if (!this.hasFittedBounds && count > 1) {
          this.gMap.fitBounds(bounds, 48);
          this.hasFittedBounds = true;
        }
      });
    } else if (this.lMap && this.lLayer) {
      this.zone.runOutsideAngular(() => {
        this.lLayer.clearLayers();
        const bounds: [number, number][] = [];

        if (this.routeCoords.length > 1) {
          L.polyline(this.routeCoords, { color: '#2563eb', weight: 5, opacity: 0.9 }).addTo(this.lLayer);
          this.routeCoords.forEach(c => bounds.push(c));
        }

        if (drvLat != null && drvLng != null && paxLat != null && paxLng != null) {
          L.polyline(
            [[drvLat, drvLng], [paxLat, paxLng]],
            { color: '#16a34a', weight: 4, opacity: 0.95, dashArray: '6, 10' }
          ).bindTooltip(distKm != null ? `${distKm} km` : 'Live Distance', { permanent: false }).addTo(this.lLayer);
        }

        const pin = (color: string) => L.divIcon({
          className: 'rs-lc-pin',
          html: `<div style="background:${color};width:15px;height:15px;border-radius:50%;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>`,
          iconSize: [15, 15],
          iconAnchor: [7, 7]
        });

        if (srcLat != null && srcLng != null) {
          L.marker([srcLat, srcLng], { icon: pin('#16a34a') }).bindPopup(`<b>Pickup (A)</b><br/>${this.sourceAddress()}`).addTo(this.lLayer);
          bounds.push([srcLat, srcLng]);
        }
        if (dstLat != null && dstLng != null) {
          L.marker([dstLat, dstLng], { icon: pin('#e11d48') }).bindPopup(`<b>Drop-off (B)</b><br/>${this.destAddress()}`).addTo(this.lLayer);
          bounds.push([dstLat, dstLng]);
        }
        if (drvLat != null && drvLng != null) {
          const carIcon = L.divIcon({
            className: 'rs-lc-car',
            html: `<div style="width:38px;height:38px;border-radius:50%;background:#16a34a;border:2.5px solid #fff;display:grid;place-items:center;color:#fff;font-size:10px;font-weight:900;">CAR</div>`,
            iconSize: [38, 38],
            iconAnchor: [19, 19]
          });
          L.marker([drvLat, drvLng], { icon: carIcon }).bindPopup(`<b>${driverTitle}</b><br/>${this.vehicleText()}`).addTo(this.lLayer);
          bounds.push([drvLat, drvLng]);
        }
        if (paxLat != null && paxLng != null) {
          const paxIcon = L.divIcon({
            className: 'rs-lc-pax',
            html: `<div style="width:34px;height:34px;border-radius:50%;background:#2563eb;border:2.5px solid #fff;display:grid;place-items:center;color:#fff;font-size:10px;font-weight:900;">PAX</div>`,
            iconSize: [34, 34],
            iconAnchor: [17, 17]
          });
          L.marker([paxLat, paxLng], { icon: paxIcon }).bindPopup(`<b>${paxTitle}</b>${distKm != null ? `<br/>${distKm} km away` : ''}`).addTo(this.lLayer);
          bounds.push([paxLat, paxLng]);
        }

        if (!this.hasFittedBounds && bounds.length > 1) {
          this.lMap.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
          this.hasFittedBounds = true;
        }
      });
    }
  }
}