import {
  Component, OnInit, OnDestroy, AfterViewInit,
  inject, signal, ElementRef, ViewChild, NgZone
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { SignalRService } from '../../core/services/signalr.service';
import { SoundService } from '../../core/services/sound.service';
import { LocationStateService } from '../../core/services/location-state.service';
import { environment } from '../../../environments/environment';

declare const L: any;
declare const google: any;

interface PlaceSuggestion {
  label: string;
  subLabel?: string;
  placeId?: string;
  placeObj?: any;
  lat?: number;
  lng?: number;
}

@Component({
  selector: 'app-dashboard-home',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
<div class="dash">
  <header class="hello">
    <h1>Welcome back, {{ firstName() }}</h1>
    <p>Here's what's happening with your rides today.</p>
  </header>

  @if (walletBalance() < minRequiredWallet) {
    <div class="banner err wallet-alert-bar">
      <span>
        <strong>Wallet Balance: Rs. {{ walletBalance() | number:'1.0-0' }}</strong> — Minimum <b>Rs. 2,000</b> is required for both drivers and passengers before starting, going online, or booking a ride.
      </span>
      <a routerLink="/app/wallet" class="btn green-xs" style="text-decoration:none;">Top Up Wallet →</a>
    </div>
  }

  <!-- TOP SUMMARY CARDS -->
  <div class="grid" [class.driver-grid]="isDriver()">
    <!-- Card 1: Availability -->
    <section class="card">
      <div class="ico">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2"><circle cx="12" cy="12" r="3"/><path d="M7.5 7.5a6.5 6.5 0 0 1 9 0M5 5a10 10 0 0 1 14 0"/></svg>
      </div>
      <div class="c-body">
        <h3>Availability</h3>
        @if (isDriver()) {
          <div class="avail-row">
            <span class="online" [class.off]="!available()">{{ available() ? 'Online' : 'Offline' }}</span>
            <button
              type="button"
              class="rs-switch"
              [class.on]="available()"
              (click)="toggleAvail()"
              [disabled]="busy()"
              role="switch"
              [attr.aria-checked]="available()"
              aria-label="Availability">
              <span class="knob"></span>
            </button>
          </div>
        } @else {
          <div class="online">Active Commuter</div>
          <div class="cs">Wallet: Rs. {{ walletBalance() | number:'1.0-0' }} · <a routerLink="/app/wallet" class="lnk">Top Up</a></div>
        }
      </div>
    </section>

    <!-- Card 2: Vehicle (Driver) OR Profile Card (Passenger) -->
    @if (isDriver()) {
      <section class="card">
        <div class="ico">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2"><path d="M5 17h14"/><path d="M7 17l1.4-5.5a2 2 0 0 1 1.9-1.5h5.4a2 2 0 0 1 1.9 1.5L19 17"/><circle cx="8.5" cy="17" r="1.4"/><circle cx="15.5" cy="17" r="1.4"/></svg>
        </div>
        <div class="c-body">
          <h3>Vehicle</h3>
          @if (vehicle()) {
            <div class="big">{{ vehicle()!.make }} {{ vehicle()!.model }}</div>
            <div class="cs">{{ vehicle()!.registrationNumber }} · <a routerLink="/app/vehicles" class="lnk">Details</a></div>
          } @else {
            <a routerLink="/app/vehicles" class="lnk">Add vehicle →</a>
          }
        </div>
      </section>
    } @else {
      <section class="card">
        <div class="ico">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.8-4 14.2-4 16 0"/></svg>
        </div>
        <div class="c-body">
          <h3>Profile</h3>
          <div class="big">{{ fullName() }}</div>
          <div class="cs">Passenger · <a routerLink="/app/profile" class="lnk">Edit Profile →</a></div>
        </div>
      </section>
    }

    <!-- Card 3: Vehicle (Passenger only) -->
    @if (!isDriver()) {
      <section class="card">
        <div class="ico">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2"><path d="M5 17h14"/><path d="M7 17l1.4-5.5a2 2 0 0 1 1.9-1.5h5.4a2 2 0 0 1 1.9 1.5L19 17"/><circle cx="8.5" cy="17" r="1.4"/><circle cx="15.5" cy="17" r="1.4"/></svg>
        </div>
        <div class="c-body">
          <h3>Vehicle</h3>
          <div class="big">Matched Car</div>
          <div class="cs">Assigned on driver booking</div>
        </div>
      </section>
    }

    <!-- Card 4: Rides -->
    <section class="card">
      <div class="ico">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
      </div>
      <div class="c-body">
        <h3>Rides &amp; Wallet</h3>
        <div class="big num">
          {{ rides().length }} Rides
          <a routerLink="/app/wallet" class="lnk">Rs. {{ walletBalance() | number:'1.0-0' }} →</a>
        </div>
      </div>
    </section>
  </div>

  <!-- ===================================================================== -->
  <!-- PASSENGER DASHBOARD: MATCHED GLASS BANNER -> HORIZONTAL MAP -> ROUTE  -->
  <!-- ===================================================================== -->
  @if (!isDriver()) {
    <div class="pax-hub">
      <section class="find-banner-glass">
        <div class="fb-left">
          <div class="ico">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          </div>
          <h2>Find Ride</h2>
        </div>
        <div class="gps-actions">
          <button type="button" class="btn green-sm" (click)="useMyLocation()" [disabled]="mapBusy()">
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
          <button type="button" class="btn green-sm" (click)="shareToServer()" [disabled]="lat()==null || mapBusy()">
            Share GPS
          </button>
        </div>
      </section>

      <section class="map-card">
        <div class="map-shell" #shell>
          <div #mapEl class="map-root"></div>
        </div>

        <div class="map-top-bar">
          <div class="live-pill">
            <span class="pulse-dot" [class.active]="liveTrack()"></span>
            <span>{{ liveTrack() ? 'Live GPS Sharing ON' : 'Find Ride & Live Map' }}</span>
          </div>
          <div class="km-pill">
            <span>{{ mapProvider() === 'google' ? 'Google Maps' : 'Leaflet Map' }}</span>
            @if (totalKm() != null) { <span>· {{ totalKm() | number:'1.1-2' }} km</span> }
          </div>
        </div>

        <div class="legend-pill">
          <span><i class="dot g"></i> Pickup (A)</span>
          <span><i class="dot d"></i> Drop-off (B)</span>
          <span><i class="dot m"></i> You</span>
          <span><i class="dot drv"></i> Driver</span>
          <span><i class="ring-red"></i> Match Radius</span>
          <span><i class="line-blue"></i> Route</span>
        </div>
      </section>

      <section class="builder-card">
        @if (mapMsg()) { <div class="banner ok">{{ mapMsg() }}</div> }
        @if (mapErr()) { <div class="banner err">{{ mapErr() }}</div> }

        <div class="builder-grid">
          <div class="b-col">
            <div class="col-title">Plan Route &amp; Find Drivers</div>

            <div class="place-search-group">
              <div class="ps-wrap">
                <div class="ps-input-row">
                  <span class="badge-a">A</span>
                  <input
                    class="ps-inp"
                    type="text"
                    [(ngModel)]="sourceQuery"
                    (ngModelChange)="onPlaceInput($event, 'source')"
                    (keyup.enter)="searchPlaces('source')"
                    placeholder="Search pickup place (e.g. G-8 Markaz, Islamabad)…" />
                  @if (sourceQuery) {
                    <button type="button" class="ps-clr" (click)="clearPlaceInput('source')" title="Clear">✕</button>
                  }
                  <button
                    type="button"
                    class="ps-gps-btn"
                    (click)="useCurrentGpsAsSource()"
                    [disabled]="mapBusy()"
                    title="Use current GPS location as pickup">
                    Current GPS
                  </button>
                  <button type="button" class="ps-go" (click)="searchPlaces('source')">Search</button>
                </div>
                @if (searchingSource() || sourceSuggestions().length) {
                  <div class="ps-dropdown">
                    @if (searchingSource()) {
                      <div class="ps-loading">Searching places…</div>
                    }
                    @for (item of sourceSuggestions(); track item.placeId || item.label + $index) {
                      <button type="button" class="ps-opt" (mousedown)="selectPlaceSuggestion(item, 'source')">
                        <span class="pin-svg" aria-hidden="true">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2.2"><path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>
                        </span>
                        <span class="ps-txt">
                          <strong>{{ item.label }}</strong>
                          @if (item.subLabel) { <small>{{ item.subLabel }}</small> }
                        </span>
                      </button>
                    }
                  </div>
                }
              </div>

              <div class="ps-wrap">
                <div class="ps-input-row">
                  <span class="badge-b">B</span>
                  <input
                    class="ps-inp"
                    type="text"
                    [(ngModel)]="destQuery"
                    (ngModelChange)="onPlaceInput($event, 'dest')"
                    (keyup.enter)="searchPlaces('dest')"
                    placeholder="Search drop-off place (e.g. F-10 Markaz, Islamabad)…" />
                  @if (destQuery) {
                    <button type="button" class="ps-clr" (click)="clearPlaceInput('dest')" title="Clear">✕</button>
                  }
                  <button type="button" class="ps-go" (click)="searchPlaces('dest')">Search</button>
                </div>
                @if (searchingDest() || destSuggestions().length) {
                  <div class="ps-dropdown">
                    @if (searchingDest()) {
                      <div class="ps-loading">Searching places…</div>
                    }
                    @for (item of destSuggestions(); track item.placeId || item.label + $index) {
                      <button type="button" class="ps-opt" (mousedown)="selectPlaceSuggestion(item, 'dest')">
                        <span class="pin-svg" aria-hidden="true">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2.2"><path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>
                        </span>
                        <span class="ps-txt">
                          <strong>{{ item.label }}</strong>
                          @if (item.subLabel) { <small>{{ item.subLabel }}</small> }
                        </span>
                      </button>
                    }
                  </div>
                }
              </div>
            </div>

            <div class="pin-selector">
              <button
                type="button"
                class="pin-btn"
                [class.on]="pickMode()==='source'"
                (click)="setPickMode('source')">
                <span class="badge-a">A</span>
                <span>{{ pickMode()==='source' ? 'Tap map for Pickup…' : 'Tap Map: Pickup' }}</span>
              </button>
              <button
                type="button"
                class="pin-btn"
                [class.on]="pickMode()==='dest'"
                (click)="setPickMode('dest')">
                <span class="badge-b">B</span>
                <span>{{ pickMode()==='dest' ? 'Tap map for Drop-off…' : 'Tap Map: Drop-off' }}</span>
              </button>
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
              [disabled]="srcLat()==null || dstLat()==null || mapBusy()">
              {{ mapBusy() ? 'Searching Drivers…' : 'Find Drivers Now' }}
            </button>

            <div class="row2">
              <button
                type="button"
                class="btn primary"
                (click)="drawPlannedRoute()"
                [disabled]="srcLat()==null || dstLat()==null || mapBusy()">
                Draw Route
              </button>
              <button
                type="button"
                class="btn primary"
                (click)="savePlannedAsRoute()"
                [disabled]="srcLat()==null || dstLat()==null || mapBusy()">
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
                      [disabled]="mapBusy()">
                      Book
                    </button>
                  </div>
                }
              </div>
            }
          </div>

          <div class="b-col">
            <div class="col-title">Saved Routes &amp; Live Tracking</div>

            <label class="lbl">
              Load Saved Route on Map
              <select class="inp" [(ngModel)]="selectedRouteId" name="rt" (ngModelChange)="loadRouteOnMap()">
                <option value="">Choose a saved route…</option>
                @for (r of routes(); track r.id) {
                  <option [value]="r.id">{{ r.sourceAddress }} → {{ r.destinationAddress }}</option>
                }
              </select>
            </label>

            <label class="lbl" style="margin-top:0.65rem">
              Active / Matched Ride (Driver Live Car)
              <select
                class="inp"
                [(ngModel)]="selectedRideId"
                name="ride"
                (ngModelChange)="onRideSelect()">
                <option value="">Select matched / active ride…</option>
                @for (ride of activeRides(); track ride.id) {
                  <option [value]="ride.id">{{ rideLabel(ride) }}</option>
                }
              </select>
            </label>

            @if (selectedRideId) {
              <div class="peer-box" [class.on]="peerLat()!=null">
                @if (peerLat()!=null) {
                  <strong>Driver Live on Map</strong>
                  <span>{{ peerLat() | number:'1.4-5' }}, {{ peerLng() | number:'1.4-5' }}
                    @if (peerDistKm() != null) { · {{ peerDistKm()! | number:'1.1-2' }} km (~{{ peerEtaMin() }} min) }
                  </span>
                } @else {
                  <strong>Waiting for driver GPS…</strong>
                  <span>Keep <b>Live Track</b> ON so your driver sees your live pin.</span>
                }
              </div>
            }

            <div class="nearby-box">
              <div class="nb-head">
                <strong>Nearby Drivers (10 km)</strong>
                <button type="button" class="btn green-xs" (click)="loadNearby()" [disabled]="lat()==null || mapBusy()">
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

            @if (currentPlaceName()) {
              <div class="cur-place">
                <span class="cp-lbl">CURRENT GPS ADDRESS</span>
                <strong class="cp-val">{{ currentPlaceName() }}</strong>
              </div>
            }
          </div>
        </div>
      </section>
    </div>
  }

  <!-- ===================================================================== -->
  <!-- DRIVER DASHBOARD: LEFT ROUTE CARD + RIGHT LIVE MAP                    -->
  <!-- ===================================================================== -->
  @if (isDriver()) {
    <div class="driver-split-app">
      <section class="split-map-stage">
        <div class="map-shell" #shell>
          <div #mapEl class="map-root"></div>
        </div>

        <div class="map-top-bar">
          <div class="live-pill">
            <span class="pulse-dot" [class.active]="liveTrack()"></span>
            <span>{{ liveTrack() ? 'Live Driver GPS ON' : 'Driver Corridor & Live Map' }}</span>
          </div>
          <a routerLink="/app/rides/lifecycle" class="routes-pill">
            {{ mapProvider() === 'google' ? 'Google Maps' : 'Leaflet' }}
            @if (totalKm() != null) { · {{ totalKm() | number:'1.1-2' }} km }
          </a>
        </div>

        <div class="legend-pill">
          <span><i class="dot g"></i> Start (A)</span>
          <span><i class="dot d"></i> End (B)</span>
          <span><i class="dot drv"></i> You (Driver)</span>
          <span><i class="dot peer"></i> Passenger</span>
          <span><i class="ring-red"></i> Corridor Radius</span>
          <span><i class="line-blue"></i> Route</span>
        </div>
      </section>

      <section class="split-control-sheet">
        <div class="sheet-handle"></div>

        <div class="gps-strip">
          <button type="button" class="btn green-sm" (click)="useMyLocation()" [disabled]="mapBusy()">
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
          <button type="button" class="btn green-sm" (click)="shareToServer()" [disabled]="lat()==null || mapBusy()">
            Share GPS
          </button>
        </div>

        <div class="seg-tabs">
          <button type="button" [class.on]="driverTab()==='corridor'" (click)="driverTab.set('corridor')">
            Set Corridor
          </button>
          <button type="button" [class.on]="driverTab()==='active'" (click)="driverTab.set('active')">
            Live Ride
            @if (selectedRideId) { <span class="mini-dot"></span> }
          </button>
          <button type="button" [class.on]="driverTab()==='saved'" (click)="driverTab.set('saved')">
            Saved Routes
          </button>
        </div>

        @if (mapMsg()) { <div class="banner ok">{{ mapMsg() }}</div> }
        @if (mapErr()) { <div class="banner err">{{ mapErr() }}</div> }

        @if (driverTab() === 'corridor') {
          <div class="tab-body">
            <div class="place-search-group">
              <div class="ps-wrap">
                <div class="ps-input-row">
                  <span class="badge-a">A</span>
                  <input
                    class="ps-inp"
                    type="text"
                    [(ngModel)]="sourceQuery"
                    (ngModelChange)="onPlaceInput($event, 'source')"
                    (keyup.enter)="searchPlaces('source')"
                    placeholder="Search Start place (e.g. Faizabad, F-10)…" />
                  @if (sourceQuery) {
                    <button type="button" class="ps-clr" (click)="clearPlaceInput('source')" title="Clear">✕</button>
                  }
                  <button type="button" class="ps-go" (click)="searchPlaces('source')">Search</button>
                </div>
                @if (searchingSource() || sourceSuggestions().length) {
                  <div class="ps-dropdown">
                    @if (searchingSource()) {
                      <div class="ps-loading">Searching places…</div>
                    }
                    @for (item of sourceSuggestions(); track item.placeId || item.label + $index) {
                      <button type="button" class="ps-opt" (mousedown)="selectPlaceSuggestion(item, 'source')">
                        <span class="pin-svg" aria-hidden="true">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2.2"><path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>
                        </span>
                        <span class="ps-txt">
                          <strong>{{ item.label }}</strong>
                          @if (item.subLabel) { <small>{{ item.subLabel }}</small> }
                        </span>
                      </button>
                    }
                  </div>
                }
              </div>

              <div class="ps-wrap">
                <div class="ps-input-row">
                  <span class="badge-b">B</span>
                  <input
                    class="ps-inp"
                    type="text"
                    [(ngModel)]="destQuery"
                    (ngModelChange)="onPlaceInput($event, 'dest')"
                    (keyup.enter)="searchPlaces('dest')"
                    placeholder="Search End place (e.g. Giga Mall, DHA 2)…" />
                  @if (destQuery) {
                    <button type="button" class="ps-clr" (click)="clearPlaceInput('dest')" title="Clear">✕</button>
                  }
                  <button type="button" class="ps-go" (click)="searchPlaces('dest')">Search</button>
                </div>
                @if (searchingDest() || destSuggestions().length) {
                  <div class="ps-dropdown">
                    @if (searchingDest()) {
                      <div class="ps-loading">Searching places…</div>
                    }
                    @for (item of destSuggestions(); track item.placeId || item.label + $index) {
                      <button type="button" class="ps-opt" (mousedown)="selectPlaceSuggestion(item, 'dest')">
                        <span class="pin-svg" aria-hidden="true">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2.2"><path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>
                        </span>
                        <span class="ps-txt">
                          <strong>{{ item.label }}</strong>
                          @if (item.subLabel) { <small>{{ item.subLabel }}</small> }
                        </span>
                      </button>
                    }
                  </div>
                }
              </div>
            </div>

            <div class="pin-selector">
              <button
                type="button"
                class="pin-btn"
                [class.on]="pickMode()==='source'"
                (click)="setPickMode('source')">
                <span class="badge-a">A</span>
                <span>{{ pickMode()==='source' ? 'Tap map for Start…' : 'Tap Map: Start' }}</span>
              </button>
              <button
                type="button"
                class="pin-btn"
                [class.on]="pickMode()==='dest'"
                (click)="setPickMode('dest')">
                <span class="badge-b">B</span>
                <span>{{ pickMode()==='dest' ? 'Tap map for End…' : 'Tap Map: End' }}</span>
              </button>
            </div>

            <div class="row2">
              <label class="lbl">
                Departure Time
                <input class="inp" type="time" [(ngModel)]="depTime" name="depTime" />
              </label>
              <label class="lbl">
                Available Seats
                <input class="inp" type="number" min="1" max="8" [(ngModel)]="driverSeats" name="driverSeats" />
              </label>
            </div>

            <button
              type="button"
              class="btn primary full"
              (click)="saveCorridorRoute()"
              [disabled]="srcLat()==null || dstLat()==null || mapBusy()">
              {{ mapBusy() ? 'Saving Corridor…' : 'Save Corridor Route' }}
            </button>

            <button
              type="button"
              class="btn primary full-outline"
              (click)="drawCorridorRoute()"
              [disabled]="srcLat()==null || dstLat()==null || mapBusy()">
              Draw Road Corridor on Map
            </button>
          </div>
        }

        @if (driverTab() === 'active') {
          <div class="tab-body">
            <label class="lbl">
              Active Ride (Passenger Live Pin)
              <select
                class="inp"
                [(ngModel)]="selectedRideId"
                name="ride"
                (ngModelChange)="onRideSelect()">
                <option value="">Select active ride…</option>
                @for (ride of activeRides(); track ride.id) {
                  <option [value]="ride.id">{{ rideLabel(ride) }}</option>
                }
              </select>
            </label>

            @if (selectedRideId) {
              <div class="peer-box" [class.on]="peerLat()!=null">
                @if (peerLat()!=null) {
                  <strong>Passenger Live on Map</strong>
                  <span>{{ peerLat() | number:'1.4-5' }}, {{ peerLng() | number:'1.4-5' }}
                    @if (peerDistKm() != null) { · {{ peerDistKm()! | number:'1.1-2' }} km (~{{ peerEtaMin() }} min) }
                  </span>
                } @else {
                  <strong>Waiting for passenger location…</strong>
                  <span>Keep <b>Live Track</b> ON so your passenger sees your car on the map.</span>
                }
              </div>
            }

            @if (currentPlaceName()) {
              <div class="cur-place">
                <span class="cp-lbl">CURRENT DRIVER GPS</span>
                <strong class="cp-val">{{ currentPlaceName() }}</strong>
              </div>
            }
          </div>
        }

        @if (driverTab() === 'saved') {
          <div class="tab-body">
            <label class="lbl">
              Preview Saved Corridor on Map
              <select class="inp" [(ngModel)]="selectedRouteId" name="rt" (ngModelChange)="loadRouteOnMap()">
                <option value="">Choose saved corridor…</option>
                @for (r of routes(); track r.id) {
                  <option [value]="r.id">{{ r.sourceAddress }} → {{ r.destinationAddress }}</option>
                }
              </select>
            </label>

            @if (selectedRouteId && srcLat() != null && dstLat() != null) {
              <button
                type="button"
                class="btn primary full"
                style="margin-top:0.65rem"
                (click)="drawCorridorRoute()"
                [disabled]="mapBusy()">
                Highlight Corridor on Map
              </button>
            }
          </div>
        }
      </section>
    </div>
  }
</div>
  `,
  styles: [`
*, *::before, *::after { box-sizing: border-box; }
.dash { max-width: 1320px; width: 100%; overflow-x: hidden; }
.hello { margin-bottom: 0.75rem; display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.4rem; }
.hello h1 { margin: 0; font-size: 1.32rem; font-weight: 800; letter-spacing: -.02em; }
.hello p { margin: 0; color: #64748b; font-size: 0.84rem; }

.wallet-alert-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.65rem; width: 100%; }
.grid.driver-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
@media (max-width: 1050px) { .grid, .grid.driver-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 520px) { .grid, .grid.driver-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.5rem; } }

