import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { LocationApiService, PlaceSearchResult } from '../../core/services/location-api.service';
import { environment } from '../../../environments/environment';

import {
  CommutePlace,
  RAWALPINDI_ISLAMABAD_PLACES,
  findMatchingTwinCitiesPlaces
} from '../../core/constants/places.constants';

interface DayOption {
  key: string;
  label: string;
  active: boolean;
}

@Component({
  selector: 'app-route-form',
  standalone: true,
  imports: [CommonModule, FormsModule],

  template: `
    <div class="rs-page">

      <header class="head">
        <div>
          <div class="chips">
            <span class="chip">Daily Repeat Corridor</span>
            <span class="chip gold">Pakistan</span>
          </div>

          <h1>
            {{ isEdit ? 'Edit Repeat Route' : 'Publish Repeat Route' }}
          </h1>

          <p class="sub">
            Search and select pickup and drop-off places anywhere in Pakistan.
          </p>
        </div>
      </header>

      <form (ngSubmit)="submit()" class="card form-card">

        <div class="sec">
          <label class="lbl">Publish as</label>
          <div class="role-grid">
            <label class="opt-card" [class.on]="routeType === 'Driver'">
              <input type="radio" [(ngModel)]="routeType" name="rt" value="Driver" />
              <div>
                <strong>Driver Route</strong>
                <p>Offer seats in your car or bike along your daily corridor</p>
              </div>
            </label>
            <label class="opt-card" [class.on]="routeType === 'Passenger'">
              <input type="radio" [(ngModel)]="routeType" name="rt" value="Passenger" />
              <div>
                <strong>Passenger Route</strong>
                <p>Request repeat rides to campus or office every weekday</p>
              </div>
            </label>
          </div>
        </div>

        <div class="sec">
          <label class="lbl">
            <span class="dot green">🟢</span>
            Source / Pickup Place (Pakistan)
          </label>
          <div class="place-box">
            <div class="input-with-action">
              <input
                class="inp place-inp"
                [(ngModel)]="sourceSearch"
                name="srcSearch"
                placeholder="Type any place (e.g. Saddar, F-10, Commercial Market, Faizabad)..."
                (input)="onSourceSearchInput()"
                autocomplete="off"
              />
              <button type="button" class="btn-detect" (click)="searchSourcePlace()" [disabled]="sourceSearching()" title="Search place">
                {{ sourceSearching() ? 'Searching...' : '🔎 Search' }}
              </button>
              <button type="button" class="btn-detect" (click)="detectCurrentLocationForSource()" title="Use Current GPS Location">
                📍 GPS
              </button>
            </div>

            @if (sourceAddress) {
              <div class="picked-place-card">
                <span class="pp-tag">SELECTED PICKUP</span>
                <strong class="pp-name">{{ sourceAddress }}</strong>
              </div>
            }

            @if (sourceSuggestions().length > 0) {
              <ul class="suggestions-list">
                @for (place of sourceSuggestions(); track place.name) {
                  <li>
                    <button type="button" class="sugg-item" (click)="selectSource(place)">
                      <div class="sugg-text">
                        <strong>{{ place.name }}</strong>
                        <span class="sugg-badge">{{ place.category }}</span>
                      </div>
                      <span class="sugg-area">{{ place.area }}</span>
                    </button>
                  </li>
                }
              </ul>
            }

            <div class="quick-chips">
              <span class="chips-title">Popular:</span>
              <button type="button" class="chip-btn" (click)="pickQuickSource('Faizabad Interchange, Islamabad')">Faizabad</button>
              <button type="button" class="chip-btn" (click)="pickQuickSource('Saddar (Bank Road / Cantt), Rawalpindi')">Saddar</button>
              <button type="button" class="chip-btn" (click)="pickQuickSource('Commercial Market, Satellite Town, Rawalpindi')">Commercial Mkt</button>
              <button type="button" class="chip-btn" (click)="pickQuickSource('F-10 Markaz, Islamabad')">F-10</button>
              <button type="button" class="chip-btn" (click)="pickQuickSource('I-8 Markaz, Islamabad')">I-8</button>
              <button type="button" class="chip-btn" (click)="pickQuickSource('Bahria Town Phase 4 (Civic Center / Arena), Rawalpindi')">Bahria Ph 4</button>
            </div>

            <div class="area-filter-row">
              <span class="filter-lbl">Browse:</span>
              <button type="button" class="area-pill" [class.on]="activeSourceArea === 'Islamabad'" (click)="filterSourceByArea('Islamabad')">Islamabad</button>
              <button type="button" class="area-pill" [class.on]="activeSourceArea === 'Rawalpindi'" (click)="filterSourceByArea('Rawalpindi')">Rawalpindi</button>
              <button type="button" class="area-pill" [class.on]="activeSourceArea === 'University'" (click)="filterSourceByArea('University')">Universities</button>
              <button type="button" class="area-pill" [class.on]="activeSourceArea === 'Commercial'" (click)="filterSourceByArea('Commercial')">Commercial</button>
            </div>
          </div>
        </div>

        <div class="sec">
          <label class="lbl">
            <span class="dot red">🔴</span>
            Destination / Drop-off Place (Pakistan)
          </label>
          <div class="place-box">
            <div class="input-with-action">
              <input
                class="inp place-inp"
                [(ngModel)]="destinationSearch"
                name="dstSearch"
                placeholder="Type destination (e.g. NUST, Blue Area, Centaurus, FAST, Secretariat)..."
                (input)="onDestSearchInput()"
                autocomplete="off"
              />
              <button type="button" class="btn-detect" (click)="searchDestinationPlace()" [disabled]="destSearching()" title="Search place">
                {{ destSearching() ? 'Searching...' : '🔎 Search' }}
              </button>
              <button type="button" class="btn-detect" (click)="detectCurrentLocationForDestination()" title="Use Current GPS Location">
                📍 GPS
              </button>
            </div>

            @if (destinationAddress) {
              <div class="picked-place-card dest">
                <span class="pp-tag dest">SELECTED DESTINATION</span>
                <strong class="pp-name">{{ destinationAddress }}</strong>
              </div>
            }

            @if (destSuggestions().length > 0) {
              <ul class="suggestions-list">
                @for (place of destSuggestions(); track place.name) {
                  <li>
                    <button type="button" class="sugg-item" (click)="selectDest(place)">
                      <div class="sugg-text">
                        <strong>{{ place.name }}</strong>
                        <span class="sugg-badge">{{ place.category }}</span>
                      </div>
                      <span class="sugg-area">{{ place.area }}</span>
                    </button>
                  </li>
                }
              </ul>
            }

            <div class="quick-chips">
              <span class="chips-title">Popular:</span>
              <button type="button" class="chip-btn" (click)="pickQuickDest('Blue Area (Jinnah Avenue), Islamabad')">Blue Area</button>
              <button type="button" class="chip-btn" (click)="pickQuickDest('NUST (National University of Sciences & Tech), H-12 Campus, Islamabad')">NUST</button>
              <button type="button" class="chip-btn" (click)="pickQuickDest('FAST-NUCES, H-11 Campus, Islamabad')">FAST</button>
              <button type="button" class="chip-btn" (click)="pickQuickDest('COMSATS University Islamabad, Park Road, Chak Shahzad')">COMSATS</button>
              <button type="button" class="chip-btn" (click)="pickQuickDest('Pak Secretariat, Constitution Avenue, Islamabad')">Secretariat</button>
              <button type="button" class="chip-btn" (click)="pickQuickDest('Giga Mall (World Trade Center), DHA Phase 2, GT Road')">Giga Mall</button>
            </div>

            <div class="area-filter-row">
              <span class="filter-lbl">Browse:</span>
              <button type="button" class="area-pill" [class.on]="activeDestArea === 'Islamabad'" (click)="filterDestByArea('Islamabad')">Islamabad</button>
              <button type="button" class="area-pill" [class.on]="activeDestArea === 'Rawalpindi'" (click)="filterDestByArea('Rawalpindi')">Rawalpindi</button>
              <button type="button" class="area-pill" [class.on]="activeDestArea === 'University'" (click)="filterDestByArea('University')">Universities</button>
              <button type="button" class="area-pill" [class.on]="activeDestArea === 'Commercial'" (click)="filterDestByArea('Commercial')">Commercial</button>
            </div>
          </div>
        </div>

        @if (sourceAddress && destinationAddress) {
          <div class="corridor-summary">
            <div class="cs-head">ACTIVE CORRIDOR MATCHING ROUTE</div>
            <div class="cs-body">
              <div class="cs-point">
                <span class="cs-icon g">●</span>
                <span class="cs-text"><strong>From:</strong> {{ sourceAddress }}</span>
              </div>
              <div class="cs-arrow">↓</div>
              <div class="cs-point">
                <span class="cs-icon r">●</span>
                <span class="cs-text"><strong>To:</strong> {{ destinationAddress }}</span>
              </div>
            </div>
          </div>
        }

        <div class="row2">
          <label class="lbl">
            Preferred Departure Time
            <input class="inp" type="time" [(ngModel)]="preferredDepartureTime" name="time" required />
          </label>
          <label class="lbl">
            Time Tolerance (minutes)
            <select class="inp" [(ngModel)]="timeToleranceMinutes" name="tol">
              <option [ngValue]="5">± 5 min</option>
              <option [ngValue]="10">± 10 min</option>
              <option [ngValue]="15">± 15 min (Recommended)</option>
              <option [ngValue]="20">± 20 min</option>
              <option [ngValue]="30">± 30 min</option>
            </select>
          </label>
        </div>

        <div class="sec">
          <label class="lbl">Active Days of Week</label>
          <div class="day-chips">
            @for (d of days; track d.key) {
              <button type="button" class="day-btn" [class.on]="d.active" (click)="toggleDay(d)">
                {{ d.label }}
              </button>
            }
          </div>
        </div>

        @if (routeType === 'Driver') {
          <div class="row2">
            <label class="lbl">
              Available Seats
              <select class="inp" [(ngModel)]="availableSeats" name="seats">
                <option [ngValue]="1">1 seat</option>
                <option [ngValue]="2">2 seats</option>
                <option [ngValue]="3">3 seats</option>
                <option [ngValue]="4">4 seats</option>
              </select>
            </label>
            <label class="lbl">
              Fare Contribution (PKR, optional)
              <input class="inp" type="number" [(ngModel)]="estimatedFare" name="fare" placeholder="e.g. 250" />
            </label>
          </div>
        }

        @if (err()) { <p class="err">{{ err() }}</p> }
        @if (msg()) { <p class="ok">{{ msg() }}</p> }

        <div class="actions">
          <button type="submit" class="btn primary" [disabled]="busy()">
            {{ busy() ? 'Saving Route…' : (isEdit ? 'Update Route' : 'Publish Repeat Route') }}
          </button>
          <button type="button" class="btn ghost" (click)="cancel()">Cancel</button>
        </div>
      </form>
    </div>
  `,

  styles: [`
    .head { margin-bottom: 1.1rem; }
    .chips { display: flex; gap: 0.4rem; margin-bottom: 0.4rem; flex-wrap: wrap; }
    .chip {
      font-size: 0.72rem; font-weight: 800; padding: 0.28rem 0.7rem; border-radius: 999px;
      background: #e8f8f1; color: #0b7f58;
    }
    .chip.gold { background: #fff7cc; color: #a16207; }
    h1 { margin: 0; font-size: 1.45rem; font-weight: 800; color: #0f172a; }
    .sub { margin: 0.3rem 0 0; color: #64748b; font-size: 0.9rem; }

    .form-card {
      background: rgba(255, 255, 255, 0.82);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      border: 1px solid rgba(255, 255, 255, 0.95);
      border-radius: 20px;
      padding: 1.35rem;
      box-shadow: 0 12px 40px rgba(15, 23, 42, 0.08);
      max-width: 720px;
    }

    .sec { margin-bottom: 1.15rem; }
    .lbl {
      display: block; font-size: 0.82rem; font-weight: 700; color: #334155; margin-bottom: 0.4rem;
    }
    .dot { font-size: 0.75rem; margin-right: 0.25rem; }

    .inp {
      display: block; width: 100%; min-height: 44px; padding: 0.55rem 0.85rem;
      border-radius: 12px; border: 1px solid rgba(203, 213, 225, 0.95);
      font-size: 0.92rem; color: #0f172a;
      background: rgba(255, 255, 255, 0.72);
      backdrop-filter: blur(8px);
      font-family: inherit;
    }
    .inp:focus {
      outline: none; border-color: #0d9f6e;
      box-shadow: 0 0 0 3px rgba(13, 159, 110, 0.12);
    }

    .role-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.65rem; }
    @media (max-width: 560px) { .role-grid { grid-template-columns: 1fr; } }

    .opt-card {
      display: flex; gap: 0.65rem; align-items: flex-start;
      padding: 0.75rem 0.9rem; border-radius: 14px; cursor: pointer;
      border: 1px solid rgba(255, 255, 255, 0.9);
      background: rgba(255, 255, 255, 0.5);
      backdrop-filter: blur(10px);
      transition: all 0.15s ease;
    }
    .opt-card.on {
      border-color: rgba(13, 159, 110, 0.45);
      background: rgba(240, 253, 244, 0.85);
      box-shadow: 0 0 0 2px rgba(13, 159, 110, 0.12);
    }
    .opt-card input { margin-top: 3px; accent-color: #0d9f6e; }
    .opt-card strong { font-size: 0.9rem; color: #0f172a; display: block; }
    .opt-card p { margin: 0.15rem 0 0; font-size: 0.75rem; color: #64748b; line-height: 1.3; }

    .place-box { position: relative; }
    .input-with-action { display: flex; gap: 0.4rem; flex-wrap: wrap; }
    .place-inp { flex: 1; min-width: 140px; }

    .btn-detect {
      min-height: 44px; padding: 0 0.85rem; border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.9);
      background: rgba(255, 255, 255, 0.55);
      backdrop-filter: blur(10px);
      font-weight: 700; font-size: 0.82rem; color: #0f172a;
      cursor: pointer; white-space: nowrap; font-family: inherit;
    }
    .btn-detect:hover {
      background: rgba(232, 248, 241, 0.9);
      border-color: #a7f3d0; color: #0b7f58;
    }

    .picked-place-card {
      margin-top: 0.4rem; padding: 0.55rem 0.75rem; border-radius: 12px;
      background: rgba(240, 253, 244, 0.9); border: 1px solid #a7f3d0;
    }
    .picked-place-card.dest { background: rgba(254, 242, 242, 0.9); border-color: #fecaca; }
    .pp-tag { font-size: 0.65rem; font-weight: 800; letter-spacing: 0.04em; color: #0b7f58; display: block; }
    .pp-tag.dest { color: #dc2626; }
    .pp-name { font-size: 0.88rem; color: #0f172a; }

    .suggestions-list {
      list-style: none; margin: 0.35rem 0 0; padding: 0;
      background: rgba(255, 255, 255, 0.95);
      border: 1px solid #cbd5e1; border-radius: 12px;
      max-height: 220px; overflow-y: auto;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
      z-index: 50; position: relative;
    }
    .sugg-item {
      width: 100%; text-align: left; padding: 0.6rem 0.85rem;
      border: none; background: transparent; border-bottom: 1px solid #f1f5f9;
      cursor: pointer; display: flex; justify-content: space-between; align-items: center;
      font-family: inherit;
    }
    .sugg-item:hover { background: #f0fdf4; }
    .sugg-text strong { display: block; font-size: 0.88rem; color: #0f172a; font-weight: 700; }
    .sugg-badge {
      display: inline-block; font-size: 0.65rem; font-weight: 700; color: #047857;
      background: #d1fae5; padding: 0.1rem 0.45rem; border-radius: 999px; margin-top: 0.2rem;
    }
    .sugg-area { font-size: 0.75rem; color: #64748b; font-weight: 600; }

    .quick-chips {
      display: flex; flex-wrap: wrap; gap: 0.35rem; align-items: center; margin-top: 0.45rem;
    }
    .chips-title { font-size: 0.72rem; font-weight: 700; color: #94a3b8; }
    .chip-btn {
      background: rgba(255, 255, 255, 0.55);
      border: 1px solid rgba(255, 255, 255, 0.9);
      border-radius: 999px; padding: 0.25rem 0.65rem;
      font-size: 0.74rem; font-weight: 700; color: #334155;
      cursor: pointer; font-family: inherit;
      backdrop-filter: blur(8px);
    }
    .chip-btn:hover { background: #e8f8f1; border-color: #a7f3d0; color: #0b7f58; }

    .area-filter-row {
      display: flex; flex-wrap: wrap; gap: 0.3rem; align-items: center; margin-top: 0.45rem;
    }
    .filter-lbl { font-size: 0.72rem; font-weight: 700; color: #94a3b8; }
    .area-pill {
      border-radius: 999px; padding: 0.28rem 0.7rem;
      font-size: 0.74rem; font-weight: 700; cursor: pointer; font-family: inherit;
      border: 1px solid rgba(255, 255, 255, 0.9);
      background: rgba(255, 255, 255, 0.5);
      color: #475569;
      backdrop-filter: blur(8px);
    }
    .area-pill.on {
      background: linear-gradient(145deg, #4ade80 0%, #22c55e 45%, #16a34a 100%);
      color: #fff; border-color: transparent;
      box-shadow:
        0 1px 0 rgba(255, 255, 255, 0.45) inset,
        0 4px 12px rgba(22, 163, 74, 0.35);
    }

    .corridor-summary {
      margin: 0.5rem 0 1rem; padding: 0.85rem 1rem; border-radius: 14px;
      background: rgba(232, 248, 241, 0.75);
      border: 1px solid rgba(167, 243, 208, 0.9);
      backdrop-filter: blur(10px);
    }
    .cs-head {
      font-size: 0.7rem; font-weight: 800; letter-spacing: 0.04em;
      color: #0b7f58; margin-bottom: 0.5rem;
    }
    .cs-point { display: flex; gap: 0.5rem; align-items: flex-start; }
    .cs-icon.g { color: #12b76a; }
    .cs-icon.r { color: #e11d48; }
    .cs-text { font-size: 0.88rem; color: #0f172a; }
    .cs-arrow { margin: 0.2rem 0 0.2rem 0.15rem; color: #94a3b8; font-size: 0.85rem; }

    .row2 {
      display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; margin-bottom: 1rem;
    }
    @media (max-width: 560px) { .row2 { grid-template-columns: 1fr; } }

    /* ===== GLASS DAY CHIPS ===== */
    .day-chips {
      display: flex; flex-wrap: wrap; gap: 0.45rem; margin-top: 0.35rem;
    }
    .day-btn {
      min-width: 48px; min-height: 40px; padding: 0 0.8rem;
      border-radius: 999px; font-weight: 800; font-size: 0.82rem;
      font-family: inherit; cursor: pointer; color: #475569;
      border: 1px solid rgba(255, 255, 255, 0.9);
      background: rgba(255, 255, 255, 0.55);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      box-shadow:
        0 1px 0 rgba(255, 255, 255, 0.75) inset,
        0 4px 14px rgba(15, 23, 42, 0.06);
      transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.12s ease;
    }
    .day-btn:hover {
      background: rgba(255, 255, 255, 0.88);
      transform: translateY(-1px);
    }
    .day-btn.on {
      color: #fff;
      border-color: rgba(255, 255, 255, 0.35);
      background: linear-gradient(145deg, #4ade80 0%, #22c55e 45%, #16a34a 100%);
      box-shadow:
        0 1px 0 rgba(255, 255, 255, 0.45) inset,
        0 -2px 5px rgba(0, 0, 0, 0.12) inset,
        0 6px 14px rgba(22, 163, 74, 0.35);
      position: relative;
    }
    .day-btn.on::before {
      content: '';
      position: absolute;
      left: 3px; right: 3px; top: 2px; height: 40%;
      border-radius: 10px 10px 40% 40%;
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.45), transparent);
      pointer-events: none;
    }

    .err {
      margin: 0.5rem 0; padding: 0.65rem 0.85rem; border-radius: 12px;
      background: #fff1f2; color: #be123c; font-weight: 600; font-size: 0.88rem;
    }
    .ok {
      margin: 0.5rem 0; padding: 0.65rem 0.85rem; border-radius: 12px;
      background: #ecfdf5; color: #047857; font-weight: 600; font-size: 0.88rem;
    }

    /* ===== GLASS ACTIONS ===== */
    .actions {
      display: flex; flex-wrap: wrap; gap: 0.65rem; margin-top: 1.15rem; align-items: center;
    }
    .btn {
      min-height: 48px; padding: 0 1.35rem; border-radius: 999px;
      font-weight: 800; font-size: 0.92rem; font-family: inherit;
      cursor: pointer; border: none;
      transition: transform 0.12s ease, filter 0.12s ease;
    }
    .btn:active:not(:disabled) { transform: scale(0.98); }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }

    .btn.primary {
      color: #fff;
      background: linear-gradient(145deg, #4ade80 0%, #22c55e 45%, #16a34a 100%);
      box-shadow:
        0 1px 0 rgba(255, 255, 255, 0.45) inset,
        0 -2px 5px rgba(0, 0, 0, 0.12) inset,
        0 8px 18px rgba(22, 163, 74, 0.38);
      backdrop-filter: blur(8px);
      position: relative;
    }
    .btn.primary::before {
      content: '';
      position: absolute;
      left: 10%; right: 10%; top: 3px; height: 42%;
      border-radius: 999px;
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.4), transparent);
      pointer-events: none;
    }
    .btn.primary:hover:not(:disabled) { filter: brightness(1.05); }

    .btn.ghost {
      color: #475569;
      border: 1px solid rgba(255, 255, 255, 0.95);
      background: rgba(255, 255, 255, 0.55);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.06);
    }
    .btn.ghost:hover { background: rgba(255, 255, 255, 0.92); }

    @media (max-width: 560px) {
      .actions { flex-direction: column; align-items: stretch; }
      .actions .btn { width: 100%; }
      .day-btn { flex: 1 1 calc(25% - 0.45rem); min-width: 0; }
      .input-with-action { flex-direction: column; }
      .btn-detect { width: 100%; }
    }
  `]
})
export class RouteFormComponent implements OnInit {
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private locationApi = inject(LocationApiService);

  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  isEdit = false;
  routeId: string | null = null;

