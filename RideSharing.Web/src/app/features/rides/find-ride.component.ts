import {
  Component, OnInit, OnDestroy, AfterViewInit, inject, signal,
  ElementRef, ViewChild, NgZone
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { SignalRService } from '../../core/services/signalr.service';
import { AuthService } from '../../core/services/auth.service';
import { SoundService } from '../../core/services/sound.service';

declare const L: any;

@Component({
  selector: 'app-find-ride',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="rs-map-app">
      <!-- FULL-VIEWPORT MAP STAGE -->
      <section class="map-stage">
        <div class="map-shell" #shell>
          <div #mapEl class="map-root"></div>
        </div>

        <div class="map-top-bar">
          <div class="live-pill">
            <span class="pulse-dot" [class.active]="liveTrack()"></span>
            <span>{{ liveTrack() ? 'Live GPS Sharing ON' : 'Find Ride & Live Map' }}</span>
          </div>
          <a routerLink="/app/routes" class="routes-pill">My Routes</a>
        </div>

        <div class="legend-pill">
          <span><i class="dot g"></i> Pickup</span>
          <span><i class="dot d"></i> Drop-off</span>
          <span><i class="dot m"></i> You</span>
          <span><i class="dot peer"></i> Peer</span>
          <span><i class="line-blue"></i> Route</span>
        </div>
      </section>

      <!-- MODERN RIDE-APP PANEL -->
      <section class="control-sheet">
        <div class="sheet-handle"></div>

        <!-- Clean Uniform Green GPS Action Strip -->
        <div class="gps-strip">
          <button type="button" class="btn green-sm" (click)="useMyLocation()" [disabled]="busy()">
            My Location
          </button>
          <button
            type="button"
            class="btn green-sm"
            [class.live-stop]="liveTrack()"
            (click)="toggleLiveTrack()"
            [disabled]="lat()==null && !selectedRideId">
            {{ liveTrack() ? 'Stop Live' : 'Live Track' }}
          </button>
          <button type="button" class="btn green-sm" (click)="shareToServer()" [disabled]="lat()==null || busy()">
            Share GPS
          </button>
        </div>

        <!-- Clean Segmented Mode Switcher -->
        <div class="seg-tabs">
          <button type="button" [class.on]="panelTab()==='plan'" (click)="panelTab.set('plan')">
            Plan &amp; Find
          </button>
          <button type="button" [class.on]="panelTab()==='active'" (click)="panelTab.set('active')">
            Live Ride
            @if (selectedRideId) { <span class="mini-dot"></span> }
          </button>
          <button type="button" [class.on]="panelTab()==='saved'" (click)="panelTab.set('saved')">
            Saved &amp; Nearby
          </button>
        </div>

        @if (msg()) { <div class="banner ok">{{ msg() }}</div> }
        @if (err()) { <div class="banner err">{{ err() }}</div> }

        <!-- TAB 1: PLAN ON MAP & FIND DRIVERS -->
        @if (panelTab() === 'plan') {
          <div class="tab-body">
            <div class="pin-selector">
              <button
                type="button"
                class="pin-btn"
                [class.on]="pickMode()==='source'"
                (click)="setPickMode('source')">
                <span class="badge-a">A</span>
                <span>{{ pickMode()==='source' ? 'Tap map for Pickup…' : 'Set Pickup Pin' }}</span>
              </button>
              <button
                type="button"
                class="pin-btn"
                [class.on]="pickMode()==='dest'"
                (click)="setPickMode('dest')">
                <span class="badge-b">B</span>
                <span>{{ pickMode()==='dest' ? 'Tap map for Drop-off…' : 'Set Drop-off Pin' }}</span>
              </button>
            </div>

            <!-- Route Address Card (Green Pickup dot + Red Drop-off dot) -->
            <div class="route-card">
              <div class="rc-row">
                <span class="dot g"></span>
                <span class="rc-text">{{ routeSource() || 'Tap "Set Pickup Pin" then click on map' }}</span>
              </div>
              <div class="rc-divider"></div>
              <div class="rc-row">
                <span class="dot d"></span>
                <span class="rc-text">{{ routeDest() || 'Tap "Set Drop-off Pin" then click on map' }}</span>
              </div>
            </div>

            <div class="row2">
              <label class="lbl">
                Seats
                <input class="inp" type="number" min="1" max="8" [(ngModel)]="planSeats" name="planSeats" />
              </label>
              <label class="lbl">
                Preference
                <select class="inp" [(ngModel)]="planGender" name="planGender">
                  <option [ngValue]="0">Any Commuter</option>
                  <option [ngValue]="3">Women Only</option>
                </select>
              </label>
            </div>

            <button
              type="button"
              class="btn primary full"
              (click)="checkMatchesForPlanned()"
              [disabled]="srcLat()==null || dstLat()==null || busy()">
              {{ busy() ? 'Searching Drivers…' : 'Find Drivers Now' }}
            </button>

            <div class="row2">
              <button
                type="button"
                class="btn primary"
                (click)="drawPlannedRoute()"
                [disabled]="srcLat()==null || dstLat()==null || busy()">
                Draw Route
              </button>
              <button
                type="button"
                class="btn primary"
                (click)="savePlannedAsRoute()"
                [disabled]="srcLat()==null || dstLat()==null || busy()">
                Save Route
              </button>
            </div>

            @if (planMsg()) { <p class="ok">{{ planMsg() }}</p> }
            @if (planErr()) { <p class="err">{{ planErr() }}</p> }

            @if (planMatches().length) {
              <div class="plan-matches">
                <div class="pm-head">{{ planMatches().length }} Driver Match(es) Found</div>
                @for (m of planMatches(); track trackPlan(m)) {
                  <div class="pm match-hover-card">
                    <div class="pm-info">
                      <strong>{{ m.driverName || m.matchedUserName || m.firstName || 'Driver' }}</strong>
                      <small>{{ m.matchReason || m.sourcePlaceName || m.reasons?.[0] || 'Nearby driver' }}</small>
                      @if (m.isSharedTripOffer) {
                        <small class="shared-offer-tag">Shared ride · Active locked route</small>
                      } @else {
                        <small class="regular-offer-tag">Regular driver match</small>
                      }
                    </div>
                    <button
                      type="button"
                      class="btn primary accept book-hover-btn"
                      (click)="acceptPlanMatch(m)"
                      [disabled]="busy()">
                      Book
                    </button>
                  </div>
                }
              </div>
            }
          </div>
        }

        <!-- TAB 2: ACTIVE RIDE & LIVE PEER TRACKING -->
        @if (panelTab() === 'active') {
          <div class="tab-body">
            <label class="lbl">
              Active / Matched Ride
              <select
                class="inp"
                [(ngModel)]="selectedRideId"
                name="ride"
                (ngModelChange)="onRideSelect()"
                (focus)="loadActiveRides()">
                <option value="">Select matched / active ride…</option>
                @for (ride of activeRides(); track ride.id) {
                  <option [value]="ride.id">{{ rideLabel(ride) }}</option>
                }
              </select>
            </label>

            @if (selectedRideId) {
              <div class="peer-box" [class.on]="peerLat()!=null">
                @if (peerLat()!=null) {
                  <strong>Peer Live on Map</strong>
                  <span>{{ peerRole() || 'Commuter' }} · {{ peerLat() | number:'1.4-5' }}, {{ peerLng() | number:'1.4-5' }}</span>
                } @else {
                  <strong>Waiting for peer location…</strong>
                  <span>Keep <b>Live Track</b> ON so your partner sees your moving pin.</span>
                }
              </div>
            }

            @if (totalKm() != null || peerDistKm() != null || driverToPickupKm() != null) {
              <div class="dist-panel">
                @if (peerDistKm() != null || driverToPickupKm() != null) {
                  <div class="dist-label">Live · {{ isPassengerView() ? 'Driver' : 'Passenger' }}</div>
                  @if (peerDistKm() != null) {
                    <div class="dist-row peer">
                      <span>Distance to {{ isPassengerView() ? 'driver' : 'passenger' }}</span>
                      <strong>{{ peerDistKm()! | number:'1.1-2' }} km</strong>
                    </div>
                  }
                  @if (peerEtaMin() != null) {
                    <div class="dist-row eta-hi">
                      <span>Estimated arrival</span>
                      <strong>~{{ peerEtaMin() }} min</strong>
                    </div>
                  }
                  @if (driverToPickupKm() != null && !isTripInProgress()) {
                    <div class="dist-row eta-hi">
                      <span>To pickup point</span>
                      <strong>{{ driverToPickupKm()! | number:'1.1-2' }} km · ~{{ driverEtaMin() }} min</strong>
                    </div>
                  }
                }

                @if (isTripInProgress() && totalKm() != null) {
                  <div class="dist-label" style="margin-top:0.45rem">Trip Progress</div>
                  <div class="dist-row"><span>Total</span><strong>{{ totalKm()! | number:'1.1-2' }} km</strong></div>
                  <div class="dist-row"><span>Covered</span><strong>{{ (coveredKm() ?? 0) | number:'1.1-2' }} km</strong></div>
                  <div class="dist-row left"><span>Remaining</span><strong>{{ (leftKm() ?? totalKm())! | number:'1.1-2' }} km</strong></div>
                  @if (etaMin() != null) {
                    <div class="dist-row"><span>ETA to destination</span><strong>~{{ etaMin() }} min</strong></div>
                  }
                } @else if (totalKm() != null) {
                  <div class="dist-label" style="margin-top:0.45rem">{{ preTripLabel() }}</div>
                  <div class="dist-row"><span>Route length</span><strong>{{ totalKm()! | number:'1.1-2' }} km</strong></div>
                  @if (toDestKm() != null) {
                    <div class="dist-row left"><span>To destination</span><strong>{{ toDestKm()! | number:'1.1-2' }} km</strong></div>
                  }
                }
              </div>
            }

            @if (currentPlaceName()) {
              <div class="cur-place">
                <span class="cp-lbl">CURRENT GPS ADDRESS</span>
                <strong class="cp-val">{{ currentPlaceName() }}</strong>
              </div>
            }
          </div>
        }

        <!-- TAB 3: SAVED ROUTES & NEARBY DRIVERS -->
        @if (panelTab() === 'saved') {
          <div class="tab-body">
            <label class="lbl">
              Load Saved Daily Route
              <select class="inp" [(ngModel)]="selectedRouteId" name="rt" (ngModelChange)="loadRouteOnMap()">
                <option value="">Choose a saved route…</option>
                @for (r of routes(); track r.id) {
                  <option [value]="r.id">{{ r.sourceAddress }} → {{ r.destinationAddress }}</option>
                }
              </select>
            </label>

            @if (selectedRouteId && srcLat() != null && dstLat() != null) {
              <button
                type="button"
                class="btn primary full"
                (click)="checkMatchesForPlanned()"
                [disabled]="busy()">
                Find Drivers on This Route
              </button>
            }

            @if (isPassengerView()) {
              <div class="nearby-box">
                <div class="nb-head">
                  <strong>Nearby Drivers (10 km)</strong>
                  <button type="button" class="btn green-xs" (click)="loadNearby()" [disabled]="lat()==null || busy()">
                    Refresh
                  </button>
                </div>
                @for (n of nearby(); track n.userId || n.id || $index) {
                  <div class="near">
                    <strong>{{ n.name || n.userName || 'Driver' }}</strong>
                    <span class="muted">{{ n.distanceKm != null ? (n.distanceKm | number:'1.1-1') + ' km away' : '' }}</span>
                  </div>
                } @empty {
                  <p class="muted">Tap "My Location" then "Refresh" to see drivers around you.</p>
                }
              </div>
            }
          </div>
        }
      </section>
    </div>
  `,
  styles: [`
    .rs-map-app {
      display: grid;
      grid-template-columns: minmax(340px, 410px) minmax(0, 1fr);
      gap: 1rem;
      max-width: 1320px;
      margin: 0 auto;
      padding: 0 0.25rem 1.5rem;
      align-items: start;
    }

    .map-stage {
      order: 2;
      position: relative;
      border-radius: 22px;
      overflow: hidden;
      height: calc(100dvh - 115px);
      min-height: 520px;
      background: #e2e8f0;
      box-shadow: 0 14px 40px rgba(15, 23, 42, 0.12);
      border: 1px solid rgba(255, 255, 255, 0.85);
    }
    .map-shell { position: relative; width: 100%; height: 100%; }
    .map-root { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 1; }

    .map-top-bar {
      position: absolute; top: 12px; left: 12px; right: 12px; z-index: 900;
      display: flex; justify-content: space-between; align-items: center; gap: 0.5rem;
      pointer-events: none;
    }
    .live-pill, .routes-pill {
      pointer-events: auto;
      display: inline-flex; align-items: center; gap: 0.45rem;
      padding: 0.42rem 0.9rem; border-radius: 999px;
      background: rgba(15, 23, 42, 0.86); color: #fff;
      font-size: 0.76rem; font-weight: 700; text-decoration: none;
      backdrop-filter: blur(10px);
    }
    .pulse-dot { width: 8px; height: 8px; border-radius: 50%; background: #94a3b8; }
    .pulse-dot.active { background: #12b76a; box-shadow: 0 0 0 4px rgba(18, 183, 106, 0.35); }

    .legend-pill {
      position: absolute; bottom: 12px; left: 12px; z-index: 900;
      display: flex; flex-wrap: wrap; gap: 0.65rem;
      padding: 0.4rem 0.8rem; border-radius: 999px;
      background: rgba(255, 255, 255, 0.92); backdrop-filter: blur(8px);
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.12);
      font-size: 0.72rem; font-weight: 700; color: #334155;
    }
    .legend-pill span { display: inline-flex; align-items: center; gap: 0.3rem; }

    .control-sheet {
      order: 1;
      background: rgba(255, 255, 255, 0.95);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      border: 1px solid rgba(255, 255, 255, 0.95);
      border-radius: 22px;
      padding: 1rem;
      box-shadow: 0 14px 40px rgba(15, 23, 42, 0.09);
      max-height: calc(100dvh - 115px);
      overflow-y: auto;
    }
    .sheet-handle {
      display: none; width: 42px; height: 5px; border-radius: 999px;
      background: #cbd5e1; margin: 0 auto 0.75rem;
    }

    @media (max-width: 900px) {
      .rs-map-app {
        display: flex;
        flex-direction: column;
        gap: 0;
        margin: -0.5rem -0.55rem 0;
        padding-bottom: 5rem;
      }
      .map-stage {
        order: 1;
        width: 100%;
        height: 45vh;
        min-height: 300px;
        position: sticky;
        top: 0;
        z-index: 1;
        border-radius: 0;
      }
      .legend-pill { bottom: 28px; font-size: 0.68rem; padding: 0.3rem 0.65rem; }
      .control-sheet {
        order: 2;
        position: relative;
        z-index: 5;
        margin-top: -22px;
        max-height: none;
        border-radius: 26px 26px 0 0;
        box-shadow: 0 -10px 30px rgba(15, 23, 42, 0.14);
        padding: 0.85rem 1rem 1.75rem;
      }
      .sheet-handle { display: block; }
    }

    /* Uniform RideShare Green Buttons */
    .btn, .green-sm, .green-xs {
      display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem;
      border-radius: 999px; border: none; font-weight: 800; cursor: pointer;
      color: #fff;
      background: linear-gradient(145deg, #4ade80 0%, #22c55e 45%, #16a34a 100%);
      box-shadow:
        0 1px 0 rgba(255, 255, 255, 0.45) inset,
        0 -2px 5px rgba(0, 0, 0, 0.12) inset,
        0 6px 16px rgba(22, 163, 74, 0.32);
      transition: filter 0.15s ease, transform 0.15s ease;
    }
    .btn:hover:not(:disabled), .green-sm:hover:not(:disabled), .green-xs:hover:not(:disabled) {
      filter: brightness(1.05);
      transform: translateY(-1px);
    }
    .btn:disabled, .green-sm:disabled, .green-xs:disabled {
      opacity: 0.5;
      cursor: not-allowed;
      transform: none;
    }

    .gps-strip {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.45rem;
      margin-bottom: 0.75rem;
    }
    .green-sm {
      min-height: 38px; padding: 0 0.6rem; font-size: 0.76rem;
    }
    .green-sm.live-stop {
      background: linear-gradient(145deg, #fb7185, #e11d48);
      box-shadow: 0 6px 14px rgba(225, 29, 72, 0.32);
    }
    .green-xs {
      min-height: 30px; padding: 0 0.75rem; font-size: 0.72rem;
    }

    .btn {
      min-height: 44px; padding: 0.45rem 0.95rem; font-size: 0.84rem;
    }
    .btn.full { width: 100%; margin-bottom: 0.55rem; min-height: 46px; font-size: 0.9rem; }
    .btn.accept {
      min-height: 36px; padding: 0 0.95rem; font-size: 0.8rem;
    }

    /* Segmented Tabs */
    .seg-tabs {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.3rem;
      background: #f1f5f9; padding: 0.28rem; border-radius: 14px;
      margin-bottom: 0.85rem;
    }
    .seg-tabs button {
      position: relative; min-height: 36px; border: none; border-radius: 11px;
      background: transparent; color: #64748b; font-weight: 800; font-size: 0.75rem;
      cursor: pointer; transition: all 0.15s ease;
    }
    .seg-tabs button.on {
      background: #fff; color: #0d9f6e;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
    }
    .mini-dot {
      display: inline-block; width: 7px; height: 7px; border-radius: 50%;
      background: #12b76a; margin-left: 4px;
    }

    /* Pin A (Green) / Pin B (Red) Selector */
    .pin-selector {
      display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem;
      margin-bottom: 0.7rem;
    }
    .pin-btn {
      display: flex; align-items: center; gap: 0.45rem;
      min-height: 44px; padding: 0.4rem 0.65rem; border-radius: 14px;
      border: 1.5px solid #e2e8f0; background: #fff;
      font-weight: 800; font-size: 0.76rem; color: #334155; cursor: pointer;
      text-align: left;
    }
    .pin-btn.on {
      border-color: #12b76a; background: #ecfdf5; color: #065f46;
      box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.14);
    }
    .badge-a, .badge-b {
      width: 22px; height: 22px; border-radius: 50%; flex-shrink: 0;
      display: grid; place-items: center; color: #fff; font-size: 0.72rem; font-weight: 900;
    }
    .badge-a { background: #16a34a; }
    .badge-b { background: #e11d48; }

    /* Route Address Box */
    .route-card {
      background: #f8fafc; border: 1px solid #e2e8f0;
      border-radius: 14px; padding: 0.65rem 0.8rem; margin-bottom: 0.75rem;
    }
    .rc-row { display: flex; align-items: flex-start; gap: 0.55rem; font-size: 0.8rem; color: #1e293b; }
    .rc-text { flex: 1; line-height: 1.35; font-weight: 600; }
    .rc-divider { height: 1px; background: #e2e8f0; margin: 0.45rem 0 0.45rem 1rem; }

    .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0.55rem; margin-bottom: 0.6rem; }
    .lbl { display: block; font-size: 0.73rem; font-weight: 700; color: #64748b; }
    .inp {
      display: block; width: 100%; margin-top: 0.25rem; min-height: 42px;
      border: 1px solid #e2e8f0; border-radius: 12px;
      padding: 0.35rem 0.7rem; font-size: 0.86rem; background: #fff; box-sizing: border-box;
    }
    .inp:focus { outline: none; border-color: #12b76a; box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.14); }

    .plan-matches {
      margin-top: 0.75rem; background: #f0fdf4; border: 1px solid #bbf7d0;
      border-radius: 14px; padding: 0.7rem;
    }
    .pm-head { font-size: 0.76rem; font-weight: 800; color: #15803d; margin-bottom: 0.5rem; }
    .pm {
      display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;
    }
    .match-hover-card {
      padding: 0.65rem 0.75rem;
      margin-bottom: 0.45rem;
      border-radius: 14px;
      background: #ffffff;
      border: 1.5px solid #bbf7d0;
      box-shadow: 0 6px 18px rgba(22, 163, 74, 0.12);
      animation: cardHoverFloat 2.4s ease-in-out infinite;
      transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
    }
    .match-hover-card:last-child { margin-bottom: 0; }
    .match-hover-card:hover {
      transform: translateY(-3px) scale(1.01);
      border-color: #16a34a;
      box-shadow: 0 12px 26px rgba(22, 163, 74, 0.24);
    }
    .book-hover-btn {
      animation: bookPulseHover 1.8s ease-in-out infinite;
    }
    .book-hover-btn:hover:not(:disabled) {
      transform: translateY(-2px) scale(1.06);
      box-shadow: 0 10px 22px rgba(22, 163, 74, 0.48);
    }
    @keyframes cardHoverFloat {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(-3px); }
    }
    @keyframes bookPulseHover {
      0%, 100% {
        transform: scale(1);
        box-shadow: 0 6px 16px rgba(22, 163, 74, 0.34);
      }
      50% {
        transform: scale(1.05);
        box-shadow: 0 10px 22px rgba(22, 163, 74, 0.52);
      }
    }

    .pm-info { display: flex; flex-direction: column; gap: 0.1rem; min-width: 0; }
    .pm-info strong { font-size: 0.88rem; color: #0f172a; }
    .pm-info small { color: #64748b; font-size: 0.74rem; }
    .shared-offer-tag { color: #1d4ed8 !important; font-weight: 800; }
    .regular-offer-tag { color: #0d9f6e !important; font-weight: 700; }

    .peer-box {
      margin: 0.65rem 0; padding: 0.7rem 0.85rem; border-radius: 12px;
      background: #f8fafc; border: 1px solid #e2e8f0; font-size: 0.8rem; color: #64748b;
      display: flex; flex-direction: column; gap: 0.2rem;
    }
    .peer-box.on { background: #f5f3ff; border-color: #c4b5fd; color: #5b21b6; }
    .dist-panel {
      margin: 0.65rem 0; padding: 0.7rem 0.85rem; border-radius: 14px;
      background: #eff6ff; border: 1px solid #bfdbfe;
    }
    .dist-label { font-size: 0.68rem; font-weight: 800; color: #64748b; text-transform: uppercase; margin-bottom: 0.25rem; }
    .dist-row { display: flex; justify-content: space-between; font-size: 0.84rem; padding: 0.2rem 0; }
    .dist-row strong { color: #1e40af; }
    .dist-row.left strong { color: #16a34a; }
    .dist-row.peer strong { color: #6d28d9; }
    .dist-row.eta-hi strong { color: #c2410c; }

    .cur-place {
      margin-top: 0.6rem; padding: 0.65rem 0.75rem; border-radius: 12px;
      background: #ecfdf5; border: 1px solid #a7f3d0;
    }
    .cp-lbl { display: block; font-size: 0.65rem; font-weight: 800; color: #065f46; }
    .cp-val { display: block; font-size: 0.82rem; color: #0f172a; margin-top: 0.15rem; }

    .nearby-box { margin-top: 0.85rem; padding-top: 0.75rem; border-top: 1px solid #e2e8f0; }
    .nb-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.45rem; font-size: 0.84rem; }
    .near {
      display: flex; justify-content: space-between; padding: 0.5rem 0;
      border-bottom: 1px solid #f1f5f9; font-size: 0.84rem;
    }

    .dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; margin-top: 3px; flex-shrink: 0; }
    .dot.g { background: #16a34a; }
    .dot.d { background: #e11d48; }
    .dot.m { background: #3b82f6; }
    .dot.peer { background: #7c3aed; }
    .line-blue { display: inline-block; width: 16px; height: 3px; border-radius: 2px; background: #2563eb; }

    .banner { padding: 0.55rem 0.75rem; border-radius: 12px; font-size: 0.8rem; font-weight: 600; margin-bottom: 0.65rem; }
    .banner.ok { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
    .banner.err { background: #fff1f2; color: #be123c; border: 1px solid #fecdd3; }
    .muted { color: #64748b; font-size: 0.8rem; }
    .ok { color: #047857; font-size: 0.82rem; font-weight: 600; margin: 0.4rem 0 0; }
    .err { color: #be123c; font-size: 0.82rem; font-weight: 600; margin: 0.4rem 0 0; }
  `]
})
export class FindRideComponent implements OnInit, OnDestroy, AfterViewInit {
  private http = inject(HttpClient);
  private zone = inject(NgZone);
  private signalR = inject(SignalRService);
  private auth = inject(AuthService);
  private sound = inject(SoundService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  @ViewChild('mapEl') mapEl!: ElementRef<HTMLDivElement>;
  @ViewChild('shell') shellEl!: ElementRef<HTMLDivElement>;

  panelTab = signal<'plan' | 'active' | 'saved'>('plan');

  private map: any = null;
  private layer: any = null;
  private resizeObs: ResizeObserver | null = null;
  private onWinResize = () => this.fixSize();
  private watchId: number | null = null;
  private subs: Subscription[] = [];
  private routeCoords: [number, number][] = [];
  private lastJoinedRide: string | null = null;
  private pushTimer: ReturnType<typeof setInterval> | null = null;

  routes = signal<any[]>([]);
  activeRides = signal<any[]>([]);
  nearby = signal<any[]>([]);
  selectedRouteId = '';
  selectedRideId = '';

  lat = signal<number | null>(null);
  lng = signal<number | null>(null);
  currentPlaceName = signal('');
  routeSource = signal('');
  routeDest = signal('');
  srcLat = signal<number | null>(null);
  srcLng = signal<number | null>(null);
  dstLat = signal<number | null>(null);
  dstLng = signal<number | null>(null);

  peerLat = signal<number | null>(null);
  peerLng = signal<number | null>(null);
  peerRole = signal('');

  totalKm = signal<number | null>(null);
  coveredKm = signal<number | null>(null);
  leftKm = signal<number | null>(null);
  etaMin = signal<number | null>(null);
  peerDistKm = signal<number | null>(null);
  toDestKm = signal<number | null>(null);
  toPickupKm = signal<number | null>(null);
  selectedRideStatus = signal('');
  driverToPickupKm = signal<number | null>(null);
  driverEtaMin = signal<number | null>(null);
  peerEtaMin = signal<number | null>(null);
  pickMode = signal<'idle' | 'source' | 'dest'>('idle');
  planSeats = 1;
  planRequestId = '';
  planGender = 0;
  planMsg = signal('');
  planErr = signal('');
  planMatches = signal<any[]>([]);
  private mapClickBound = false;
  liveTrack = signal(false);

  busy = signal(false);
  msg = signal('');
  err = signal('');

  private readonly storageKey = 'rs_gps_last_ride';
  private readonly mapStateKey = 'rs_gps_map_state';

  ngOnInit(): void {
    if (this.route.snapshot.queryParamMap.get('rideId') || this.route.snapshot.queryParamMap.get('ride')) {
      this.panelTab.set('active');
    }

    this.http.get<any>(`${this.api}/routes/my`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.routes.set(Array.isArray(d) ? d : d?.items ?? []);
      }
    });
    this.loadActiveRides();
    this.restoreMapState();
  }

  loadActiveRides(autoSelectId?: string): void {
    this.http.get<any>(`${this.api}/rides/my`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        const list = Array.isArray(d) ? d : d?.items ?? d?.rides ?? [];
        const active = list.filter((x: any) => {
          const s = String(x.status || x.Status || '');
          return !/complete|cancel|done|expired/i.test(s);
        });
        this.activeRides.set(active);

        if (autoSelectId) {
          const found = active.find((x: any) => String(x.id) === String(autoSelectId));
          if (found) {
            this.selectedRideId = String(found.id);
            setTimeout(() => void this.onRideSelect(), 200);
            return;
          }
        }
        if (!this.selectedRideId && active.length) {
          const matched = active.find((x: any) =>
            /matched|confirm|arriv|progress|request/i.test(String(x.status || ''))
          ) || active[0];
          if (matched) {
            this.selectedRideId = String(matched.id);
            setTimeout(() => void this.onRideSelect(), 200);
            return;
          }
        }
        this.restoreRideContext(active);
      },
      error: () => {}
    });
  }

  private restoreRideContext(active: any[]): void {
    const q = this.route.snapshot.queryParamMap.get('rideId')
      || this.route.snapshot.queryParamMap.get('ride');
    let saved = '';
    try { saved = sessionStorage.getItem(this.storageKey) || ''; } catch { /* */ }

    const want = (q || saved || '').trim();
    if (!want) return;

    const found = active.find((x: any) => String(x.id) === String(want));
    if (!found && !q) return;

    this.selectedRideId = String(found?.id || want);
    setTimeout(() => {
      void this.onRideSelect();
    }, 300);
  }

  private persistRideId(id: string): void {
    try {
      if (id) sessionStorage.setItem(this.storageKey, id);
      else sessionStorage.removeItem(this.storageKey);
    } catch { /* */ }
    this.saveMapState();
  }

  private saveMapState(): void {
    try {
      const payload = {
        selectedRideId: this.selectedRideId || '',
        selectedRouteId: this.selectedRouteId || '',
        srcLat: this.srcLat(),
        srcLng: this.srcLng(),
        dstLat: this.dstLat(),
        dstLng: this.dstLng(),
        routeSource: this.routeSource(),
        routeDest: this.routeDest(),
        planSeats: this.planSeats,
        at: Date.now()
      };
      sessionStorage.setItem(this.mapStateKey, JSON.stringify(payload));
    } catch { /* */ }
  }

  private restoreMapState(): void {
    try {
      const raw = sessionStorage.getItem(this.mapStateKey);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (!s || typeof s !== 'object') return;

      if (s.srcLat != null && s.srcLng != null) {
        this.srcLat.set(Number(s.srcLat));
        this.srcLng.set(Number(s.srcLng));
      }
      if (s.dstLat != null && s.dstLng != null) {
        this.dstLat.set(Number(s.dstLat));
        this.dstLng.set(Number(s.dstLng));
      }
      if (s.routeSource) this.routeSource.set(String(s.routeSource));
      if (s.routeDest) this.routeDest.set(String(s.routeDest));
      if (s.selectedRouteId) this.selectedRouteId = String(s.selectedRouteId);
      if (s.selectedRideId) this.selectedRideId = String(s.selectedRideId);
      if (s.planSeats) this.planSeats = Number(s.planSeats) || 1;

      setTimeout(() => {
        const sla = this.srcLat();
        const sln = this.srcLng();
        const dla = this.dstLat();
        const dln = this.dstLng();
        if (sla != null && sln != null && dla != null && dln != null) {
          void this.drawPlannedRoute();
        } else if (sla != null && sln != null) {
          this.redraw();
        }
        if (this.selectedRideId) {
          void this.onRideSelect();
        }
      }, 400);
    } catch { /* */ }
  }

  ngAfterViewInit(): void {
    requestAnimationFrame(() => setTimeout(() => this.initMap(), 80));
  }

  ngOnDestroy(): void {
    this.stopLiveTrack();
    this.clearPushTimer();
    this.stopPeerPoll();
    this.subs.forEach(s => s.unsubscribe());
    if (this.lastJoinedRide) {
      void this.signalR.leaveRide(this.lastJoinedRide).catch(() => {});
    }
    window.removeEventListener('resize', this.onWinResize);
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    if (this.map) {
      try { this.map.remove(); } catch { /* */ }
      this.map = null;
    }
  }

  private myUserId(): string | null {
    const a: any = this.auth;
    const u = a.currentUser?.() ?? a.user?.() ?? a.getUser?.();
    return u?.id || u?.userId || null;
  }

  private initMap(): void {
    if (typeof L === 'undefined' || !this.mapEl?.nativeElement) return;
    if (this.map) return;

    this.zone.runOutsideAngular(() => {
      const el = this.mapEl.nativeElement;
      this.map = L.map(el, { center: [33.6844, 73.0479], zoom: 12, zoomControl: true });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap'
      }).addTo(this.map);
      this.layer = L.layerGroup().addTo(this.map);

      const shell = this.shellEl?.nativeElement;
      if (shell && typeof ResizeObserver !== 'undefined') {
        this.resizeObs = new ResizeObserver(() => this.fixSize());
        this.resizeObs.observe(shell);
      }
      window.addEventListener('resize', this.onWinResize);
      this.fixSize();
      this.redraw();
    });
  }

  private fixSize(): void {
    if (!this.map) return;
    this.zone.runOutsideAngular(() => {
      requestAnimationFrame(() => {
        try { this.map.invalidateSize(); } catch { /* */ }
      });
    });
  }

  private pin(color: string): any {
    return L.divIcon({
      className: 'rs-leaflet-pin',
      html: `<div style="background:${color};width:14px;height:14px;border-radius:50%;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.35);"></div>`,
      iconSize: [14, 14],
      iconAnchor: [7, 7]
    });
  }

  private haversineKm(a: [number, number], b: [number, number]): number {
    const R = 6371;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(b[0] - a[0]);
    const dLng = toRad(b[1] - a[1]);
    const lat1 = toRad(a[0]);
    const lat2 = toRad(b[0]);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  private pathLengthKm(coords: [number, number][]): number {
    let sum = 0;
    for (let i = 1; i < coords.length; i++) {
      sum += this.haversineKm(coords[i - 1], coords[i]);
    }
    return sum;
  }

  private coveredAlongPath(coords: [number, number][], pos: [number, number]): number {
    if (coords.length < 2) return 0;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < coords.length; i++) {
      const d = this.haversineKm(coords[i], pos);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    let covered = 0;
    for (let i = 1; i <= best; i++) {
      covered += this.haversineKm(coords[i - 1], coords[i]);
    }
    return covered;
  }

  private recomputeDistances(): void {
    const la = this.lat();
    const ln = this.lng();
    const total = this.totalKm();

    if (la != null && ln != null) {
      const pla = this.peerLat();
      const pln = this.peerLng();
      if (pla != null && pln != null) {
        const pkm = this.haversineKm([la, ln], [pla, pln]);
        this.peerDistKm.set(+pkm.toFixed(2));
        this.peerEtaMin.set(Math.max(1, Math.round((pkm / this.avgSpeedKmh) * 60)));
      } else {
        this.peerDistKm.set(null);
        this.peerEtaMin.set(null);
      }

      this.updateDriverToPickupEta(pla, pln);

      const sla = this.srcLat();
      const sln = this.srcLng();
      if (sla != null && sln != null) {
        this.toPickupKm.set(+this.haversineKm([la, ln], [sla, sln]).toFixed(2));
      } else {
        this.toPickupKm.set(null);
      }

      const dla = this.dstLat();
      const dln = this.dstLng();
      if (dla != null && dln != null) {
        this.toDestKm.set(+this.haversineKm([la, ln], [dla, dln]).toFixed(2));
      } else {
        this.toDestKm.set(null);
      }
    } else {
      this.peerDistKm.set(null);
      this.peerEtaMin.set(null);
      this.toPickupKm.set(null);
      this.toDestKm.set(null);
      this.updateDriverToPickupEta(this.peerLat(), this.peerLng());
    }

    if (total == null) {
      this.coveredKm.set(null);
      this.leftKm.set(null);
      return;
    }
    if (la == null || ln == null || this.routeCoords.length < 2) {
      this.coveredKm.set(0);
      this.leftKm.set(total);
      return;
    }
    const covered = Math.min(total, this.coveredAlongPath(this.routeCoords, [la, ln]));
    const left = Math.max(0, total - covered);
    this.coveredKm.set(+covered.toFixed(2));
    this.leftKm.set(+left.toFixed(2));
    this.etaMin.set(Math.max(1, Math.round((left / 30) * 60)));
  }

  isTripInProgress(): boolean {
    const s = (this.selectedRideStatus() || '').toLowerCase();
    return /inprogress|in_progress|started|ongoing|active/.test(s);
  }

  private readonly avgSpeedKmh = 28;

  isPassengerView(): boolean {
    return !this.isDriverRole();
  }

  isDriverView(): boolean {
    return this.isDriverRole();
  }

  private isDriverRole(): boolean {
    const a: any = this.auth;
    const roles: any[] = a.roles?.() ?? a.currentUser?.()?.roles ?? [];
    const roleStr = String(a.role?.() ?? '').toLowerCase();
    return roles.some((r: any) => /driver|admin/i.test(String(r)))
      || /driver|admin/i.test(roleStr);
  }

  private updateDriverToPickupEta(peerLa: number | null, peerLn: number | null): void {
    const sla = this.srcLat();
    const sln = this.srcLng();
    if (sla == null || sln == null) {
      this.driverToPickupKm.set(null);
      this.driverEtaMin.set(null);
      return;
    }

    let fromLat: number | null = null;
    let fromLng: number | null = null;

    if (this.isPassengerView()) {
      fromLat = peerLa;
      fromLng = peerLn;
    } else {
      fromLat = this.lat();
      fromLng = this.lng();
    }

    if (fromLat == null || fromLng == null) {
      this.driverToPickupKm.set(null);
      this.driverEtaMin.set(null);
      return;
    }

    const km = this.haversineKm([fromLat, fromLng], [sla, sln]);
    this.driverToPickupKm.set(+km.toFixed(2));
    this.driverEtaMin.set(Math.max(1, Math.round((km / this.avgSpeedKmh) * 60)));
  }

  meLabel(): string {
    const a: any = this.auth;
    const roles: string[] = a.roles?.() ?? a.currentUser?.()?.roles ?? [];
    const roleStr = String(a.role?.() ?? '').toLowerCase();
    const isDriver = roles.some((r: any) => String(r).toLowerCase() === 'driver')
      || roleStr === 'driver'
      || roles.some((r: any) => String(r).toLowerCase() === 'admin');
    const isPassenger = roles.some((r: any) => String(r).toLowerCase() === 'passenger')
      || roleStr === 'passenger';
    if (isDriver && !isPassenger) return 'You (Driver)';
    if (isPassenger && !isDriver) return 'You (Passenger)';
    if (isDriver) return 'You (Driver)';
    if (isPassenger) return 'You (Passenger)';
    return 'You are here';
  }

  peerPopupLabel(): string {
    const r = (this.peerRole() || '').toLowerCase();
    if (r.includes('driver')) return 'Peer (Driver)';
    if (r.includes('passenger')) return 'Peer (Passenger)';
    if (r) return `Peer (${this.peerRole()})`;
    const me = this.meLabel();
    if (me.includes('Driver')) return 'Peer (Passenger)';
    if (me.includes('Passenger')) return 'Peer (Driver)';
    return 'Peer';
  }

  preTripLabel(): string {
    const s = this.selectedRideStatus();
    if (s) return `Before trip · ${s}`;
    return 'Before trip (not started)';
  }

  private redraw(): void {
    this.ensureMapClickHandler();
    if (!this.map || !this.layer) return;

    this.zone.runOutsideAngular(() => {
      this.layer.clearLayers();
      const bounds: [number, number][] = [];

      if (this.routeCoords.length > 1) {
        L.polyline(this.routeCoords, {
          color: '#2563eb',
          weight: 5,
          opacity: 0.92
        }).addTo(this.layer);
        this.routeCoords.forEach(c => bounds.push(c));
      }

      const la = this.lat();
      const ln = this.lng();
      if (la != null && ln != null) {
        L.marker([la, ln], {
          icon: this.pin('#3b82f6'),
          zIndexOffset: 1000
        })
          .bindPopup(this.meLabel() || 'Me (you)')
          .addTo(this.layer);
        bounds.push([la, ln]);
      }

      let pla = this.peerLat();
      let pln = this.peerLng();
      if (pla != null && pln != null) {
        if (la != null && ln != null) {
          const dKm = this.haversineKm([la, ln], [pla, pln]);
          if (dKm < 0.04) {
            pla = pla + 0.00035;
            pln = pln + 0.00035;
          }
        }
        L.marker([pla, pln], {
          icon: this.pin('#7c3aed'),
          zIndexOffset: 1200
        })
          .bindPopup(this.peerPopupLabel() || 'Peer')
          .addTo(this.layer)
          .openPopup();
        bounds.push([pla, pln]);
      }

      const sla = this.srcLat();
      const sln = this.srcLng();
      if (sla != null && sln != null) {
        L.marker([sla, sln], { icon: this.pin('#0d9f6e') })
          .bindPopup(this.routeSource() || 'Source')
          .addTo(this.layer);
        bounds.push([sla, sln]);
      }

      const dla = this.dstLat();
      const dln = this.dstLng();
      if (dla != null && dln != null) {
        L.marker([dla, dln], { icon: this.pin('#e11d48') })
          .bindPopup(this.routeDest() || 'Destination')
          .addTo(this.layer);
        bounds.push([dla, dln]);
      }

      if (bounds.length > 1) {
        this.map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
      } else if (bounds.length === 1) {
        this.map.setView(bounds[0], 14);
      }
      this.fixSize();
    });
  }

  private fetchRouteGeometry(sla: number, sln: number, dla: number, dln: number): void {
    this.busy.set(true);
    const url =
      `https://router.project-osrm.org/route/v1/driving/` +
      `${sln},${sla};${dln},${dla}?overview=full&geometries=geojson`;

    this.http.get<any>(url).subscribe({
      next: (res) => {
        this.busy.set(false);
        const route = res?.routes?.[0];
        const coords = route?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length > 1) {
          this.routeCoords = coords.map((c: number[]) => [c[1], c[0]] as [number, number]);
          const meters = route.distance ?? 0;
          this.totalKm.set(+(meters / 1000).toFixed(2));
          const secs = route.duration ?? 0;
          this.etaMin.set(Math.max(1, Math.round(secs / 60)));
        } else {
          this.routeCoords = [[sla, sln], [dla, dln]];
          this.totalKm.set(+this.haversineKm([sla, sln], [dla, dln]).toFixed(2));
        }
        this.recomputeDistances();
        this.msg.set('Route path loaded');
        this.redraw();
      },
      error: () => {
        this.busy.set(false);
        this.routeCoords = [[sla, sln], [dla, dln]];
        this.totalKm.set(+this.haversineKm([sla, sln], [dla, dln]).toFixed(2));
        this.recomputeDistances();
        this.msg.set('Straight path (routing server unavailable)');
        this.redraw();
      }
    });
  }

  private tryParseStoredPolyline(r: any): [number, number][] | null {
    const raw =
      r.routePolylineJson ||
      r.RoutePolylineJson ||
      r.polylineJson ||
      r.geometryJson;
    if (!raw) return null;
    try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (Array.isArray(parsed) && parsed.length > 1) {
        const first = parsed[0];
        if (Array.isArray(first) && first.length >= 2) {
          const a = Number(first[0]);
          const b = Number(first[1]);
          if (Math.abs(a) <= 90 && Math.abs(b) <= 180) {
            if (a > 20 && a < 40 && b > 60 && b < 80) {
              return parsed.map((p: number[]) => [Number(p[0]), Number(p[1])] as [number, number]);
            }
            return parsed.map((p: number[]) => [Number(p[1]), Number(p[0])] as [number, number]);
          }
        }
        if (parsed[0]?.lat != null) {
          return parsed.map((p: any) => [Number(p.lat), Number(p.lng)] as [number, number]);
        }
      }
    } catch { /* */ }
    return null;
  }

  setPickMode(mode: 'source' | 'dest' | 'idle'): void {
    this.pickMode.set(mode);
    this.planMsg.set(
      mode === 'source'
        ? 'Tap on map to set Pickup (A)'
        : mode === 'dest'
          ? 'Tap on map to set Drop-off (B)'
          : ''
    );
    this.planErr.set('');
  }

  private ensureMapClickHandler(): void {
    if (!this.map || this.mapClickBound) return;
    this.mapClickBound = true;
    this.map.on('click', (e: any) => {
      const mode = this.pickMode();
      if (mode === 'idle') return;
      const lat = e.latlng.lat as number;
      const lng = e.latlng.lng as number;
      this.zone.run(() => this.onMapPick(lat, lng, mode));
    });
  }

  private onMapPick(lat: number, lng: number, mode: 'source' | 'dest'): void {
    if (mode === 'source') {
      this.srcLat.set(lat);
      this.srcLng.set(lng);
      this.routeSource.set(`Pin A (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
      this.pickMode.set('dest');
      this.planMsg.set('Pickup set. Now tap map to set Drop-off (B)');
      this.reverseLabel(lat, lng, true);
    } else {
      this.dstLat.set(lat);
      this.dstLng.set(lng);
      this.routeDest.set(`Pin B (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
      this.pickMode.set('idle');
      this.planMsg.set('Drop-off set. Tap Find Drivers Now or Draw Route');
      this.reverseLabel(lat, lng, false);
    }
    this.redraw();
    this.saveMapState();
  }

  private reverseLabel(lat: number, lng: number, isSource: boolean): void {
    const url =
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`;
    this.http.get<any>(url, {
      headers: { 'Accept-Language': 'en' }
    }).subscribe({
      next: (r) => {
        const name = r?.display_name || '';
        if (!name) return;
        if (isSource) this.routeSource.set(name);
        else this.routeDest.set(name);
      },
      error: () => {}
    });
  }

  drawPlannedRoute(): void {
    const sla = this.srcLat();
    const sln = this.srcLng();
    const dla = this.dstLat();
    const dln = this.dstLng();
    if (sla == null || sln == null || dla == null || dln == null) {
      this.planErr.set('Please set Pickup and Drop-off pins first');
      return;
    }
    this.busy.set(true);
    this.planErr.set('');
    const url =
      `https://router.project-osrm.org/route/v1/driving/${sln},${sla};${dln},${dla}?overview=full&geometries=geojson`;
    this.http.get<any>(url).subscribe({
      next: (res) => {
        this.busy.set(false);
        const coords = res?.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length > 1) {
          this.routeCoords = coords.map((c: number[]) => [c[1], c[0]] as [number, number]);
          this.totalKm.set(+((res.routes[0].distance || 0) / 1000).toFixed(2));
        } else {
          this.routeCoords = [[sla, sln], [dla, dln]];
          this.totalKm.set(+this.haversineKm([sla, sln], [dla, dln]).toFixed(2));
        }
        this.recomputeDistances();
        this.redraw();
        this.planMsg.set(`Route drawn · ${this.totalKm()} km`);
      },
      error: () => {
        this.busy.set(false);
        this.routeCoords = [[sla, sln], [dla, dln]];
        this.totalKm.set(+this.haversineKm([sla, sln], [dla, dln]).toFixed(2));
        this.redraw();
        this.planMsg.set('Straight path (routing server unavailable)');
      }
    });
  }

  savePlannedAsRoute(): void {
    const sla = this.srcLat();
    const sln = this.srcLng();
    const dla = this.dstLat();
    const dln = this.dstLng();
    if (sla == null || sln == null || dla == null || dln == null) return;

    this.busy.set(true);
    this.planErr.set('');
    this.planMsg.set('');

    const scheduleDto = {
      monday: true, tuesday: true, wednesday: true, thursday: true,
      friday: true, saturday: true, sunday: true,
      isActive: true
    };

    const isDriver = this.isDriverRole();
    const payload: any = {
      sourceAddress: (this.routeSource() || `Map pin ${sla.toFixed(5)}, ${sln.toFixed(5)}`).slice(0, 450),
      destinationAddress: (this.routeDest() || `Map pin ${dla.toFixed(5)}, ${dln.toFixed(5)}`).slice(0, 450),
      sourceLatitude: sla,
      sourceLongitude: sln,
      destinationLatitude: dla,
      destinationLongitude: dln,
      preferredDepartureTime: '08:00',
      maximumTimeToleranceMinutes: 15,
      isDriverRoute: isDriver,
      routeType: isDriver ? 'Driver' : 'Passenger',
      isActive: true,
      availableSeats: isDriver ? 3 : 0,
      schedules: [scheduleDto],
      monday: true, tuesday: true, wednesday: true, thursday: true,
      friday: true, saturday: true, sunday: true
    };

    this.http.post<any>(`${this.api}/routes`, payload).subscribe({
      next: (r) => {
        this.busy.set(false);
        const id = r?.data?.id || r?.id;
        this.planMsg.set(id ? `Route saved (${String(id).slice(0, 8)}…)` : 'Route saved');
        this.http.get<any>(`${this.api}/routes/my`).subscribe({
          next: (rr) => {
            const d = rr?.data ?? rr;
            this.routes.set(Array.isArray(d) ? d : d?.items ?? []);
          }
        });
      },
      error: (e) => {
        this.busy.set(false);
        const err = e.error;
        let msg = err?.message || err?.title || 'Save route failed';
        if (err?.errors) {
          const parts: string[] = [];
          for (const k of Object.keys(err.errors)) {
            const v = err.errors[k];
            parts.push(`${k}: ${Array.isArray(v) ? v.join(', ') : v}`);
          }
          if (parts.length) msg = parts.join(' | ');
        }
        this.planErr.set(msg);
      }
    });
  }

  checkMatchesForPlanned(): void {
    const sla = this.srcLat();
    const sln = this.srcLng();
    const dla = this.dstLat();
    const dln = this.dstLng();
    if (sla == null || sln == null || dla == null || dln == null) return;

    this.busy.set(true);
    this.planErr.set('');
    this.planMatches.set([]);
    this.planMsg.set('Matching…');

    const today = new Date();
    const dateStr = today.toISOString().slice(0, 10);
    const scheduleDto = {
      monday: true, tuesday: true, wednesday: true, thursday: true,
      friday: true, saturday: true, sunday: true,
      isActive: true
    };
    const nowR = new Date();
    const hhR = String(nowR.getHours()).padStart(2, '0');
    const mmR = String(nowR.getMinutes()).padStart(2, '0');
    const routePayload: any = {
      sourceAddress: (this.routeSource() || 'Map source').slice(0, 450),
      destinationAddress: (this.routeDest() || 'Map destination').slice(0, 450),
      sourceLatitude: sla,
      sourceLongitude: sln,
      destinationLatitude: dla,
      destinationLongitude: dln,
      preferredDepartureTime: `${hhR}:${mmR}`,
      maximumTimeToleranceMinutes: 120,
      isDriverRoute: false,
      routeType: 'Passenger',
      isActive: true,
      availableSeats: 0,
      schedules: [scheduleDto],
      monday: true, tuesday: true, wednesday: true, thursday: true,
      friday: true, saturday: true, sunday: true
    };

    this.http.post<any>(`${this.api}/routes`, routePayload).subscribe({
      next: (rr) => {
        const route = rr?.data ?? rr;
        const routeId = route?.id || route?.routeId;
        if (!routeId) {
          this.busy.set(false);
          this.planErr.set('Route create failed');
          return;
        }
        const seats = Math.max(1, Math.min(8, Number(this.planSeats) || 1));
        this.http.post<any>(`${this.api}/ride-requests`, {
          routeId,
          travelDate: dateStr,
          preferredDepartureTime: '08:00:00',
          seatsNeeded: seats,
          timeToleranceMinutes: 120,
          genderPreference: Number(this.planGender) || 0
        }).subscribe({
          next: (reqRes) => {
            const req = reqRes?.data ?? reqRes;
            const reqId = req?.id || req?.rideRequestId;
            if (!reqId) {
              this.busy.set(false);
              this.planMsg.set('Request created');
              return;
            }
            this.http.get<any>(`${this.api}/ride-requests/${reqId}/matches`).subscribe({
              next: (m) => {
                this.busy.set(false);
                const d = m?.data ?? m;
                const list = Array.isArray(d) ? d : d?.items ?? d?.matches ?? [];
                this.planMatches.set(list);
                this.planRequestId = reqId;
                if (list.length) {
                  this.sound.play('matchFound');
                }
                this.planMsg.set(list.length ? `${list.length} driver match(es) found` : 'No matches for this map route');
              },
              error: () => {
                this.busy.set(false);
                this.planMsg.set('Request created — check My Requests');
              }
            });
          },
          error: (e) => {
            this.busy.set(false);
            const err = e.error;
            let msg = err?.message || 'Ride request failed';
            if (err?.errors) {
              msg = Object.keys(err.errors).map(k => `${k}: ${err.errors[k]}`).join(' | ');
            }
            this.planErr.set(msg);
          }
        });
      },
      error: (e) => {
        this.busy.set(false);
        const err = e.error;
        let msg = err?.message || err?.title || 'Could not create route for matching';
        if (err?.errors) {
          msg = Object.keys(err.errors).map(k => `${k}: ${Array.isArray(err.errors[k]) ? err.errors[k].join(', ') : err.errors[k]}`).join(' | ');
        }
        this.planErr.set(msg);
      }
    });
  }

  acceptPlanMatch(m: any): void {
    const matchId = m.matchId || m.id;
    if (!matchId) {
      this.planErr.set('Missing match id');
      return;
    }

    this.sound.play('bookClick');
    this.busy.set(true);
    this.planErr.set('');
    this.planMsg.set('');

    this.http.post<any>(`${this.api}/ride-requests/matches/${matchId}/respond`, {
      accept: true
    }).subscribe({
      next: (response) => {
        if (response?.success === false) {
          this.busy.set(false);
          this.planErr.set(response.message || 'Accept failed');
          return;
        }

        const rideData = response?.data ?? response;
        const rideId = rideData?.rideId || rideData?.id;

        if (!rideId) {
          this.busy.set(false);
          this.planErr.set('Match accepted, but the ride ID was not returned.');
          return;
        }

        this.planMatches.update(list =>
          list.filter((x: any) => (x.matchId || x.id) !== matchId)
        );

        this.planMsg.set(
          rideData?.isSharedTrip
            ? 'Shared ride joined — opening ride details…'
            : 'Match accepted — opening ride details…'
        );

        this.busy.set(false);

        this.router.navigate([
          '/app/rides/lifecycle',
          String(rideId)
        ]);
      },
      error: (e: any) => {
        this.busy.set(false);
        this.planErr.set(e.error?.message || 'Accept failed');
      }
    });
  }

  trackPlan(m: any): string {
    return String(m.matchId || m.id || m.matchedUserId || Math.random());
  }

  loadRouteOnMap(): void {
    const r = this.routes().find((x) => String(x.id) === String(this.selectedRouteId));
    if (!r) return;

    this.routeSource.set(r.sourceAddress || '');
    this.routeDest.set(r.destinationAddress || '');
    const sla = r.sourceLatitude != null ? Number(r.sourceLatitude) : null;
    const sln = r.sourceLongitude != null ? Number(r.sourceLongitude) : null;
    const dla = r.destinationLatitude != null ? Number(r.destinationLatitude) : null;
    const dln = r.destinationLongitude != null ? Number(r.destinationLongitude) : null;

    this.srcLat.set(sla);
    this.srcLng.set(sln);
    this.dstLat.set(dla);
    this.dstLng.set(dln);

    if (sla == null || sln == null || dla == null || dln == null) {
      this.err.set('Route missing coordinates');
      return;
    }

    const stored = this.tryParseStoredPolyline(r);
    if (stored && stored.length > 1) {
      this.routeCoords = stored;
      this.totalKm.set(+this.pathLengthKm(stored).toFixed(2));
      this.recomputeDistances();
      this.msg.set('Route path loaded (saved polyline)');
      this.redraw();
    } else {
      this.fetchRouteGeometry(sla, sln, dla, dln);
    }
  }

  useMyLocation(): void {
    this.err.set('');
    this.msg.set('');
    this.currentPlaceName.set('');

    if (!navigator.geolocation) {
      this.err.set('Geolocation not supported in this browser');
      return;
    }

    this.busy.set(true);
    this.msg.set('Getting GPS…');

    const onOk = (pos: GeolocationPosition) => {
      this.zone.run(() => {
        this.applyMyPosition(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
        this.msg.set(`You are here (±${Math.round(pos.coords.accuracy || 0)} m)`);
        this.busy.set(false);
        void this.pushLocationToHub();
        this.http.get<any>(`${this.api}/geo/reverse`, {
          params: { lat: String(this.lat()), lng: String(this.lng()) }
        }).subscribe({
          next: (r) => {
            const d = r?.data ?? r;
            const name =
              d?.displayName || d?.DisplayName || d?.address || d?.formattedAddress ||
              `${this.lat()}, ${this.lng()}`;
            this.currentPlaceName.set(String(name));
          },
          error: () => {
            this.currentPlaceName.set(`${this.lat()?.toFixed(5)}, ${this.lng()?.toFixed(5)}`);
          }
        });
      });
    };

    const onErr = (err: GeolocationPositionError) => {
      this.zone.run(() => {
        this.busy.set(false);
        if (err?.code === 1) {
          this.err.set('Location permission denied — Allow location in browser settings.');
        } else if (err?.code === 3) {
          this.err.set('GPS timeout — try outdoors / retry.');
        } else {
          this.err.set('Location unavailable — check device GPS.');
        }
      });
    };

    navigator.geolocation.getCurrentPosition(
      onOk,
      () => {
        navigator.geolocation.getCurrentPosition(
          onOk,
          onErr,
          { enableHighAccuracy: false, timeout: 15000, maximumAge: 30000 }
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }

  private applyMyPosition(latitude: number, longitude: number, accuracy?: number): void {
    const la = +Number(latitude).toFixed(6);
    const ln = +Number(longitude).toFixed(6);
    this.lat.set(la);
    this.lng.set(ln);
    this.recomputeDistances();
    this.redraw();
    if (this.map) {
      try {
        this.map.setView([la, ln], Math.max(this.map.getZoom?.() || 14, 14));
        this.map.invalidateSize?.(true);
      } catch { /* */ }
    }
  }

  private async pushLocationToHub(): Promise<void> {
    const rideId = this.selectedRideId;
    const la = this.lat();
    const ln = this.lng();
    if (!rideId || la == null || ln == null) return;
    try {
      await this.signalR.sendLocation(rideId, la, ln, 20);
    } catch { /* */ }
  }

  private clearPushTimer(): void {
    if (this.pushTimer) {
      clearInterval(this.pushTimer);
      this.pushTimer = null;
    }
  }

  toggleLiveTrack(): void {
    if (this.liveTrack()) {
      this.stopLiveTrack();
      this.msg.set('Live track stopped');
      return;
    }
    this.startLiveTrack(true);
  }

  private startLiveTrack(fromButton: boolean): void {
    if (!navigator.geolocation) {
      this.err.set('Geolocation not supported');
      return;
    }
    if (this.watchId != null) return;

    this.liveTrack.set(true);
    if (fromButton) {
      this.msg.set('Live tracking on — your pin moves in real time');
    }

    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        this.zone.run(() => {
          this.applyMyPosition(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
          void this.pushLocationToHub();
        });
      },
      (err: GeolocationPositionError) => {
        this.zone.run(() => {
          if (err?.code === 1) this.err.set('Location permission denied.');
          else this.err.set('Live GPS error — Use my location again.');
          this.stopLiveTrack();
        });
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 }
    );

    this.clearPushTimer();
    this.pushTimer = setInterval(() => {
      void this.pushLocationToHub();
    }, 5000);
  }

  private stopLiveTrack(): void {
    if (this.watchId != null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
    this.clearPushTimer();
    this.liveTrack.set(false);
  }

  shareToServer(): void {
    if (this.lat() == null || this.lng() == null) return;
    this.busy.set(true);
    this.http.post<any>(`${this.api}/locations/me`, {
      latitude: this.lat(),
      longitude: this.lng(),
      accuracyMeters: 20,
      shareMode: 2
    }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.msg.set(r?.message || 'Location shared');
      },
      error: (e) => {
        this.busy.set(false);
        this.err.set(e.error?.message || 'Share failed');
      }
    });
  }

  rideLabel(ride: any): string {
    const s = ride.sourceAddress || ride.route?.sourceAddress || ride.pickupAddress || 'Ride';
    const st = ride.status || '';
    const short = String(s).length > 28 ? String(s).slice(0, 28) + '…' : String(s);
    return `${short} (${st})`;
  }

  private applyRideRouteToMap(ride: any): void {
    if (!ride) return;
    const sla = Number(
      ride.sourceLatitude ?? ride.srcLat ?? ride.pickupLat ?? ride.route?.sourceLatitude
    );
    const sln = Number(
      ride.sourceLongitude ?? ride.srcLng ?? ride.pickupLng ?? ride.route?.sourceLongitude
    );
    const dla = Number(
      ride.destinationLatitude ?? ride.dstLat ?? ride.dropoffLat ?? ride.route?.destinationLatitude
    );
    const dln = Number(
      ride.destinationLongitude ?? ride.dstLng ?? ride.dropoffLng ?? ride.route?.destinationLongitude
    );
    if (!Number.isFinite(sla) || !Number.isFinite(sln) || !Number.isFinite(dla) || !Number.isFinite(dln)) {
      const src = String(ride.sourceAddress || ride.route?.sourceAddress || '');
      const match = this.routes().find((r: any) =>
        src && String(r.sourceAddress || '').includes(src.slice(0, 18))
      );
      if (match && typeof (this as any).loadRouteOnMap === 'function') {
        this.selectedRouteId = String(match.id);
        (this as any).loadRouteOnMap();
      }
      return;
    }
    this.srcLat.set(sla);
    this.srcLng.set(sln);
    this.dstLat.set(dla);
    this.dstLng.set(dln);
    this.routeSource.set(String(ride.sourceAddress || ride.route?.sourceAddress || 'Pickup'));
    this.routeDest.set(String(ride.destinationAddress || ride.route?.destinationAddress || 'Drop-off'));
    this.busy.set(true);
    const url =
      `https://router.project-osrm.org/route/v1/driving/${sln},${sla};${dln},${dla}?overview=full&geometries=geojson`;
    this.http.get<any>(url).subscribe({
      next: (res) => {
        this.busy.set(false);
        const coords = res?.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length > 1) {
          this.routeCoords = coords.map((c: number[]) => [c[1], c[0]] as [number, number]);
          const meters = res.routes[0].distance || 0;
          this.totalKm.set(+(meters / 1000).toFixed(2));
        } else {
          this.routeCoords = [[sla, sln], [dla, dln]];
          this.totalKm.set(+this.haversineKm([sla, sln], [dla, dln]).toFixed(2));
        }
        this.recomputeDistances();
        this.redraw();
        this.msg.set('Ride route restored on map');
        this.saveMapState();
      },
      error: () => {
        this.busy.set(false);
        this.routeCoords = [[sla, sln], [dla, dln]];
        this.totalKm.set(+this.haversineKm([sla, sln], [dla, dln]).toFixed(2));
        this.recomputeDistances();
        this.redraw();
      }
    });
  }

  async onRideSelect(): Promise<void> {
    this.subs.forEach(s => s.unsubscribe());
    this.subs = [];
    this.peerLat.set(null);
    this.peerLng.set(null);
    this.peerRole.set('');
    this.err.set('');

    if (this.lastJoinedRide && this.lastJoinedRide !== this.selectedRideId) {
      try { await this.signalR.leaveRide(this.lastJoinedRide); } catch { /* */ }
      this.lastJoinedRide = null;
    }

    const id = this.selectedRideId;
    if (!id) {
      this.selectedRideStatus.set('');
      this.msg.set('Active ride cleared');
      return;
    }
    const ride = this.activeRides().find((x: any) => String(x.id) === String(id));
    this.selectedRideStatus.set(String(ride?.status || ride?.Status || ''));
    this.persistRideId(id);
    this.applyRideRouteToMap(ride);

    try {
      await this.signalR.connect();
      await this.signalR.joinRide(id);
      this.lastJoinedRide = id;
      this.msg.set('Joined ride hub — live tracking active');
      this.startPeerPoll(id);

      this.subs.push(
        this.signalR.location$.subscribe((e) => {
          if (String(e.rideId) !== String(id)) return;
          const myId = this.myUserId();
          if (myId && String(e.userId) === String(myId)) return;
          this.peerLat.set(e.latitude);
          this.peerLng.set(e.longitude);
          this.peerRole.set(e.role || '');
          this.msg.set('Peer location received — purple pin on map');
          this.redraw();
          this.recomputeDistances();
          this.redraw();
        })
      );

      this.tryLoadPeerFromApi(id);

      if (this.lat() == null) {
        this.useMyLocationThenLive();
      } else {
        this.stopLiveTrack();
        this.startLiveTrack(false);
        void this.pushLocationToHub();
      }
    } catch (e: any) {
      this.err.set(e?.message || 'Could not join ride hub');
    }
  }

  private useMyLocationThenLive(): void {
    if (!navigator.geolocation) {
      this.startLiveTrack(false);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.zone.run(() => {
          this.applyMyPosition(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
          this.startLiveTrack(false);
          void this.pushLocationToHub();
        });
      },
      () => {
        this.zone.run(() => this.startLiveTrack(false));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
    );
  }

  private tryLoadPeerFromApi(rideId: string): void {
    this.http.get<any>(`${this.api}/rides/${rideId}`).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        const myId = this.myUserId();
        const parts = d?.participants || d?.rideParticipants || [];
        if (!Array.isArray(parts)) return;
        for (const p of parts) {
          const uid = p.userId || p.UserId || p.id;
          if (myId && String(uid) === String(myId)) continue;
          const la = p.latitude ?? p.lastLatitude ?? p.lat;
          const ln = p.longitude ?? p.lastLongitude ?? p.lng;
          if (la != null && ln != null) {
            this.peerLat.set(Number(la));
            this.peerLng.set(Number(ln));
            this.peerRole.set(p.role || p.Role || '');
            this.redraw();
            break;
          }
        }
      },
      error: () => {}
    });
  }

  private peerPoll: ReturnType<typeof setInterval> | null = null;

  private startPeerPoll(rideId: string): void {
    this.stopPeerPoll();
    this.peerPoll = setInterval(() => {
      void this.pushLocationToHub();
    }, 4000);
  }

  private stopPeerPoll(): void {
    if (this.peerPoll) {
      clearInterval(this.peerPoll);
      this.peerPoll = null;
    }
  }

  loadNearby(): void {
    if (!this.isPassengerView() || this.lat() == null) return;
    this.busy.set(true);
    this.http.get<any>(`${this.api}/locations/nearby-drivers`, {
      params: {
        lat: String(this.lat()),
        lng: String(this.lng()),
        radiusKm: '10'
      }
    }).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.nearby.set(Array.isArray(d) ? d : d?.items ?? []);
        this.busy.set(false);
      },
      error: () => {
        this.busy.set(false);
        this.msg.set('Nearby list optional');
      }
    });
  }
}