.card {
  display: flex; align-items: center; gap: 0.65rem; background: rgba(255,255,255,.88);
  backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(255,255,255,.95); border-radius: 14px; padding: 0.6rem 0.75rem;
  box-shadow: 0 6px 20px rgba(15,23,42,.06); transition: transform .15s ease, box-shadow .15s ease;
  min-width: 0; width: 100%;
}
.card:hover { transform: translateY(-2px); box-shadow: 0 10px 26px rgba(15,23,42,.1); }
.ico {
  width: 34px; height: 34px; border-radius: 10px; flex-shrink: 0; display: grid; place-items: center;
  background: linear-gradient(145deg,#4ade80 0%,#22c55e 45%,#16a34a 100%);
  box-shadow: 0 4px 10px rgba(22,163,74,.32);
}
.ico svg { width: 16px; height: 16px; }
.c-body { flex: 1; min-width: 0; }
h3 { margin: 0; font-size: 0.74rem; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.03em; }
.online { font-size: 0.96rem; font-weight: 800; color: #12b76a; line-height: 1.2; }
.online.off { color: #94a3b8; }
.big { font-weight: 800; font-size: 0.9rem; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 0.1rem; }
.big.num { font-size: 1.02rem; display: flex; align-items: baseline; justify-content: space-between; gap: 0.3rem; }
.cs { margin: 0.1rem 0 0; color: #64748b; font-size: 0.72rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lnk { font-weight: 700; font-size: 0.74rem; color: #12b76a; text-decoration: none; }
.lnk:hover { text-decoration: underline; }

.avail-row { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-top: 0.15rem; }
button.rs-switch {
  all: unset; box-sizing: border-box !important;
  width: 44px !important; min-width: 44px !important; max-width: 44px !important;
  height: 24px !important; min-height: 24px !important; max-height: 24px !important;
  padding: 0 !important; border-radius: 999px !important; background: #cbd5e1 !important;
  position: relative !important; display: inline-flex !important; align-items: center !important;
  cursor: pointer !important; flex-shrink: 0 !important;
  box-shadow: inset 0 1px 3px rgba(15, 23, 42, 0.2) !important; transition: background 0.2s ease !important;
}
button.rs-switch.on {
  background: linear-gradient(145deg, #34d399, #12b76a, #0d9f6e) !important;
  box-shadow: 0 3px 10px rgba(18, 183, 106, 0.35) !important;
}
button.rs-switch .knob {
  position: absolute !important; top: 2px !important; left: 2px !important;
  width: 20px !important; height: 20px !important; border-radius: 50% !important;
  background: #ffffff !important; box-shadow: 0 2px 5px rgba(15, 23, 42, 0.25) !important;
  transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1) !important; pointer-events: none !important;
}
button.rs-switch.on .knob { transform: translateX(20px) !important; }
button.rs-switch:disabled { opacity: 0.55 !important; cursor: not-allowed !important; }

.pax-hub { margin-top: 0.85rem; display: flex; flex-direction: column; gap: 0.85rem; width: 100%; min-width: 0; }
.find-banner-glass {
  display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0.65rem;
  padding: 0.72rem 0.9rem; border-radius: 16px; background: rgba(255, 255, 255, 0.88);
  backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.95); box-shadow: 0 6px 20px rgba(15, 23, 42, 0.06);
  width: 100%; min-width: 0;
}
.fb-left { display: flex; align-items: center; gap: 0.65rem; }
.find-banner-glass h2 { margin: 0; font-size: 1.05rem; font-weight: 800; color: #0f172a; letter-spacing: -0.01em; }
.gps-actions { display: flex; flex-wrap: wrap; gap: 0.4rem; width: 100%; }
@media (min-width: 640px) { .gps-actions { width: auto; } }
@media (max-width: 639px) {
  .gps-actions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .gps-actions .green-sm { padding: 0 0.4rem; font-size: 0.72rem; width: 100%; }
}

.map-card {
  position: relative; width: 100%; height: 370px; border-radius: 20px; overflow: hidden;
  background: #e2e8f0; border: 1px solid rgba(255,255,255,.9); box-shadow: 0 12px 34px rgba(15,23,42,.09);
}
@media (max-width: 640px) { .map-card { height: 270px; border-radius: 16px; } }

.builder-card {
  background: rgba(255, 255, 255, 0.94); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);
  border: 1px solid rgba(255, 255, 255, 0.95); border-radius: 20px; padding: 0.95rem;
  box-shadow: 0 12px 34px rgba(15, 23, 42, 0.08); width: 100%; min-width: 0; overflow: hidden;
}
@media (max-width: 640px) { .builder-card { padding: 0.65rem; border-radius: 16px; } }

.builder-grid { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr); gap: 0.9rem; width: 100%; min-width: 0; }
@media (max-width: 860px) { .builder-grid { grid-template-columns: minmax(0, 1fr); gap: 0.75rem; } }

.b-col { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 16px; padding: 0.85rem; width: 100%; min-width: 0; overflow: hidden; }
@media (max-width: 640px) { .b-col { padding: 0.7rem; border-radius: 14px; } }

.col-title { font-size: 0.78rem; font-weight: 800; color: #0f172a; text-transform: uppercase; letter-spacing: 0.03em; margin-bottom: 0.65rem; }

.place-search-group { display: flex; flex-direction: column; gap: 0.45rem; margin-bottom: 0.6rem; width: 100%; min-width: 0; }
.ps-wrap { position: relative; width: 100%; min-width: 0; }
.ps-input-row {
  display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem; background: #fff;
  border: 1.5px solid #e2e8f0; border-radius: 12px; padding: 0.3rem 0.4rem; width: 100%; min-width: 0;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.ps-input-row:focus-within { border-color: #12b76a; box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.14); }
.ps-inp { flex: 1 1 140px; min-width: 0; border: none; outline: none; background: transparent; font-size: 0.8rem; font-weight: 600; color: #0f172a; height: 32px; }
.ps-clr { border: none; background: #f1f5f9; color: #64748b; width: 22px; height: 22px; border-radius: 50%; font-size: 0.68rem; font-weight: 800; cursor: pointer; display: grid; place-items: center; flex-shrink: 0; }
.ps-clr:hover { background: #e2e8f0; color: #0f172a; }
.ps-gps-btn { border: 1px solid #bfdbfe; border-radius: 9px; padding: 0.3rem 0.5rem; font-size: 0.69rem; font-weight: 800; color: #1d4ed8; background: #eff6ff; cursor: pointer; flex-shrink: 0; white-space: nowrap; }
.ps-gps-btn:hover:not(:disabled) { background: #dbeafe; }
.ps-gps-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.ps-go { border: none; border-radius: 9px; padding: 0.32rem 0.6rem; font-size: 0.71rem; font-weight: 800; color: #065f46; background: #dcfce7; cursor: pointer; flex-shrink: 0; }
.ps-go:hover { background: #bbf7d0; }

.ps-dropdown {
  position: absolute; left: 0; right: 0; top: calc(100% + 5px); z-index: 9999; background: #ffffff;
  border: 1.5px solid #86efac; border-radius: 14px; box-shadow: 0 16px 36px rgba(15, 23, 42, 0.22);
  max-height: 230px; overflow-y: auto;
}
.ps-loading { padding: 0.6rem 0.8rem; font-size: 0.76rem; font-weight: 700; color: #0d9f6e; }
.ps-opt {
  display: flex; align-items: flex-start; gap: 0.5rem; width: 100%; text-align: left; border: none;
  border-bottom: 1px solid #f1f5f9; background: #fff; padding: 0.55rem 0.75rem; font-size: 0.76rem;
  font-weight: 600; color: #1e293b; cursor: pointer; line-height: 1.35;
}
.ps-opt:last-child { border-bottom: none; }
.ps-opt:hover { background: #ecfdf5; color: #065f46; }
.pin-svg { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; flex-shrink: 0; margin-top: 1px; }
.ps-txt { display: flex; flex-direction: column; min-width: 0; }
.ps-txt strong { font-size: 0.78rem; color: #0f172a; font-weight: 700; }
.ps-txt small { font-size: 0.7rem; color: #64748b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.driver-split-app { margin-top: 0.85rem; display: grid; grid-template-columns: minmax(340px, 415px) minmax(0, 1fr); gap: 1rem; align-items: start; width: 100%; }
.split-map-stage {
  order: 2; position: relative; border-radius: 22px; overflow: hidden; height: calc(100dvh - 195px);
  min-height: 500px; background: #e2e8f0; box-shadow: 0 14px 40px rgba(15, 23, 42, 0.12);
  border: 1px solid rgba(255, 255, 255, 0.85);
}
.split-control-sheet {
  order: 1; background: rgba(255, 255, 255, 0.95); backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px); border: 1px solid rgba(255, 255, 255, 0.95);
  border-radius: 22px; padding: 1rem; box-shadow: 0 14px 40px rgba(15, 23, 42, 0.09);
  overflow: visible; min-width: 0;
}
.sheet-handle { display: none; width: 42px; height: 5px; border-radius: 999px; background: #cbd5e1; margin: 0 auto 0.75rem; }

@media (max-width: 900px) {
  .driver-split-app { display: flex; flex-direction: column; gap: 0; }
  .split-map-stage { order: 1; width: 100%; height: 330px; min-height: 280px; border-radius: 20px 20px 0 0; }
  .split-control-sheet {
    order: 2; width: 100%; position: relative; z-index: 5; margin-top: -18px;
    border-radius: 24px 24px 20px 20px; box-shadow: 0 -8px 26px rgba(15, 23, 42, 0.12);
  }
  .sheet-handle { display: block; }
}

.map-shell { position: relative; width: 100%; height: 100%; }
.map-root { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 1; }

.map-top-bar { position: absolute; top: 10px; left: 10px; right: 10px; z-index: 900; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0.4rem; pointer-events: none; }
.live-pill, .km-pill, .routes-pill {
  pointer-events: auto; display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.34rem 0.72rem;
  border-radius: 999px; background: rgba(15, 23, 42, 0.86); color: #fff; font-size: 0.7rem;
  font-weight: 700; text-decoration: none; backdrop-filter: blur(10px);
}
.pulse-dot { width: 8px; height: 8px; border-radius: 50%; background: #94a3b8; }
.pulse-dot.active { background: #12b76a; box-shadow: 0 0 0 4px rgba(18, 183, 106, 0.35); }

.legend-pill {
  position: absolute; bottom: 10px; left: 10px; right: 10px; z-index: 900; display: flex; flex-wrap: wrap;
  gap: 0.45rem; padding: 0.32rem 0.65rem; border-radius: 14px; background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(8px); box-shadow: 0 4px 16px rgba(15, 23, 42, 0.14); font-size: 0.66rem;
  font-weight: 700; color: #334155; width: fit-content; max-width: calc(100% - 20px);
}
.legend-pill span { display: inline-flex; align-items: center; gap: 0.25rem; }
.ring-red { display: inline-block; width: 10px; height: 10px; border-radius: 50%; border: 2px solid #ef4444; background: rgba(239, 68, 68, 0.2); }

.gps-strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.45rem; margin-bottom: 0.75rem; }

.seg-tabs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.3rem; background: #f1f5f9; padding: 0.28rem; border-radius: 14px; margin-bottom: 0.85rem; }
.seg-tabs button { position: relative; min-height: 36px; border: none; border-radius: 11px; background: transparent; color: #64748b; font-weight: 800; font-size: 0.74rem; cursor: pointer; transition: all 0.15s ease; }
.seg-tabs button.on { background: #fff; color: #0d9f6e; box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08); }
.mini-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: #12b76a; margin-left: 4px; }

.btn, .green-sm, .green-xs {
  display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; border-radius: 999px;
  border: none; font-weight: 800; cursor: pointer; color: #fff;
  background: linear-gradient(145deg, #4ade80 0%, #22c55e 45%, #16a34a 100%);
  box-shadow: 0 1px 0 rgba(255, 255, 255, 0.45) inset, 0 -2px 5px rgba(0, 0, 0, 0.12) inset, 0 6px 16px rgba(22, 163, 74, 0.32);
  transition: filter 0.15s ease, transform 0.15s ease; max-width: 100%; min-width: 0;
}
.btn:hover:not(:disabled), .green-sm:hover:not(:disabled), .green-xs:hover:not(:disabled) { filter: brightness(1.05); transform: translateY(-1px); }
.btn:disabled, .green-sm:disabled, .green-xs:disabled { opacity: 0.5; cursor: not-allowed; transform: none; }
.green-sm { min-height: 36px; padding: 0 0.75rem; font-size: 0.75rem; }
.green-sm.live-stop { background: linear-gradient(145deg, #fb7185, #e11d48); box-shadow: 0 6px 14px rgba(225, 29, 72, 0.32); }
.green-xs { min-height: 30px; padding: 0 0.7rem; font-size: 0.72rem; flex-shrink: 0; }
.btn.primary { min-height: 42px; padding: 0.4rem 0.75rem; font-size: 0.8rem; width: 100%; }
.btn.full { width: 100%; margin-bottom: 0.55rem; min-height: 44px; font-size: 0.86rem; }
.btn.full-outline { width: 100%; min-height: 42px; font-size: 0.82rem; background: #ecfdf5; color: #065f46; border: 1.5px solid #86efac; box-shadow: none; }
.btn.accept { min-height: 36px; padding: 0 0.9rem; font-size: 0.78rem; width: auto; flex-shrink: 0; }

.pin-selector { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.45rem; margin-bottom: 0.65rem; width: 100%; }
.pin-btn {
  display: flex; align-items: center; gap: 0.4rem; min-height: 40px; padding: 0.3rem 0.5rem;
  border-radius: 12px; border: 1.5px solid #e2e8f0; background: #fff; font-weight: 800; font-size: 0.71rem;
  color: #334155; cursor: pointer; text-align: left; min-width: 0; width: 100%;
}
.pin-btn span:last-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pin-btn.on { border-color: #12b76a; background: #ecfdf5; color: #065f46; box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.14); }
.badge-a, .badge-b { width: 20px; height: 20px; border-radius: 50%; flex-shrink: 0; display: grid; place-items: center; color: #fff; font-size: 0.68rem; font-weight: 900; }
.badge-a { background: #16a34a; }
.badge-b { background: #e11d48; }

.row2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.5rem; margin-bottom: 0.55rem; width: 100%; }
.lbl { display: block; font-size: 0.72rem; font-weight: 700; color: #64748b; min-width: 0; width: 100%; }
.inp { display: block; width: 100%; max-width: 100%; min-width: 0; margin-top: 0.25rem; min-height: 40px; border: 1px solid #e2e8f0; border-radius: 12px; padding: 0.3rem 0.6rem; font-size: 0.82rem; background: #fff; }
.inp:focus { outline: none; border-color: #12b76a; box-shadow: 0 0 0 3px rgba(18, 183, 106, 0.14); }

.plan-matches { margin-top: 0.75rem; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 14px; padding: 0.65rem; width: 100%; min-width: 0; }
.pm-head { font-size: 0.76rem; font-weight: 800; color: #15803d; margin-bottom: 0.5rem; }
.pm { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; min-width: 0; }
.match-hover-card {
  padding: 0.6rem 0.7rem; margin-bottom: 0.45rem; border-radius: 14px; background: #ffffff;
  border: 1.5px solid #bbf7d0; box-shadow: 0 6px 18px rgba(22, 163, 74, 0.12);
  animation: cardHoverFloat 2.4s ease-in-out infinite;
  transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
}
.match-hover-card:last-child { margin-bottom: 0; }
.match-hover-card:hover { transform: translateY(-3px) scale(1.01); border-color: #16a34a; box-shadow: 0 12px 26px rgba(22, 163, 74, 0.24); }
.book-hover-btn { animation: bookPulseHover 1.8s ease-in-out infinite; }
.book-hover-btn:hover:not(:disabled) { transform: translateY(-2px) scale(1.06); box-shadow: 0 10px 22px rgba(22, 163, 74, 0.48); }
@keyframes cardHoverFloat { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
@keyframes bookPulseHover { 0%, 100% { transform: scale(1); box-shadow: 0 6px 16px rgba(22, 163, 74, 0.34); } 50% { transform: scale(1.05); box-shadow: 0 10px 22px rgba(22, 163, 74, 0.52); } }

.pm-info { display: flex; flex-direction: column; gap: 0.1rem; min-width: 0; flex: 1; }
.pm-info strong { font-size: 0.85rem; color: #0f172a; }
.pm-info small { color: #64748b; font-size: 0.72rem; }
.shared-offer-tag { color: #1d4ed8 !important; font-weight: 800; }
.regular-offer-tag { color: #0d9f6e !important; font-weight: 700; }

.peer-box { margin-top: 0.6rem; padding: 0.65rem 0.75rem; border-radius: 12px; background: #fff; border: 1px solid #e2e8f0; font-size: 0.78rem; color: #64748b; display: flex; flex-direction: column; gap: 0.2rem; width: 100%; min-width: 0; }
.peer-box.on { background: #f5f3ff; border-color: #c4b5fd; color: #5b21b6; }

.nearby-box { margin-top: 0.8rem; padding-top: 0.7rem; border-top: 1px solid #e2e8f0; width: 100%; min-width: 0; }
.nb-head { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; margin-bottom: 0.4rem; font-size: 0.8rem; width: 100%; }
.nb-head strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.near { display: flex; justify-content: space-between; gap: 0.5rem; padding: 0.45rem 0; border-bottom: 1px solid #e2e8f0; font-size: 0.8rem; }

.cur-place { margin-top: 0.6rem; padding: 0.55rem 0.75rem; border-radius: 12px; background: #ecfdf5; border: 1px solid #a7f3d0; width: 100%; min-width: 0; }
.cp-lbl { display: block; font-size: 0.62rem; font-weight: 800; color: #065f46; }
.cp-val { display: block; font-size: 0.76rem; color: #0f172a; margin-top: 0.12rem; word-break: break-word; }

.dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; margin-top: 3px; flex-shrink: 0; }
.dot.g { background: #16a34a; }
.dot.d { background: #e11d48; }
.dot.m { background: #3b82f6; }
.dot.drv { background: #16a34a; border: 1.5px solid #065f46; }
.dot.peer { background: #7c3aed; }
.line-blue { display: inline-block; width: 16px; height: 3px; border-radius: 2px; background: #2563eb; }

.banner { padding: 0.55rem 0.75rem; border-radius: 12px; font-size: 0.78rem; font-weight: 600; margin-bottom: 0.7rem; }
.banner.ok { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
.banner.err { background: #fff1f2; color: #be123c; border: 1px solid #fecdd3; }
.muted { color: #64748b; font-size: 0.76rem; }
.ok { color: #047857; font-size: 0.8rem; font-weight: 600; margin: 0.4rem 0 0; }
.err { color: #be123c; font-size: 0.8rem; font-weight: 600; margin: 0.4rem 0 0; }
  `]
})
export class DashboardHomeComponent implements OnInit, OnDestroy, AfterViewInit {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private signalR = inject(SignalRService);
  private sound = inject(SoundService);
  private locState = inject(LocationStateService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private zone = inject(NgZone);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  @ViewChild('mapEl') mapEl!: ElementRef<HTMLDivElement>;
  @ViewChild('shell') shellEl!: ElementRef<HTMLDivElement>;

  readonly minRequiredWallet = 2000;
  walletBalance = signal<number>(0);

  available = signal(false);
  vehicle = signal<any | null>(null);
  routes = signal<any[]>([]);
  rides = signal<any[]>([]);
  busy = signal(false);

  driverTab = signal<'corridor' | 'active' | 'saved'>('corridor');
  mapProvider = signal<'google' | 'leaflet'>('leaflet');

  private gMap: any = null;
  private gMarkers: any[] = [];
  private gPolyline: any = null;
  private gCircles: any[] = [];
  private gInfoWindow: any = null;
  private gAutocomplete: any = null;
  private gPlacesService: any = null;

  private lMap: any = null;
  private lLayer: any = null;

  private resizeObs: ResizeObserver | null = null;
  private onWinResize = () => this.fixSize();
  private subs: Subscription[] = [];
  private routeCoords: [number, number][] = [];
  private lastJoinedRide: string | null = null;
  private pushTimer: ReturnType<typeof setInterval> | null = null;
  private mapClickBound = false;
  private hasAutoCenteredUser = false;

  sourceQuery = '';
  destQuery = '';
  sourceSuggestions = signal<PlaceSuggestion[]>([]);
  destSuggestions = signal<PlaceSuggestion[]>([]);
  searchingSource = signal(false);
  searchingDest = signal(false);
  private searchDebounce: ReturnType<typeof setTimeout> | null = null;

  activeRides = signal<any[]>([]);
  nearby = signal<any[]>([]);
  selectedRouteId = '';
  selectedRideId = '';

  lat = signal<number | null>(this.locState.lat());
  lng = signal<number | null>(this.locState.lng());
  currentPlaceName = signal(this.locState.placeName());
  routeSource = signal('');
  routeDest = signal('');
  srcLat = signal<number | null>(null);
  srcLng = signal<number | null>(null);
  dstLat = signal<number | null>(null);
  dstLng = signal<number | null>(null);

  peerLat = signal<number | null>(null);
  peerLng = signal<number | null>(null);
  totalKm = signal<number | null>(null);
  peerDistKm = signal<number | null>(null);
  peerEtaMin = signal<number | null>(null);

  pickMode = signal<'idle' | 'source' | 'dest'>('idle');
  depTime = '08:00';
  driverSeats = 3;

  planSeats = 1;
  planGender = 0;
  planRequestId = '';
  planMsg = signal('');
  planErr = signal('');
  planMatches = signal<any[]>([]);

  liveTrack = signal(false);
  mapBusy = signal(false);
  mapMsg = signal('');
  mapErr = signal('');

  ngOnInit(): void {
    this.load();
    const qRide = this.route.snapshot.queryParamMap.get('rideId') || this.route.snapshot.queryParamMap.get('ride');
    if (qRide) {
      this.selectedRideId = qRide;
      if (this.isDriver()) this.driverTab.set('active');
    }

    if (this.locState.permissionGranted() || this.locState.lat() != null) {
      this.hasAutoCenteredUser = true;
      this.locState.ensureBackgroundTracking((la, ln) => {
        this.zone.run(() => {
          this.lat.set(la);
          this.lng.set(ln);
          this.updatePeerDistance();
          this.redraw(false);
          void this.pushLocationToHub();
        });
      });
    }
  }

  ngAfterViewInit(): void {
    requestAnimationFrame(() => setTimeout(() => void this.initMapWithGooglePriority(), 100));
  }

  ngOnDestroy(): void {
    this.clearPushTimer();
    if (this.searchDebounce) clearTimeout(this.searchDebounce);
    this.subs.forEach(s => s.unsubscribe());
    if (this.lastJoinedRide) {
      void this.signalR.leaveRide(this.lastJoinedRide).catch(() => {});
    }
    window.removeEventListener('resize', this.onWinResize);
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    if (this.lMap) {
      try { this.lMap.remove(); } catch { /* */ }
      this.lMap = null;
    }
    this.gMap = null;
  }

  firstName(): string {
    const a: any = this.auth;
    const u = a.currentUser?.() ?? a.user?.() ?? a.getUser?.();
    return u?.firstName || 'there';
  }

  fullName(): string {
    const a: any = this.auth;
    const u = a.currentUser?.() ?? a.user?.() ?? a.getUser?.();
    const n = `${u?.firstName || ''} ${u?.lastName || ''}`.trim();
    return n || u?.email || 'Commuter';
  }

  isDriver(): boolean {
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
      (window as any).gm_authFailure = () => {
        this.zone.run(() => this.switchToLeafletFallback());
      };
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

  private async initMapWithGooglePriority(): Promise<void> {
    if (!this.mapEl?.nativeElement) return;
    const apiKey = this.getGoogleApiKey();
    const googleReady = await this.loadGoogleMapsScript(apiKey);

    if (googleReady) {
      try {
        this.initGoogleMap();
        return;
      } catch {
        this.switchToLeafletFallback();
        return;
      }
    }

    this.initLeafletMap();
  }

  private initGoogleMap(): void {
    const el = this.mapEl.nativeElement;
    const savedCenter = this.locState.mapCenter();
    const savedZoom = this.locState.mapZoom();

    this.zone.runOutsideAngular(() => {
      this.gMap = new google.maps.Map(el, {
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

      if (google.maps.places?.AutocompleteService) {
        this.gAutocomplete = new google.maps.places.AutocompleteService();
        this.gPlacesService = new google.maps.places.PlacesService(this.gMap);
      }

      this.mapProvider.set('google');
      this.bindResizeObserver();
      this.redraw(false);
    });
  }

  private switchToLeafletFallback(): void {
    if (this.mapProvider() === 'leaflet' && this.lMap) return;
    this.gMap = null;
    this.gMarkers = [];
    this.gPolyline = null;
    this.gCircles = [];
    this.mapClickBound = false;
    if (this.mapEl?.nativeElement) {
      this.mapEl.nativeElement.innerHTML = '';
    }
    this.initLeafletMap();
  }

  private initLeafletMap(): void {
    if (typeof L === 'undefined' || !this.mapEl?.nativeElement || this.lMap) return;
    const savedCenter = this.locState.mapCenter();
    const savedZoom = this.locState.mapZoom();

    this.zone.runOutsideAngular(() => {
      const el = this.mapEl.nativeElement;
      this.lMap = L.map(el, { center: savedCenter, zoom: savedZoom, zoomControl: true, scrollWheelZoom: true });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap'
      }).addTo(this.lMap);
      this.lLayer = L.layerGroup().addTo(this.lMap);
      this.lMap.on('moveend', () => {
        const c = this.lMap.getCenter();
        this.locState.saveMapView(c.lat, c.lng, this.lMap.getZoom());
      });
      this.mapProvider.set('leaflet');
      this.bindResizeObserver();
      this.fixSize();
      this.redraw(false);
    });
  }

  private bindResizeObserver(): void {
    const shell = this.shellEl?.nativeElement;
    if (shell && typeof ResizeObserver !== 'undefined' && !this.resizeObs) {
      this.resizeObs = new ResizeObserver(() => this.fixSize());
      this.resizeObs.observe(shell);
    }
    window.addEventListener('resize', this.onWinResize);
  }

  private fixSize(): void {
    this.zone.runOutsideAngular(() => {
      requestAnimationFrame(() => {
        if (this.mapProvider() === 'google' && this.gMap) {
          try { google.maps.event.trigger(this.gMap, 'resize'); } catch { /* */ }
        } else if (this.lMap) {
          try { this.lMap.invalidateSize(); } catch { /* */ }
        }
      });
    });
  }

  useCurrentGpsAsSource(): void {
    this.mapErr.set('');
    this.planErr.set('');

    const existingLat = this.locState.lat();
    const existingLng = this.locState.lng();
    if (existingLat != null && existingLng != null) {
      const lbl = this.locState.placeName() || `Current Location (${existingLat.toFixed(5)}, ${existingLng.toFixed(5)})`;
      this.lat.set(existingLat);
      this.lng.set(existingLng);
      this.srcLat.set(existingLat);
      this.srcLng.set(existingLng);
      this.routeSource.set(lbl);
      this.sourceQuery = lbl;
      this.sourceSuggestions.set([]);
      this.mapMsg.set('Current GPS location set as Pickup (A)');
      if (this.dstLat() != null) void this.drawCorridorRoute();
      else this.redraw(true);
      return;
    }

    if (!navigator.geolocation) {
      this.mapErr.set('Geolocation not supported in this browser');
      return;
    }

    this.mapBusy.set(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const la = +Number(pos.coords.latitude).toFixed(6);
        const ln = +Number(pos.coords.longitude).toFixed(6);
        const fallbackLabel = `Current Location (${la.toFixed(5)}, ${ln.toFixed(5)})`;

        this.zone.run(() => {
          this.locState.savePosition(la, ln, fallbackLabel);
          this.lat.set(la);
          this.lng.set(ln);
          this.srcLat.set(la);
          this.srcLng.set(ln);
          this.routeSource.set(fallbackLabel);
          this.sourceQuery = fallbackLabel;
          this.sourceSuggestions.set([]);
          this.mapBusy.set(false);
          this.mapMsg.set('Current GPS location set as Pickup (A)');
          if (this.dstLat() != null) void this.drawCorridorRoute();
          else this.redraw(true);
        });

        try {
          const resp = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${la}&lon=${ln}`,
            { headers: { 'Accept-Language': 'en' } }
          );
          if (resp.ok) {
            const data = await resp.json();
            if (data?.display_name) {
              this.zone.run(() => {
                this.locState.savePosition(la, ln, data.display_name);
                this.routeSource.set(data.display_name);
                this.sourceQuery = data.display_name;
                this.currentPlaceName.set(data.display_name);
              });
            }
          }
        } catch { /* keep coordinate label */ }
      },
      () => {
        this.zone.run(() => {
          this.mapBusy.set(false);
          this.mapErr.set('Unable to access GPS — please allow location permission.');
        });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 }
    );
  }

  onPlaceInput(value: string, target: 'source' | 'dest'): void {
    if (this.searchDebounce) clearTimeout(this.searchDebounce);
    const q = (value || '').trim();
    if (q.length < 2) {
      if (target === 'source') { this.sourceSuggestions.set([]); this.searchingSource.set(false); }
      else { this.destSuggestions.set([]); this.searchingDest.set(false); }
      return;
    }
    this.searchDebounce = setTimeout(() => void this.searchPlaces(target), 280);
  }

  clearPlaceInput(target: 'source' | 'dest'): void {
    if (target === 'source') { this.sourceQuery = ''; this.sourceSuggestions.set([]); this.searchingSource.set(false); }
    else { this.destQuery = ''; this.destSuggestions.set([]); this.searchingDest.set(false); }
  }

  private setSearching(target: 'source' | 'dest', val: boolean): void {
    if (target === 'source') this.searchingSource.set(val);
    else this.searchingDest.set(val);
  }

  private setSuggestions(target: 'source' | 'dest', list: PlaceSuggestion[]): void {
    if (target === 'source') this.sourceSuggestions.set(list);
    else this.destSuggestions.set(list);
    this.setSearching(target, false);
  }

  async searchPlaces(target: 'source' | 'dest'): Promise<void> {
    const raw = (target === 'source' ? this.sourceQuery : this.destQuery).trim();
    if (!raw) return;

    const cleanQuery = raw.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
    this.setSearching(target, true);

    try {
      if (typeof google !== 'undefined' && google?.maps?.places?.AutocompleteSuggestion?.fetchAutocompleteSuggestions) {
        const { suggestions } = await google.maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: cleanQuery,
          includedRegionCodes: ['pk']
        });
        if (Array.isArray(suggestions) && suggestions.length) {
          const mapped: PlaceSuggestion[] = suggestions
            .map((s: any) => s.placePrediction)
            .filter(Boolean)
            .map((p: any) => ({
              label: p.mainText?.text || p.text?.text || cleanQuery,
              subLabel: p.secondaryText?.text || p.text?.text || '',
              placeId: p.placeId,
              placeObj: p.toPlace ? p.toPlace() : null
            }));
          if (mapped.length) {
            this.zone.run(() => this.setSuggestions(target, mapped));
            return;
          }
        }
      }
    } catch { /* fallback */ }

    if (this.gAutocomplete && typeof google !== 'undefined') {
      const legacyOk = await new Promise<boolean>((resolve) => {
        this.gAutocomplete.getPlacePredictions(
          { input: cleanQuery, componentRestrictions: { country: 'pk' } },
          (predictions: any[], status: any) => {
            if (status === google.maps.places.PlacesServiceStatus.OK && Array.isArray(predictions) && predictions.length) {
              const mapped: PlaceSuggestion[] = predictions.map((p: any) => ({
                label: p.structured_formatting?.main_text || p.description,
                subLabel: p.structured_formatting?.secondary_text || p.description,
                placeId: p.place_id
              }));
              this.zone.run(() => this.setSuggestions(target, mapped));
              resolve(true);
            } else {
              resolve(false);
            }
          }
        );
      });
      if (legacyOk) return;
    }

    try {
      const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(cleanQuery + ' Pakistan')}&lat=33.6844&lon=73.0479&limit=6`;
      const resp = await fetch(photonUrl);
      if (resp.ok) {
        const res = await resp.json();
        const features = Array.isArray(res?.features) ? res.features : [];
        if (features.length) {
          const mapped: PlaceSuggestion[] = features.map((f: any) => {
            const p = f.properties || {};
            const coords = f.geometry?.coordinates || [];
            const title = p.name || p.street || p.district || cleanQuery;
            const parts = [p.street, p.district, p.city || p.state, p.country].filter(Boolean);
            return {
              label: title,
              subLabel: parts.join(', '),
              lat: Number(coords[1]),
              lng: Number(coords[0])
            };
          }).filter((x: PlaceSuggestion) => !Number.isNaN(x.lat!) && !Number.isNaN(x.lng!));

          if (mapped.length) {
            this.zone.run(() => this.setSuggestions(target, mapped));
            return;
          }
        }
      }
    } catch { /* fallback */ }

    await this.searchNominatimFallback(cleanQuery, target);
  }

  private async searchNominatimFallback(q: string, target: 'source' | 'dest'): Promise<void> {
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=pk&q=${encodeURIComponent(q)}`;
      const resp = await fetch(url, { headers: { 'Accept-Language': 'en' } });
      if (!resp.ok) { this.zone.run(() => this.setSuggestions(target, [])); return; }
      const list = await resp.json();
      const mapped: PlaceSuggestion[] = (Array.isArray(list) ? list : []).map((item: any) => {
        const parts = String(item.display_name || '').split(',');
        return {
          label: parts[0]?.trim() || item.display_name,
          subLabel: parts.slice(1, 4).join(',').trim(),
          lat: Number(item.lat),
          lng: Number(item.lon)
        };
      });
      this.zone.run(() => this.setSuggestions(target, mapped));
    } catch {
      this.zone.run(() => this.setSuggestions(target, []));
    }
  }

  async selectPlaceSuggestion(item: PlaceSuggestion, target: 'source' | 'dest'): Promise<void> {
    const fullLabel = item.subLabel ? `${item.label}, ${item.subLabel}` : item.label;

    if (item.lat != null && item.lng != null) {
      this.applySelectedPlace(fullLabel, item.lat, item.lng, target);
      return;
    }

    if (item.placeObj?.fetchFields) {
      try {
        await item.placeObj.fetchFields({ fields: ['location', 'formattedAddress', 'displayName'] });
        const loc = item.placeObj.location;
        if (loc) {
          this.zone.run(() => {
            this.applySelectedPlace(item.placeObj.formattedAddress || fullLabel, loc.lat(), loc.lng(), target);
          });
          return;
        }
      } catch { /* fallback */ }
    }

    if (item.placeId && this.gPlacesService && typeof google !== 'undefined') {
      this.gPlacesService.getDetails(
        { placeId: item.placeId, fields: ['geometry', 'formatted_address', 'name'] },
        (place: any, status: any) => {
          this.zone.run(() => {
            if (status === google.maps.places.PlacesServiceStatus.OK && place?.geometry?.location) {
              const lat = place.geometry.location.lat();
              const lng = place.geometry.location.lng();
              this.applySelectedPlace(place.formatted_address || fullLabel, lat, lng, target);
            } else {
              this.mapErr.set('Could not load coordinates for selected place.');
            }
          });
        }
      );
    }
  }

  private applySelectedPlace(label: string, lat: number, lng: number, target: 'source' | 'dest'): void {
    if (target === 'source') {
      this.srcLat.set(lat);
      this.srcLng.set(lng);
      this.routeSource.set(label);
      this.sourceQuery = label;
      this.sourceSuggestions.set([]);
      this.searchingSource.set(false);
    } else {
      this.dstLat.set(lat);
      this.dstLng.set(lng);
      this.routeDest.set(label);
      this.destQuery = label;
      this.destSuggestions.set([]);
      this.searchingDest.set(false);
    }

    if (this.srcLat() != null && this.dstLat() != null) {
      void this.drawCorridorRoute();
    } else {
      this.redraw(true);
    }
  }

  load(): void {
    this.http.get<any>(`${this.api}/wallets/me`).subscribe({
      next: r => {
        const d = r?.data ?? r;
        this.walletBalance.set(Number(d?.balance ?? 0));
      },
      error: () => {}
    });

    this.http.get<any>(`${this.api}/routes/my`).subscribe({
      next: r => {
        const d = r?.data ?? r;
        const list = Array.isArray(d) ? d : d?.items ?? [];
        this.routes.set(list);
        if (this.isDriver() && list.length && !this.selectedRouteId) {
          this.selectedRouteId = String(list[0].id);
          this.loadRouteOnMap();
        }
      },
      error: () => {}
    });
    this.http.get<any>(`${this.api}/rides/my`).subscribe({
      next: r => {
        const d = r?.data ?? r;
        const list = Array.isArray(d) ? d : d?.items ?? d?.rides ?? [];
        this.rides.set(list);
        const active = list.filter((x: any) => !/complete|cancel|done|expired/i.test(String(x.status || x.Status || '')));
        this.activeRides.set(active);
        if (this.selectedRideId) {
          setTimeout(() => void this.onRideSelect(), 250);
        }
      },
      error: () => {}
    });
    if (this.isDriver()) {
      this.http.get<any>(`${this.api}/drivers/me`).subscribe({
        next: r => { const d = r?.data ?? r; this.available.set(!!(d?.isAvailable ?? d?.available)); },
        error: () => {}
      });
      this.http.get<any>(`${this.api}/vehicles`).subscribe({
        next: r => {
          const d = r?.data ?? r;
          const list = Array.isArray(d) ? d : d?.items ?? [];
          this.vehicle.set(list.find((v: any) => v.isActive !== false) || list[0] || null);
        },
        error: () => {}
      });
    }
  }

  toggleAvail(): void {
    if (!this.isDriver()) return;
    const next = !this.available();
    if (next && this.walletBalance() < this.minRequiredWallet) {
      this.mapErr.set(`Minimum Rs. ${this.minRequiredWallet} wallet balance is required to go Online (Current: Rs. ${this.walletBalance()}).`);
      return;
    }
    this.busy.set(true);
    this.mapErr.set('');
    this.http.put<any>(`${this.api}/drivers/me`, { isAvailable: next }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.success === false) {
          this.mapErr.set(r.message || 'Could not update availability');
          return;
        }
        this.available.set(next);
      },
      error: (e) => {
        this.busy.set(false);
        this.mapErr.set(e.error?.message || `Minimum Rs. ${this.minRequiredWallet} wallet balance required to go Online.`);
      }
    });
  }

  private haversineKm(a: [number, number], b: [number, number]): number {
    const R = 6371;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(b[0] - a[0]);
    const dLng = toRad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  private ensureMapClickHandler(): void {
    if (this.mapClickBound) return;

    if (this.mapProvider() === 'google' && this.gMap) {
      this.mapClickBound = true;
      this.gMap.addListener('click', (e: any) => {
        const mode = this.pickMode();
        if (mode === 'idle' || !e?.latLng) return;
        this.zone.run(() => this.onMapPick(e.latLng.lat(), e.latLng.lng(), mode));
      });
    } else if (this.lMap) {
      this.mapClickBound = true;
      this.lMap.on('click', (e: any) => {
        const mode = this.pickMode();
        if (mode === 'idle') return;
        this.zone.run(() => this.onMapPick(e.latlng.lat, e.latlng.lng, mode));
      });
    }
  }

  setPickMode(mode: 'source' | 'dest' | 'idle'): void {
    this.pickMode.set(mode);
    this.mapErr.set('');
    this.planErr.set('');
    const txt = mode === 'source'
      ? (this.isDriver() ? 'Tap on map to place Corridor Start Pin (A)' : 'Tap on map to set Pickup (A)')
      : mode === 'dest'
        ? (this.isDriver() ? 'Tap on map to place Corridor End Pin (B)' : 'Tap on map to set Drop-off (B)')
        : '';
    this.mapMsg.set(txt);
    this.planMsg.set(txt);
  }

  private onMapPick(lat: number, lng: number, mode: 'source' | 'dest'): void {
    if (mode === 'source') {
      this.srcLat.set(lat);
      this.srcLng.set(lng);
      this.routeSource.set(`Pin A (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
      this.sourceQuery = this.routeSource();
      this.pickMode.set('dest');
      const m = this.isDriver() ? 'Start pin set. Now tap map to place End Pin (B)' : 'Pickup set. Now tap map to set Drop-off (B)';
      this.mapMsg.set(m);
      this.planMsg.set(m);
      void this.reverseLabel(lat, lng, true);
    } else {
      this.dstLat.set(lat);
      this.dstLng.set(lng);
      this.routeDest.set(`Pin B (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
      this.destQuery = this.routeDest();
      this.pickMode.set('idle');
      const m = this.isDriver() ? 'End pin set. Drawing road corridor…' : 'Drop-off set. Drawing road route…';
      this.mapMsg.set(m);
      this.planMsg.set(m);
      void this.reverseLabel(lat, lng, false);
    }

    if (this.srcLat() != null && this.dstLat() != null) {
      void this.drawCorridorRoute();
    } else {
      this.redraw(false);
    }
  }

  private async reverseLabel(lat: number, lng: number, isSource: boolean): Promise<void> {
    try {
      const resp = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`, {
        headers: { 'Accept-Language': 'en' }
      });
      if (!resp.ok) return;
      const r = await resp.json();
      const name = r?.display_name || '';
      if (!name) return;
      this.zone.run(() => {
        if (isSource) { this.routeSource.set(name); this.sourceQuery = name; }
        else { this.routeDest.set(name); this.destQuery = name; }
      });
    } catch { /* ignore */ }
  }

  drawPlannedRoute(): void {
    void this.drawCorridorRoute();
  }

  savePlannedAsRoute(): void {
    const sla = this.srcLat(), sln = this.srcLng(), dla = this.dstLat(), dln = this.dstLng();
    if (sla == null || sln == null || dla == null || dln == null) return;

    this.mapBusy.set(true);
    this.planErr.set('');
    this.planMsg.set('');

    const scheduleDto = {
      monday: true, tuesday: true, wednesday: true, thursday: true,
      friday: true, saturday: true, sunday: true,
      isActive: true
    };

    const payload: any = {
      sourceAddress: (this.routeSource() || `Map pin ${sla.toFixed(5)}, ${sln.toFixed(5)}`).slice(0, 450),
      destinationAddress: (this.routeDest() || `Map pin ${dla.toFixed(5)}, ${dln.toFixed(5)}`).slice(0, 450),
      sourceLatitude: sla,
      sourceLongitude: sln,
      destinationLatitude: dla,
      destinationLongitude: dln,
      preferredDepartureTime: '08:00',
      maximumTimeToleranceMinutes: 15,
      isDriverRoute: false,
      routeType: 'Passenger',
      isActive: true,
      availableSeats: 0,
      schedules: [scheduleDto],
      monday: true, tuesday: true, wednesday: true, thursday: true,
      friday: true, saturday: true, sunday: true
    };

    this.http.post<any>(`${this.api}/routes`, payload).subscribe({
      next: () => { this.mapBusy.set(false); this.planMsg.set('Passenger route saved'); this.load(); },
      error: (e) => { this.mapBusy.set(false); this.planErr.set(e.error?.message || e.error?.title || 'Save route failed'); }
    });
  }

  checkMatchesForPlanned(): void {
    if (this.walletBalance() < this.minRequiredWallet) {
      this.planErr.set(`Minimum Rs. ${this.minRequiredWallet} wallet balance is required to find or book rides (Current: Rs. ${this.walletBalance()}). Please top up your wallet first.`);
      return;
    }

    const sla = this.srcLat(), sln = this.srcLng(), dla = this.dstLat(), dln = this.dstLng();
    if (sla == null || sln == null || dla == null || dln == null) return;

    this.mapBusy.set(true);
    this.planErr.set('');
    this.planMatches.set([]);
    this.planMsg.set('Matching…');
    void this.drawCorridorRoute();

    const dateStr = new Date().toISOString().slice(0, 10);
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
        if (!routeId) { this.mapBusy.set(false); this.planErr.set('Route create failed'); return; }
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
            if (!reqId) { this.mapBusy.set(false); this.planMsg.set('Request created'); return; }
            this.http.get<any>(`${this.api}/ride-requests/${reqId}/matches`).subscribe({
              next: (m) => {
                this.mapBusy.set(false);
                const d = m?.data ?? m;
                const list = Array.isArray(d) ? d : d?.items ?? d?.matches ?? [];
                this.planMatches.set(list);
                this.planRequestId = reqId;
                if (list.length) this.sound.play('matchFound');
                this.redraw(false);
                this.planMsg.set(list.length ? `${list.length} driver match(es) found` : 'No matches for this map route');
              },
              error: () => { this.mapBusy.set(false); this.planMsg.set('Request created — check My Rides'); }
            });
          },
          error: (e) => { this.mapBusy.set(false); this.planErr.set(e.error?.message || 'Ride request failed'); }
        });
      },
      error: (e) => { this.mapBusy.set(false); this.planErr.set(e.error?.message || e.error?.title || 'Could not create route for matching'); }
    });
  }

  acceptPlanMatch(m: any): void {
    if (this.walletBalance() < this.minRequiredWallet) {
      this.planErr.set(`Minimum Rs. ${this.minRequiredWallet} wallet balance is required to book a ride (Current: Rs. ${this.walletBalance()}). Please top up your wallet.`);
      return;
    }

    const matchId = m.matchId || m.id;
    if (!matchId) { this.planErr.set('Missing match id'); return; }

    this.sound.play('bookClick');
    this.mapBusy.set(true);
    this.planErr.set('');
    this.planMsg.set('');

    this.http.post<any>(`${this.api}/ride-requests/matches/${matchId}/respond`, { accept: true }).subscribe({
      next: (response) => {
        if (response?.success === false) {
          this.mapBusy.set(false);
          this.planErr.set(response.message || 'Booking failed');
          return;
        }
        const rideData = response?.data ?? response;
        const rideId = rideData?.rideId || rideData?.id;
        if (!rideId) {
          this.mapBusy.set(false);
          this.planErr.set('Booked, but the ride ID was not returned.');
          return;
        }
        this.planMatches.update(list => list.filter((x: any) => (x.matchId || x.id) !== matchId));
        this.planMsg.set(rideData?.isSharedTrip ? 'Shared ride joined — opening ride details…' : 'Ride booked — opening ride details…');
        this.mapBusy.set(false);
        this.router.navigate(['/app/rides/lifecycle', String(rideId)]);
      },
      error: (e: any) => { this.mapBusy.set(false); this.planErr.set(e.error?.message || 'Booking failed'); }
    });
  }

  trackPlan(m: any): string {
    return String(m.matchId || m.id || m.matchedUserId || Math.random());
  }

  loadNearby(): void {
    if (this.isDriver() || this.lat() == null) return;
    this.mapBusy.set(true);
    this.http.get<any>(`${this.api}/locations/nearby-drivers`, {
      params: { lat: String(this.lat()), lng: String(this.lng()), radiusKm: '10' }
    }).subscribe({
      next: (r) => {
        const d = r?.data ?? r;
        this.nearby.set(Array.isArray(d) ? d : d?.items ?? []);
        this.mapBusy.set(false);
        this.redraw(false);
      },
      error: () => { this.mapBusy.set(false); }
    });
  }

  async drawCorridorRoute(): Promise<void> {
    const sla = this.srcLat(), sln = this.srcLng(), dla = this.dstLat(), dln = this.dstLng();
    if (sla == null || sln == null || dla == null || dln == null) return;

    this.mapBusy.set(true);
    this.mapErr.set('');

    if (this.mapProvider() === 'google' && typeof google !== 'undefined' && google?.maps?.DirectionsService) {
      const gResult = await new Promise<{ coords: [number, number][]; km: number } | null>((resolve) => {
        try {
          const ds = new google.maps.DirectionsService();
          ds.route(
            {
              origin: { lat: sla, lng: sln },
              destination: { lat: dla, lng: dln },
              travelMode: google.maps.TravelMode.DRIVING
            },
            (res: any, status: any) => {
              if (status === 'OK' && res?.routes?.[0]?.overview_path?.length > 2) {
                const coords = res.routes[0].overview_path.map((p: any) => [p.lat(), p.lng()] as [number, number]);
                const meters = res.routes[0].legs?.reduce((s: number, l: any) => s + (l.distance?.value || 0), 0) || 0;
                resolve({ coords, km: +(meters / 1000).toFixed(2) });
              } else {
                resolve(null);
              }
            }
          );
        } catch { resolve(null); }
      });

      if (gResult) {
        this.routeCoords = gResult.coords;
        this.totalKm.set(gResult.km);
        this.mapBusy.set(false);
        this.redraw(true);
        this.mapMsg.set(`Road route drawn · ${this.totalKm()} km`);
        return;
      }
    }

    const routingEndpoints = [
      `https://router.project-osrm.org/route/v1/driving/${sln},${sla};${dln},${dla}?overview=full&geometries=geojson`,
      `https://routing.openstreetmap.de/routed-car/route/v1/driving/${sln},${sla};${dln},${dla}?overview=full&geometries=geojson`
    ];

    for (const url of routingEndpoints) {
      try {
        const resp = await fetch(url, { method: 'GET', mode: 'cors' });
        if (!resp.ok) continue;
        const data = await resp.json();
        const coords = data?.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length > 2) {
          this.routeCoords = coords.map((c: number[]) => [c[1], c[0]] as [number, number]);
          this.totalKm.set(+((data.routes[0].distance || 0) / 1000).toFixed(2));
          this.mapBusy.set(false);
          this.redraw(true);
          this.mapMsg.set(`Road route drawn · ${this.totalKm()} km`);
          return;
        }
      } catch { /* try next */ }
    }

    this.mapBusy.set(false);
    this.routeCoords = [[sla, sln], [dla, dln]];
    this.totalKm.set(+this.haversineKm([sla, sln], [dla, dln]).toFixed(2));
    this.redraw(true);
    this.mapMsg.set(`Route drawn · ${this.totalKm()} km`);
  }

  saveCorridorRoute(): void {
    const sla = this.srcLat(), sln = this.srcLng(), dla = this.dstLat(), dln = this.dstLng();
    if (sla == null || sln == null || dla == null || dln == null) return;

    this.mapBusy.set(true);
    this.mapErr.set('');
    this.mapMsg.set('');

    const scheduleDto = {
      monday: true, tuesday: true, wednesday: true, thursday: true,
      friday: true, saturday: true, sunday: true,
      isActive: true
    };

    const payload: any = {
      sourceAddress: (this.routeSource() || `Corridor Start ${sla.toFixed(5)}, ${sln.toFixed(5)}`).slice(0, 450),
      destinationAddress: (this.routeDest() || `Corridor End ${dla.toFixed(5)}, ${dln.toFixed(5)}`).slice(0, 450),
      sourceLatitude: sla,
      sourceLongitude: sln,
      destinationLatitude: dla,
      destinationLongitude: dln,
      preferredDepartureTime: this.depTime || '08:00',
      maximumTimeToleranceMinutes: 15,
      isDriverRoute: true,
      routeType: 'Driver',
      isActive: true,
      availableSeats: Math.max(1, Math.min(8, Number(this.driverSeats) || 3)),
      schedules: [scheduleDto],
      monday: true, tuesday: true, wednesday: true, thursday: true,
      friday: true, saturday: true, sunday: true
    };

    this.http.post<any>(`${this.api}/routes`, payload).subscribe({
      next: () => {
        this.mapBusy.set(false);
        this.mapMsg.set('Driver corridor route saved — visible in My Rides & passenger matching.');
        this.load();
      },
      error: (e) => {
        this.mapBusy.set(false);
        const err = e.error;
        let msg = err?.message || err?.title || 'Failed to save corridor route';
        if (err?.errors) {
          msg = Object.keys(err.errors)
            .map(k => `${k}: ${Array.isArray(err.errors[k]) ? err.errors[k].join(', ') : err.errors[k]}`)
            .join(' | ');
        }
        this.mapErr.set(msg);
      }
    });
  }

  loadRouteOnMap(): void {
    const r = this.routes().find((x) => String(x.id) === String(this.selectedRouteId));
    if (!r) return;

    this.routeSource.set(r.sourceAddress || '');
    this.routeDest.set(r.destinationAddress || '');
    this.sourceQuery = r.sourceAddress || '';
    this.destQuery = r.destinationAddress || '';
    const sla = r.sourceLatitude != null ? Number(r.sourceLatitude) : null;
    const sln = r.sourceLongitude != null ? Number(r.sourceLongitude) : null;
    const dla = r.destinationLatitude != null ? Number(r.destinationLatitude) : null;
    const dln = r.destinationLongitude != null ? Number(r.destinationLongitude) : null;

    this.srcLat.set(sla);
    this.srcLng.set(sln);
    this.dstLat.set(dla);
    this.dstLng.set(dln);

    if (sla != null && sln != null && dla != null && dln != null) {
      void this.drawCorridorRoute();
    }
  }

  useMyLocation(): void {
    this.mapErr.set('');
    this.mapMsg.set('');

    const cachedLat = this.locState.lat();
    const cachedLng = this.locState.lng();
    if (this.locState.permissionGranted() && cachedLat != null && cachedLng != null) {
      this.lat.set(cachedLat);
      this.lng.set(cachedLng);
      this.mapMsg.set('GPS location active');
      this.redraw(true);
      this.locState.ensureBackgroundTracking((la, ln) => {
        this.zone.run(() => {
          this.lat.set(la);
          this.lng.set(ln);
          this.redraw(false);
        });
      });
      return;
    }

    if (!navigator.geolocation) {
      this.mapErr.set('Geolocation not supported in this browser');
      return;
    }

    this.mapBusy.set(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.zone.run(() => {
          const la = +Number(pos.coords.latitude).toFixed(6);
          const ln = +Number(pos.coords.longitude).toFixed(6);
          this.locState.savePosition(la, ln);
          this.lat.set(la);
          this.lng.set(ln);
          this.mapBusy.set(false);
          this.mapMsg.set(`GPS locked (±${Math.round(pos.coords.accuracy || 0)} m)`);
          this.redraw(true);
          void this.pushLocationToHub();

          this.locState.ensureBackgroundTracking((nLa, nLn) => {
            this.zone.run(() => {
              this.lat.set(nLa);
              this.lng.set(nLn);
              this.redraw(false);
            });
          });

          this.http.get<any>(`${this.api}/geo/reverse`, {
            params: { lat: String(la), lng: String(ln) }
          }).subscribe({
            next: (r) => {
              const d = r?.data ?? r;
              const name = d?.displayName || d?.DisplayName || d?.address || d?.formattedAddress || `${la}, ${ln}`;
              this.locState.savePosition(la, ln, String(name));
              this.currentPlaceName.set(String(name));
            },
            error: () => this.currentPlaceName.set(`${la.toFixed(5)}, ${ln.toFixed(5)}`)
          });
        });
      },
      () => {
        this.zone.run(() => {
          this.mapBusy.set(false);
          this.mapErr.set('Unable to access GPS — allow location permission.');
        });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 }
    );
  }

  toggleLiveTrack(): void {
    if (this.liveTrack()) {
      this.clearPushTimer();
      this.liveTrack.set(false);
      this.mapMsg.set('Live GPS broadcasting paused');
      return;
    }
    this.liveTrack.set(true);
    this.mapMsg.set('Live GPS tracking ON — sharing your movement in real time');
    this.locState.ensureBackgroundTracking((la, ln) => {
      this.zone.run(() => {
        this.lat.set(la);
        this.lng.set(ln);
        this.updatePeerDistance();
        this.redraw(false);
        void this.pushLocationToHub();
      });
    });

    this.clearPushTimer();
    this.pushTimer = setInterval(() => void this.pushLocationToHub(), 5000);
  }

  private clearPushTimer(): void {
    if (this.pushTimer) {
      clearInterval(this.pushTimer);
      this.pushTimer = null;
    }
  }

  private async pushLocationToHub(): Promise<void> {
    const rideId = this.selectedRideId;
    const la = this.lat(), ln = this.lng();
    if (!rideId || la == null || ln == null) return;
    try { await this.signalR.sendLocation(rideId, la, ln, 20); } catch { /* */ }
  }

  shareToServer(): void {
    if (this.lat() == null || this.lng() == null) return;
    this.mapBusy.set(true);
    this.http.post<any>(`${this.api}/locations/me`, {
      latitude: this.lat(),
      longitude: this.lng(),
      accuracyMeters: 20,
      shareMode: 2
    }).subscribe({
      next: (r) => { this.mapBusy.set(false); this.mapMsg.set(r?.message || 'Location shared to server'); },
      error: (e) => { this.mapBusy.set(false); this.mapErr.set(e.error?.message || 'Share failed'); }
    });
  }

  rideLabel(ride: any): string {
    const s = ride.sourceAddress || ride.route?.sourceAddress || ride.pickupAddress || 'Ride';
    const st = ride.status || '';
    const short = String(s).length > 28 ? String(s).slice(0, 28) + '…' : String(s);
    return `${short} (${st})`;
  }

  private updatePeerDistance(): void {
    const la = this.lat(), ln = this.lng(), pla = this.peerLat(), pln = this.peerLng();
    if (la != null && ln != null && pla != null && pln != null) {
      const km = this.haversineKm([la, ln], [pla, pln]);
      this.peerDistKm.set(+km.toFixed(2));
      this.peerEtaMin.set(Math.max(1, Math.round((km / 28) * 60)));
    } else {
      this.peerDistKm.set(null);
      this.peerEtaMin.set(null);
    }
  }

  async onRideSelect(): Promise<void> {
    this.subs.forEach(s => s.unsubscribe());
    this.subs = [];
    this.peerLat.set(null);
    this.peerLng.set(null);

    if (this.lastJoinedRide && this.lastJoinedRide !== this.selectedRideId) {
      try { await this.signalR.leaveRide(this.lastJoinedRide); } catch { /* */ }
      this.lastJoinedRide = null;
    }

    const id = this.selectedRideId;
    if (!id) return;

    try {
      await this.signalR.connect();
      await this.signalR.joinRide(id);
      this.lastJoinedRide = id;
      this.mapMsg.set('Connected to live ride tracking');

      this.subs.push(
        this.signalR.location$.subscribe((e) => {
          if (String(e.rideId) !== String(id)) return;
          const myId = this.myUserId();
          if (myId && String(e.userId) === String(myId)) return;
          this.peerLat.set(e.latitude);
          this.peerLng.set(e.longitude);
          this.updatePeerDistance();
          this.redraw(false);
        })
      );

      if (this.lat() == null) this.useMyLocation();
      if (!this.liveTrack()) this.toggleLiveTrack();
    } catch {
      this.mapErr.set('Could not connect to live ride hub');
    }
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

  private leafletCarIcon(): any {
    return L.divIcon({
      className: 'rs-car-pin',
      html: `<div style="width:36px;height:36px;border-radius:50%;background:#16a34a;border:2.5px solid #fff;box-shadow:0 4px 12px rgba(15,23,42,0.35);display:grid;place-items:center;color:#fff;font-size:11px;font-weight:900;">CAR</div>`,
      iconSize: [36, 36],
      iconAnchor: [18, 18]
    });
  }

  private pin(color: string): any {
    return L.divIcon({
      className: 'rs-leaflet-pin',
      html: `<div style="background:${color};width:15px;height:15px;border-radius:50%;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>`,
      iconSize: [15, 15],
      iconAnchor: [7, 7]
    });
  }

  private getMatchRadiusZone(): { center: [number, number]; radiusMeters: number } | null {
    const sla = this.srcLat(), sln = this.srcLng(), dla = this.dstLat(), dln = this.dstLng();
    if (sla != null && sln != null && dla != null && dln != null) {
      const midLat = (sla + dla) / 2;
      const midLng = (sln + dln) / 2;
      const halfKm = this.haversineKm([sla, sln], [dla, dln]) / 2;
      const radiusMeters = Math.max(1500, Math.round((halfKm + 1.2) * 1000));
      return { center: [midLat, midLng], radiusMeters };
    }
    if (sla != null && sln != null) return { center: [sla, sln], radiusMeters: 2500 };
    const la = this.lat(), ln = this.lng();
    if (la != null && ln != null) return { center: [la, ln], radiusMeters: 3000 };
    return null;
  }

  private redraw(shouldFit = false): void {
    this.ensureMapClickHandler();

    if (this.mapProvider() === 'google' && this.gMap) {
      this.redrawGoogle(shouldFit);
    } else if (this.lMap && this.lLayer) {
      this.redrawLeaflet(shouldFit);
    }
  }

  private openGInfo(marker: any, roleBadge: string, detailText: string): void {
    if (!this.gInfoWindow || !this.gMap) return;
    const html = `
      <div style="font-family:system-ui,sans-serif;padding:2px 4px;min-width:110px;">
        <div style="font-weight:800;font-size:13px;color:#0f172a;">${roleBadge}</div>
        ${detailText ? `<div style="font-size:11px;color:#475569;margin-top:2px;">${detailText}</div>` : ''}
      </div>`;
    this.gInfoWindow.setContent(html);
    this.gInfoWindow.open({ anchor: marker, map: this.gMap });
  }

  private redrawGoogle(shouldFit: boolean): void {
    this.zone.runOutsideAngular(() => {
      this.gMarkers.forEach(m => m.setMap(null));
      this.gMarkers = [];
      this.gCircles.forEach(c => c.setMap(null));
      this.gCircles = [];
      if (this.gPolyline) { this.gPolyline.setMap(null); this.gPolyline = null; }

      const bounds = new google.maps.LatLngBounds();
      let count = 0;

      const zone = this.getMatchRadiusZone();
      if (zone) {
        const circle = new google.maps.Circle({
          map: this.gMap,
          center: { lat: zone.center[0], lng: zone.center[1] },
          radius: zone.radiusMeters,
          strokeColor: '#ef4444',
          strokeOpacity: 0.78,
          strokeWeight: 2,
          fillColor: '#ef4444',
          fillOpacity: 0.10,
          clickable: false
        });
        this.gCircles.push(circle);
      }

      if (this.routeCoords.length > 1) {
        const path = this.routeCoords.map(c => ({ lat: c[0], lng: c[1] }));
        this.gPolyline = new google.maps.Polyline({
          path, geodesic: true, strokeColor: '#2563eb', strokeOpacity: 0.94, strokeWeight: 5
        });
        this.gPolyline.setMap(this.gMap);
        path.forEach(p => { bounds.extend(p); count++; });
      }

      const addGPin = (lat: number, lng: number, color: string, roleTitle: string, detailText = '') => {
        const marker = new google.maps.Marker({
          position: { lat, lng }, map: this.gMap, title: roleTitle,
          icon: { path: google.maps.SymbolPath.CIRCLE, scale: 8.5, fillColor: color, fillOpacity: 1, strokeColor: '#ffffff', strokeWeight: 2.5 }
        });
        marker.addListener('click', () => this.openGInfo(marker, roleTitle, detailText));
        this.gMarkers.push(marker);
        bounds.extend({ lat, lng });
        count++;
      };

      const addGCarPin = (lat: number, lng: number, roleTitle: string, detailText = '') => {
        const marker = new google.maps.Marker({
          position: { lat, lng }, map: this.gMap, title: roleTitle, zIndex: 1300,
          icon: { url: this.carSvgDataUrl(), scaledSize: new google.maps.Size(38, 38), anchor: new google.maps.Point(19, 19) }
        });
        marker.addListener('click', () => this.openGInfo(marker, roleTitle, detailText));
        this.gMarkers.push(marker);
        bounds.extend({ lat, lng });
        count++;
      };

      const la = this.lat(), ln = this.lng();
      if (la != null && ln != null) {
        if (this.isDriver()) addGCarPin(la, ln, 'You (Driver)', this.fullName());
        else addGPin(la, ln, '#3b82f6', 'You (Passenger)', this.fullName());
      }

      const pla = this.peerLat(), pln = this.peerLng();
      if (pla != null && pln != null) {
        if (!this.isDriver()) addGCarPin(pla, pln, 'Driver', 'Live Driver Location');
        else addGPin(pla, pln, '#7c3aed', 'Passenger', 'Live Passenger Location');
      }

      if (!this.isDriver() && this.nearby().length) {
        for (const n of this.nearby()) {
          const nla = Number(n.latitude ?? n.lat);
          const nln = Number(n.longitude ?? n.lng);
          if (!Number.isNaN(nla) && !Number.isNaN(nln)) {
            addGCarPin(nla, nln, 'Driver', n.name || n.userName || 'Nearby Driver');
          }
        }
      }

      const sla = this.srcLat(), sln = this.srcLng();
      if (sla != null && sln != null) addGPin(sla, sln, '#16a34a', this.isDriver() ? 'Start (A)' : 'Pickup (A)', this.routeSource());

      const dla = this.dstLat(), dln = this.dstLng();
      if (dla != null && dln != null) addGPin(dla, dln, '#e11d48', this.isDriver() ? 'End (B)' : 'Drop-off (B)', this.routeDest());

      if (shouldFit) {
        if (count > 1) this.gMap.fitBounds(bounds, 44);
        else if (count === 1) { this.gMap.setCenter(bounds.getCenter()); this.gMap.setZoom(14); }
      }
      this.fixSize();
    });
  }

  private redrawLeaflet(shouldFit: boolean): void {
    this.zone.runOutsideAngular(() => {
      this.lLayer.clearLayers();
      const bounds: [number, number][] = [];

      const zone = this.getMatchRadiusZone();
      if (zone) {
        L.circle(zone.center, {
          radius: zone.radiusMeters, color: '#ef4444', weight: 2, opacity: 0.78, fillColor: '#ef4444', fillOpacity: 0.10
        }).addTo(this.lLayer);
      }

      if (this.routeCoords.length > 1) {
        L.polyline(this.routeCoords, { color: '#2563eb', weight: 5, opacity: 0.94 }).addTo(this.lLayer);
        this.routeCoords.forEach(c => bounds.push(c));
      }

      const la = this.lat(), ln = this.lng();
      if (la != null && ln != null) {
        const icon = this.isDriver() ? this.leafletCarIcon() : this.pin('#3b82f6');
        const label = this.isDriver() ? `<b>You (Driver)</b><br/>${this.fullName()}` : `<b>You (Passenger)</b><br/>${this.fullName()}`;
        L.marker([la, ln], { icon, zIndexOffset: 1000 }).bindPopup(label).addTo(this.lLayer);
        bounds.push([la, ln]);
      }

      const pla = this.peerLat(), pln = this.peerLng();
      if (pla != null && pln != null) {
        const icon = !this.isDriver() ? this.leafletCarIcon() : this.pin('#7c3aed');
        const label = !this.isDriver() ? '<b>Driver</b><br/>Live Driver Location' : '<b>Passenger</b><br/>Live Passenger Location';
        L.marker([pla, pln], { icon, zIndexOffset: 1200 }).bindPopup(label).addTo(this.lLayer);
        bounds.push([pla, pln]);
      }

      if (!this.isDriver() && this.nearby().length) {
        for (const n of this.nearby()) {
          const nla = Number(n.latitude ?? n.lat);
          const nln = Number(n.longitude ?? n.lng);
          if (!Number.isNaN(nla) && !Number.isNaN(nln)) {
            L.marker([nla, nln], { icon: this.leafletCarIcon() })
              .bindPopup(`<b>Driver</b><br/>${n.name || n.userName || 'Nearby Driver'}`)
              .addTo(this.lLayer);
            bounds.push([nla, nln]);
          }
        }
      }

      const sla = this.srcLat(), sln = this.srcLng();
      if (sla != null && sln != null) {
        L.marker([sla, sln], { icon: this.pin('#16a34a') })
          .bindPopup(`<b>${this.isDriver() ? 'Start (A)' : 'Pickup (A)'}</b><br/>${this.routeSource()}`)
          .addTo(this.lLayer);
        bounds.push([sla, sln]);
      }

      const dla = this.dstLat(), dln = this.dstLng();
      if (dla != null && dln != null) {
        L.marker([dla, dln], { icon: this.pin('#e11d48') })
          .bindPopup(`<b>${this.isDriver() ? 'End (B)' : 'Drop-off (B)'}</b><br/>${this.routeDest()}`)
          .addTo(this.lLayer);
        bounds.push([dla, dln]);
      }

      if (shouldFit) {
        if (bounds.length > 1) this.lMap.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
        else if (bounds.length === 1) this.lMap.setView(bounds[0], 14);
      }
      this.fixSize();
    });
  }
}