  routeType: 'Driver' | 'Passenger' = 'Passenger';

  sourceSearch = '';
  destinationSearch = '';
  sourceAddress = '';
  destinationAddress = '';
  sourceSelectedAddress = '';
  destinationSelectedAddress = '';

  sourceLatitude: number | null = null;
  sourceLongitude: number | null = null;
  destinationLatitude: number | null = null;
  destinationLongitude: number | null = null;

  preferredDepartureTime = '08:00';
  timeToleranceMinutes = 15;
  availableSeats = 3;
  estimatedFare: number | null = null;

  activeSourceArea: string | null = null;
  activeDestArea: string | null = null;

  days: DayOption[] = [
    { key: 'monday', label: 'Mon', active: true },
    { key: 'tuesday', label: 'Tue', active: true },
    { key: 'wednesday', label: 'Wed', active: true },
    { key: 'thursday', label: 'Thu', active: true },
    { key: 'friday', label: 'Fri', active: true },
    { key: 'saturday', label: 'Sat', active: false },
    { key: 'sunday', label: 'Sun', active: false }
  ];

  sourceSuggestions = signal<CommutePlace[]>([]);
  destSuggestions = signal<CommutePlace[]>([]);
  sourceSearching = signal(false);
  destSearching = signal(false);
  busy = signal(false);
  err = signal('');
  msg = signal('');

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.isEdit = true;
      this.routeId = id;
      this.loadExistingRoute(id);
    }
  }

  loadExistingRoute(id: string): void {
    this.busy.set(true);
    this.err.set('');

    this.http.get<any>(`${this.api}/routes/${id}`).subscribe({
      next: (res) => {
        const d = res?.data ?? res;
        if (!d) {
          this.busy.set(false);
          this.err.set('Route not found.');
          return;
        }

        const savedType = localStorage.getItem(`routeType_${id}`);
        const backendType =
          d.routeType ||
          (d.isDriverRoute === true ? 'Driver' : d.isDriverRoute === false ? 'Passenger' : null);

        this.routeType =
          (backendType as any) ||
          (savedType as any) ||
          'Passenger';

        console.log('FINAL EDIT ROUTE TYPE:', this.routeType);

        this.sourceAddress = d.sourceAddress || '';
        this.sourceSearch = d.sourceAddress || '';
        this.sourceSelectedAddress = this.sourceAddress;

        this.destinationAddress = d.destinationAddress || '';
        this.destinationSearch = d.destinationAddress || '';
        this.destinationSelectedAddress = this.destinationAddress;

        this.sourceLatitude = d?.sourceLatitude ?? null;
        this.sourceLongitude = d?.sourceLongitude ?? null;
        this.destinationLatitude = d?.destinationLatitude ?? null;
        this.destinationLongitude = d?.destinationLongitude ?? null;

        if (d.preferredDepartureTime) {
          const t = String(d.preferredDepartureTime);
          this.preferredDepartureTime = /^\d{2}:\d{2}/.test(t)
            ? t.slice(0, 5)
            : this.preferredDepartureTime;
        }

        if (d.maximumTimeToleranceMinutes != null) {
          this.timeToleranceMinutes = Number(d.maximumTimeToleranceMinutes);
        }

        if (d.estimatedFare != null) {
          this.estimatedFare = Number(d.estimatedFare);
        }

        const backendSeats =
          d?.availableSeats ??
          d?.availableSeatCount ??
          d?.seatsAvailable ??
          d?.seatCount;

        if (backendSeats != null && !Number.isNaN(Number(backendSeats))) {
          this.availableSeats = Number(backendSeats);
        } else {
          const localSeats = localStorage.getItem(`availableSeats_${id}`);
          if (localSeats) this.availableSeats = Number(localSeats) || this.availableSeats;
        }

        this.days.forEach((day) => { day.active = false; });

        const schedList = d.schedules || d.rideSchedules || [];
        if (Array.isArray(schedList) && schedList.length) {
          this.days.forEach((day) => {
            for (const s of schedList) {
              if (s && typeof s === 'object') {
                const key = day.key;
                const pascal = key.charAt(0).toUpperCase() + key.slice(1);
                if (s[key] === true || s[pascal] === true) {
                  day.active = true;
                }
                if (
                  String(s.dayOfWeek || s.day || s.dayName || '').toLowerCase() === key
                ) {
                  day.active = s.isActive !== false;
                }
              }
            }
          });
        } else {
          this.days.forEach((day) => {
            const key = day.key;
            const pascal = key.charAt(0).toUpperCase() + key.slice(1);
            if (d[key] === true || d[pascal] === true) day.active = true;
          });
        }

        if (!this.days.some((d) => d.active)) {
          this.days.forEach((day) => {
            day.active = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].includes(day.key);
          });
        }

        this.busy.set(false);
      },
      error: (e) => {
        console.error('Failed to load route:', e);
        this.busy.set(false);
        this.err.set('Could not load route details.');
      }
    });
  }

  onSourceSearchInput(): void {
    this.activeSourceArea = null;
    const q = this.sourceSearch.trim();
    if (q !== this.sourceSelectedAddress) {
      this.sourceLatitude = null;
      this.sourceLongitude = null;
      this.sourceAddress = '';
    }
    this.sourceSuggestions.set([]);
  }

  searchSourcePlace(): void {
    const q = this.sourceSearch.trim();
    if (q.length < 2) {
      this.err.set('Please enter at least 2 characters for the pickup place.');
      return;
    }
    this.err.set('');
    this.sourceSearching.set(true);
    this.locationApi.search(q).subscribe({
      next: (response) => {
        const results = response?.data ?? [];
        const mapped = results.map((p: PlaceSearchResult) => this.toCommutePlace(p));
        this.sourceSuggestions.set(mapped);
        this.sourceSearching.set(false);
        if (!mapped.length) {
          this.err.set(`No place found for "${q}". Try adding the city, e.g. "${q}, Islamabad".`);
        }
      },
      error: (error) => {
        console.error('Source place search failed:', error);
        this.sourceSearching.set(false);
        this.sourceSuggestions.set([]);
        this.err.set('Source place search failed. Please try again.');
      }
    });
  }

  private toCommutePlace(p: PlaceSearchResult): CommutePlace {
    const parts = p.displayName.split(',').map((x: string) => x.trim()).filter(Boolean);
    return {
      name: p.displayName,
      lat: p.latitude,
      lng: p.longitude,
      area: parts.length > 1 ? parts[parts.length - 2] : 'Pakistan',
      category: 'Geocoded place'
    };
  }

  filterSourceByArea(area: string): void {
    if (this.activeSourceArea === area) {
      this.activeSourceArea = null;
      this.onSourceSearchInput();
      return;
    }
    this.activeSourceArea = area;
    if (area === 'University') {
      this.sourceSuggestions.set(
        RAWALPINDI_ISLAMABAD_PLACES.filter((p) => p.category === 'University').slice(0, 8)
      );
    } else if (area === 'Commercial') {
      this.sourceSuggestions.set(
        RAWALPINDI_ISLAMABAD_PLACES.filter((p) => p.category === 'Commercial').slice(0, 8)
      );
    } else {
      this.sourceSuggestions.set(
        RAWALPINDI_ISLAMABAD_PLACES.filter((p) => p.area === area).slice(0, 8)
      );
    }
  }

  selectSource(p: CommutePlace): void {
    this.sourceAddress = p.name;
    this.sourceSearch = p.name;
    this.sourceLatitude = p.lat;
    this.sourceLongitude = p.lng;
    this.sourceSelectedAddress = p.name;
    this.sourceSuggestions.set([]);
    this.activeSourceArea = null;
  }

  pickQuickSource(name: string): void {
    const place = RAWALPINDI_ISLAMABAD_PLACES.find((p) => p.name === name);
    if (place) {
      this.selectSource(place);
    } else {
      this.sourceAddress = name;
      this.sourceSearch = name;
      this.sourceSelectedAddress = name;
    }
  }

  detectCurrentLocationForSource(): void {
    if (!navigator.geolocation) {
      this.err.set('Geolocation is not supported by your browser.');
      return;
    }
    this.busy.set(true);
    this.err.set('');
    this.msg.set('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = +pos.coords.latitude.toFixed(6);
        const lng = +pos.coords.longitude.toFixed(6);
        this.sourceLatitude = lat;
        this.sourceLongitude = lng;
        this.http.get<any>(`${this.api}/geo/reverse?lat=${lat}&lng=${lng}`).subscribe({
          next: (r) => {
            const name =
              r?.data?.displayName ||
              r?.data?.address ||
              r?.data?.formattedAddress ||
              r?.displayName ||
              `${lat}, ${lng}`;
            this.sourceAddress = name;
            this.sourceSearch = name;
            this.sourceSelectedAddress = name;
            this.busy.set(false);
            this.msg.set('Source set from your live GPS');
          },
          error: () => {
            const name = `${lat}, ${lng}`;
            this.sourceAddress = name;
            this.sourceSearch = name;
            this.sourceSelectedAddress = name;
            this.busy.set(false);
            this.msg.set('Source set from GPS coordinates');
          }
        });
      },
      () => {
        this.busy.set(false);
        this.err.set('Unable to retrieve your current location.');
      },
      { timeout: 15000, enableHighAccuracy: true, maximumAge: 0 }
    );
  }

  detectCurrentLocationForDestination(): void {
    if (!navigator.geolocation) {
      this.err.set('Geolocation is not supported by your browser.');
      return;
    }
    this.busy.set(true);
    this.err.set('');
    this.msg.set('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = +pos.coords.latitude.toFixed(6);
        const lng = +pos.coords.longitude.toFixed(6);
        this.destinationLatitude = lat;
        this.destinationLongitude = lng;
        this.http.get<any>(`${this.api}/geo/reverse?lat=${lat}&lng=${lng}`).subscribe({
          next: (r) => {
            const name =
              r?.data?.displayName ||
              r?.data?.address ||
              r?.data?.formattedAddress ||
              r?.displayName ||
              `${lat}, ${lng}`;
            this.destinationAddress = name;
            this.destinationSearch = name;
            this.destinationSelectedAddress = name;
            this.busy.set(false);
            this.msg.set('Destination set from your live GPS');
          },
          error: () => {
            const name = `${lat}, ${lng}`;
            this.destinationAddress = name;
            this.destinationSearch = name;
            this.destinationSelectedAddress = name;
            this.busy.set(false);
            this.msg.set('Destination set from GPS coordinates');
          }
        });
      },
      () => {
        this.busy.set(false);
        this.err.set('Unable to retrieve your current location.');
      },
      { timeout: 15000, enableHighAccuracy: true, maximumAge: 0 }
    );
  }

  onDestSearchInput(): void {
    this.activeDestArea = null;
    const q = this.destinationSearch.trim();
    if (q !== this.destinationSelectedAddress) {
      this.destinationLatitude = null;
      this.destinationLongitude = null;
      this.destinationAddress = '';
    }
    this.destSuggestions.set([]);
  }

  searchDestinationPlace(): void {
    const q = this.destinationSearch.trim();
    if (q.length < 2) {
      this.err.set('Please enter at least 2 characters for the destination place.');
      return;
    }
    this.err.set('');
    this.destSearching.set(true);
    this.locationApi.search(q).subscribe({
      next: (response) => {
        const results = response?.data ?? [];
        const mapped = results.map((p: PlaceSearchResult) => this.toCommutePlace(p));
        this.destSuggestions.set(mapped);
        this.destSearching.set(false);
        if (!mapped.length) {
          this.err.set(`No place found for "${q}". Try adding the city, e.g. "${q}, Islamabad".`);
        }
      },
      error: (error) => {
        console.error('Destination place search failed:', error);
        this.destSearching.set(false);
        this.destSuggestions.set([]);
        this.err.set('Destination place search failed. Please try again.');
      }
    });
  }

  filterDestByArea(area: string): void {
    if (this.activeDestArea === area) {
      this.activeDestArea = null;
      this.onDestSearchInput();
      return;
    }
    this.activeDestArea = area;
    if (area === 'University') {
      this.destSuggestions.set(
        RAWALPINDI_ISLAMABAD_PLACES.filter((p) => p.category === 'University').slice(0, 8)
      );
    } else if (area === 'Commercial') {
      this.destSuggestions.set(
        RAWALPINDI_ISLAMABAD_PLACES.filter((p) => p.category === 'Commercial').slice(0, 8)
      );
    } else {
      this.destSuggestions.set(
        RAWALPINDI_ISLAMABAD_PLACES.filter((p) => p.area === area).slice(0, 8)
      );
    }
  }

  selectDest(p: CommutePlace): void {
    this.destinationAddress = p.name;
    this.destinationSearch = p.name;
    this.destinationLatitude = p.lat;
    this.destinationLongitude = p.lng;
    this.destinationSelectedAddress = p.name;
    this.destSuggestions.set([]);
    this.activeDestArea = null;
  }

  pickQuickDest(name: string): void {
    const place = RAWALPINDI_ISLAMABAD_PLACES.find((p) => p.name === name);
    if (place) {
      this.selectDest(place);
    } else {
      this.destinationAddress = name;
      this.destinationSearch = name;
      this.destinationSelectedAddress = name;
    }
  }

  toggleDay(d: DayOption): void {
    d.active = !d.active;
  }

  submit(): void {
    this.err.set('');
    this.msg.set('');

    const src = (this.sourceAddress || this.sourceSearch).trim();
    const dst = (this.destinationAddress || this.destinationSearch).trim();

    if (!src) {
      this.err.set('Please search and select a source / pickup place.');
      return;
    }
    if (!dst) {
      this.err.set('Please search and select a destination place.');
      return;
    }

    const sourceOk =
      this.sourceLatitude != null &&
      this.sourceLongitude != null &&
      (!this.sourceSelectedAddress || this.sourceSelectedAddress === src || this.isEdit);

    const destOk =
      this.destinationLatitude != null &&
      this.destinationLongitude != null &&
      (!this.destinationSelectedAddress || this.destinationSelectedAddress === dst || this.isEdit);

    if (!sourceOk) {
      this.err.set('Please press Search and select the source place from the results.');
      return;
    }
    if (!destOk) {
      this.err.set('Please press Search and select the destination place from the results.');
      return;
    }

    this.sourceAddress = src;
    this.sourceSelectedAddress = src;
    this.destinationAddress = dst;
    this.destinationSelectedAddress = dst;

    if (!this.days.some((d) => d.active)) {
      this.err.set('Please select at least one active day of the week.');
      return;
    }

    const cleanTime = (this.preferredDepartureTime || '08:00').trim().slice(0, 5);

    const scheduleDto = {
      monday: this.days.find((d) => d.key === 'monday')?.active ?? false,
      tuesday: this.days.find((d) => d.key === 'tuesday')?.active ?? false,
      wednesday: this.days.find((d) => d.key === 'wednesday')?.active ?? false,
      thursday: this.days.find((d) => d.key === 'thursday')?.active ?? false,
      friday: this.days.find((d) => d.key === 'friday')?.active ?? false,
      saturday: this.days.find((d) => d.key === 'saturday')?.active ?? false,
      sunday: this.days.find((d) => d.key === 'sunday')?.active ?? false,
      isActive: true
    };

    const isDriver = this.routeType === 'Driver';

    const payload: any = {
      sourceAddress: src,
      destinationAddress: dst,
      sourceLatitude: this.sourceLatitude,
      sourceLongitude: this.sourceLongitude,
      destinationLatitude: this.destinationLatitude,
      destinationLongitude: this.destinationLongitude,
      preferredDepartureTime: cleanTime,
      maximumTimeToleranceMinutes: Number(this.timeToleranceMinutes),
      isDriverRoute: isDriver,
      routeType: this.routeType,
      isActive: true,
      schedules: [scheduleDto],
      monday: scheduleDto.monday,
      tuesday: scheduleDto.tuesday,
      wednesday: scheduleDto.wednesday,
      thursday: scheduleDto.thursday,
      friday: scheduleDto.friday,
      saturday: scheduleDto.saturday,
      sunday: scheduleDto.sunday
    };

    if (isDriver) {
      payload.availableSeats = Number(this.availableSeats);
      if (this.estimatedFare != null) {
        payload.estimatedFare = Number(this.estimatedFare);
      }
    } else {
      payload.availableSeats = 0;
    }

    console.log('ROUTE SAVE PAYLOAD:', payload);
    this.busy.set(true);

    const req$ =
      this.isEdit && this.routeId
        ? this.http.put<any>(`${this.api}/routes/${this.routeId}`, payload)
        : this.http.post<any>(`${this.api}/routes`, payload);

    req$.subscribe({
      next: (res) => {
        const savedRouteId = res?.data?.id || this.routeId;
        if (savedRouteId) {
          localStorage.setItem(`routeType_${savedRouteId}`, this.routeType);
          if (isDriver) {
            localStorage.setItem(`availableSeats_${savedRouteId}`, String(Number(this.availableSeats)));
          }
        }
        this.busy.set(false);
        this.msg.set(
          res?.message || (this.isEdit ? 'Route updated successfully!' : 'Route published successfully!')
        );
        setTimeout(() => {
          this.router.navigateByUrl('/app/routes?refresh=' + Date.now());
        }, 500);
      },
      error: (e) => {
        console.error('ROUTE SAVE ERROR', e);
        this.busy.set(false);
        const errs = e.error?.errors;
        if (Array.isArray(errs) && errs.length > 0) {
          this.err.set(errs.join(' '));
        } else if (typeof errs === 'object' && errs !== null) {
          const msgs = Object.values(errs).flat().join(' ');
          this.err.set(msgs || e.error?.message || 'Validation failed. Please verify fields.');
        } else {
          this.err.set(e.error?.message || 'Failed to save route. Please verify fields.');
        }
      }
    });
  }

  cancel(): void {
    this.router.navigateByUrl('/app/routes');
  }
}
