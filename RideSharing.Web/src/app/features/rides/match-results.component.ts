import {
  Component,
  OnInit,
  inject,
  signal
} from '@angular/core';

import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';

import {
  RideRequestService,
  RideRequestDto,
  MatchResultDto
} from '../../core/services/ride-request.service';

@Component({
  selector: 'app-match-results',
  standalone: true,
  imports: [
    CommonModule
  ],
  template: `
    <div class="match-page">

      <header class="page-header">
        <div>
          <h1>Ride Matches</h1>
          <p>Available drivers matching your requested journey.</p>
        </div>

        <button
          class="refresh-btn"
          type="button"
          (click)="rematch()"
          [disabled]="loading()">
          {{ loading() ? 'Searching...' : 'Find Matches Again' }}
        </button>
      </header>

      @if (request(); as rideRequest) {
        <section class="request-card">
          <h2>Your Ride Request</h2>

          <div class="route-info">
            <div class="route-point">
              <span class="point-dot source"></span>
              <div>
                <small>Pickup</small>
                <strong>{{ rideRequest.sourceAddress }}</strong>
              </div>
            </div>

            <div class="route-point">
              <span class="point-dot destination"></span>
              <div>
                <small>Destination</small>
                <strong>{{ rideRequest.destinationAddress }}</strong>
              </div>
            </div>
          </div>

          <div class="request-meta">
            <span>Travel date: {{ rideRequest.travelDate }}</span>
            <span>Departure: {{ rideRequest.preferredDepartureTime }}</span>
            <span>Seats: {{ rideRequest.seatsNeeded }}</span>
          </div>
        </section>
      }

      @if (message()) {
        <div class="alert success-alert">
          {{ message() }}
        </div>
      }

      @if (error()) {
        <div class="alert error-alert">
          {{ error() }}
        </div>
      }

      @if (loading()) {
        <div class="state-message">
          Loading matches...
        </div>
      } @else {

        <section class="results-section">
          <div class="results-heading">
            <div>
              <h2>Matching Drivers</h2>
              <p>{{ matches().length }} match(es) found</p>
            </div>
          </div>

          @if (matches().length === 0) {
            <div class="empty-state">
              <h3>No matches found</h3>
              <p>
                No matching drivers are currently available.
                Try searching again later.
              </p>

              <button
                type="button"
                class="primary-btn"
                (click)="rematch()">
                Search Again
              </button>
            </div>
          } @else {

            <div class="matches-list">

              @for (match of matches(); track match.matchId) {

                <article class="match-card" [class.shared-card]="isSharedMatch(match)">

                  <div class="match-top">

                    <div class="driver-info">
                      <div class="avatar">
                        {{ getInitials(match.matchedUserName) }}
                      </div>

                      <div>
                        <h3>{{ match.matchedUserName }}</h3>

                        <div class="driver-tags">
                          @if (match.isVerified) {
                            <span class="verified-tag">
                              Verified
                            </span>
                          } @else {
                            <span class="unverified-tag">
                              Not verified
                            </span>
                          }

                          @if (isSharedMatch(match)) {
                            <span class="shared-badge-tag">Shared Ride</span>
                          }

                          @if (match.status === 'Accepted' || match.status === 'accepted') {
                            <span class="accepted-tag">Accepted</span>
                          }
                        </div>
                      </div>
                    </div>

                    <div class="score">
                      <strong>{{ match.matchScore }}</strong>
                      <small>Match score</small>
                    </div>

                  </div>

                  @if (isSharedMatch(match)) {
                    <div class="shared-offer">
                      <strong>Shared Ride Offer — Active Trip in Progress</strong>
                      <span>
                        This driver already has an active locked corridor ride with another passenger onboard. You will share this trip along the route.
                      </span>
                      @if (coPassengerNames(match).length > 0) {
                        <span class="co-pax">
                          Onboard co-passenger(s): <b>{{ coPassengerNames(match).join(', ') }}</b>
                        </span>
                      }
                      @if (match.lockedActiveRideId) {
                        <small>
                          Active Ride ID: #{{ match.lockedActiveRideId.slice(0, 8) }}
                        </small>
                      }
                    </div>
                  } @else {
                    <div class="regular-offer">
                      <strong>Direct Ride Match</strong>
                      <span>
                        Driver is offering a ride along this route.
                      </span>
                    </div>
                  }

                  <div class="match-details">

                    <div class="detail-item">
                      <small>Driver corridor start</small>
                      <strong>
                        {{ match.matchedRouteSource || 'Not available' }}
                      </strong>
                    </div>

                    <div class="detail-item">
                      <small>Driver corridor end</small>
                      <strong>
                        {{ match.matchedRouteDestination || 'Not available' }}
                      </strong>
                    </div>

                    <div class="detail-item">
                      <small>Vehicle</small>
                      <strong>
                        {{ match.vehicleInfo || 'Not available' }}
                      </strong>
                    </div>

                    <div class="detail-item">
                      <small>Available seats</small>
                      <strong>
                        {{ match.seatingCapacity ?? 'Not available' }}
                      </strong>
                    </div>

                    @if (match.matchedDepartureTime) {
                      <div class="detail-item">
                        <small>Departure</small>
                        <strong>{{ match.matchedDepartureTime }}</strong>
                      </div>
                    }

                  </div>

                  @if (match.scoreBreakdown) {
                    <div class="match-reasons">
                      <small>Match details</small>
                      <p>{{ match.scoreBreakdown }}</p>
                    </div>
                  }

                  <div class="match-actions">

                    @if (isAccepted(match)) {
                      <span class="accepted-message">
                        Match accepted
                      </span>
                      @if (createdRideId()) {
                        <button
                          type="button"
                          class="accept-btn"
                          (click)="openLifecycle(createdRideId()!)">
                          Open Live Ride Lifecycle →
                        </button>
                      }
                    } @else {

                      <button
                        type="button"
                        class="accept-btn"
                        [disabled]="acceptingMatchId() !== null"
                        (click)="respond(match, true)">

                        {{
                          acceptingMatchId() === match.matchId
                            ? 'Joining...'
                            : (isSharedMatch(match)
                                ? 'Join Shared Ride'
                                : 'Accept Match')
                        }}

                      </button>

                      <button
                        type="button"
                        class="reject-btn"
                        [disabled]="acceptingMatchId() !== null"
                        (click)="respond(match, false)">
                        Reject
                      </button>

                    }

                  </div>

                </article>

              }

            </div>
          }
        </section>
      }

    </div>
  `,
  styles: [`
    :host {
      display: block;
      width: 100%;
    }

    .match-page {
      max-width: 1100px;
      margin: 0 auto;
      padding: 24px;
      color: var(--ion-text-color, #202124);
    }

    .page-header,
    .results-heading,
    .match-top,
    .driver-info,
    .match-actions {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }

    .page-header {
      margin-bottom: 24px;
    }

    h1, h2, h3, p {
      margin-top: 0;
    }

    h1 {
      margin-bottom: 6px;
      font-size: 26px;
    }

    h2 {
      font-size: 19px;
      margin-bottom: 12px;
    }

    .page-header p,
    .results-heading p {
      color: #777;
      margin-bottom: 0;
    }

    button {
      border: 0;
      border-radius: 8px;
      padding: 11px 17px;
      font-weight: 600;
      cursor: pointer;
    }

    button:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .refresh-btn,
    .primary-btn {
      background: #2457c5;
      color: white;
    }

    .request-card,
    .match-card,
    .empty-state {
      background: var(--ion-card-background, #fff);
      border: 1px solid var(--ion-border-color, #e5e7eb);
      border-radius: 12px;
      padding: 20px;
      margin-bottom: 20px;
    }

    .match-card.shared-card {
      border: 1.5px solid #7c3aed;
      box-shadow: 0 8px 24px rgba(124, 58, 237, 0.09);
    }

    .route-info {
      display: grid;
      gap: 18px;
      margin: 18px 0;
    }

    .route-point {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }

    .route-point div {
      display: grid;
      gap: 5px;
    }

    .route-point small,
    .detail-item small,
    .score small,
    .match-reasons small {
      color: #777;
    }

    .route-point strong,
    .detail-item strong {
      overflow-wrap: anywhere;
    }

    .point-dot {
      width: 11px;
      height: 11px;
      border-radius: 50%;
      margin-top: 4px;
      flex-shrink: 0;
    }

    .source {
      background: #16a36a;
    }

    .destination {
      background: #dc5252;
    }

    .request-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 12px 22px;
      border-top: 1px solid #eee;
      padding-top: 15px;
      font-size: 13px;
      color: #666;
    }

    .results-section {
      margin-top: 28px;
    }

    .results-heading {
      margin-bottom: 16px;
    }

    .match-card {
      margin-bottom: 16px;
    }

    .match-top {
      align-items: flex-start;
    }

    .driver-info {
      justify-content: flex-start;
    }

    .driver-info h3 {
      margin-bottom: 7px;
    }

    .avatar {
      width: 46px;
      height: 46px;
      flex-shrink: 0;
      border-radius: 50%;
      display: grid;
      place-items: center;
      background: #e8efff;
      color: #2457c5;
      font-weight: 700;
    }

    .driver-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .driver-tags span {
      font-size: 11px;
      padding: 4px 8px;
      border-radius: 20px;
      font-weight: 700;
    }

    .verified-tag,
    .accepted-tag {
      color: #147a49;
      background: #e7f6ee;
    }

    .shared-badge-tag {
      color: #5b21b6;
      background: #ede9fe;
    }

    .unverified-tag {
      color: #93630b;
      background: #fff4d9;
    }

    .score {
      display: grid;
      text-align: right;
      gap: 4px;
    }

    .score strong {
      font-size: 20px;
    }

    .shared-offer,
    .regular-offer {
      display: grid;
      gap: 5px;
      padding: 12px 14px;
      margin: 18px 0;
      border-radius: 8px;
      font-size: 13px;
    }

    .shared-offer {
      background: #f5f3ff;
      border-left: 4px solid #7c3aed;
      color: #4c1d95;
    }

    .co-pax {
      margin-top: 2px;
      font-size: 13px;
      color: #5b21b6;
    }

    .regular-offer {
      background: #f2f5f7;
      border-left: 4px solid #89939e;
      color: #46515c;
    }

    .shared-offer small {
      overflow-wrap: anywhere;
    }

    .match-details {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 17px;
      margin: 20px 0;
    }

    .detail-item {
      display: grid;
      gap: 6px;
      min-width: 0;
    }

    .match-reasons {
      border-top: 1px solid #eee;
      padding-top: 14px;
      margin-top: 10px;
    }

    .match-reasons p {
      margin: 6px 0 0;
      font-size: 13px;
      color: #666;
      overflow-wrap: anywhere;
    }

    .match-actions {
      justify-content: flex-start;
      border-top: 1px solid #eee;
      padding-top: 16px;
      margin-top: 16px;
    }

    .accept-btn {
      background: #2457c5;
      color: white;
    }

    .reject-btn {
      background: #f1f1f1;
      color: #444;
    }

    .accepted-message {
      color: #147a49;
      font-weight: 600;
    }

    .alert {
      padding: 13px 16px;
      border-radius: 8px;
      margin: 16px 0;
      overflow-wrap: anywhere;
    }

    .success-alert {
      color: #17683f;
      background: #e8f6ed;
    }

    .error-alert {
      color: #a32626;
      background: #fdecec;
    }

    .state-message,
    .empty-state {
      text-align: center;
      padding: 35px 20px;
      color: #777;
    }

    .empty-state h3 {
      color: var(--ion-text-color, #202124);
    }

    @media (max-width: 600px) {
      .match-page {
        padding: 14px;
      }

      .page-header {
        align-items: flex-start;
        flex-direction: column;
      }

      .match-details {
        grid-template-columns: 1fr;
      }

      .match-top {
        gap: 10px;
      }

      .match-actions {
        flex-wrap: wrap;
      }
    }
  `]
})
export class MatchResultsComponent implements OnInit {

  private rideRequestService = inject(RideRequestService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  request = signal<RideRequestDto | null>(null);
  matches = signal<MatchResultDto[]>([]);
  loading = signal(true);
  error = signal('');
  message = signal('');
  createdRideId = signal<string | null>(null);
  acceptingMatchId = signal<string | null>(null);

  requestId = '';

  ngOnInit(): void {
    this.requestId = this.route.snapshot.paramMap.get('id') || '';

    if (!this.requestId) {
      this.error.set('Ride request ID is missing.');
      this.loading.set(false);
      return;
    }

    this.load();
  }

  isSharedMatch(match: any): boolean {
    return !!(match?.isSharedTripOffer || match?.IsSharedTripOffer || match?.lockedActiveRideId || match?.LockedActiveRideId);
  }

  coPassengerNames(match: any): string[] {
    const list = match?.coPassengers || match?.CoPassengers;
    return Array.isArray(list) ? list : [];
  }

  openLifecycle(rideId: string): void {
    void this.router.navigate(['/app/rides/lifecycle', rideId]);
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');

    this.rideRequestService
      .getById(this.requestId)
      .subscribe({
        next: res => {
          if (res.success && res.data) {
            this.request.set(res.data);
          }
        },
        error: err => {
          console.error('Failed to load ride request:', err);
        }
      });

    this.rideRequestService
      .getMatches(this.requestId)
      .subscribe({
        next: res => {
          this.loading.set(false);

          if (res.success && res.data) {
            this.matches.set(res.data);
          } else {
            this.error.set(res.message || 'Failed to load matches.');
          }
        },
        error: err => {
          this.loading.set(false);
          this.error.set(
            err.error?.message || 'Failed to load matches.'
          );
        }
      });
  }

  rematch(): void {
    this.loading.set(true);
    this.error.set('');
    this.message.set('');

    this.rideRequestService
      .runMatch(this.requestId)
      .subscribe({
        next: res => {
          this.loading.set(false);

          if (res.success && res.data) {
            this.matches.set(res.data);
            this.message.set(res.message || 'Matching completed.');
          } else {
            this.error.set(res.message || 'Matching failed.');
          }
        },
        error: err => {
          this.loading.set(false);
          this.error.set(
            err.error?.message || 'Matching failed.'
          );
        }
      });
  }

  respond(match: MatchResultDto, accept: boolean): void {
    this.error.set('');
    this.message.set('');

    if (accept) {
      this.acceptingMatchId.set(match.matchId);
    }

    this.rideRequestService
      .respond(match.matchId, accept)
      .subscribe({
        next: response => {
          if (!response.success) {
            this.acceptingMatchId.set(null);
            this.error.set(
              response.message || 'Failed to respond to match.'
            );
            return;
          }

          if (!accept) {
            this.message.set(
              response.message || 'Match rejected.'
            );
            this.load();
            return;
          }

          const rideData = response.data;
          this.acceptingMatchId.set(null);

          if (!rideData?.rideId) {
            this.error.set(
              'Match was accepted, but the Ride ID was not returned. Please check My Rides.'
            );
            this.load();
            return;
          }

          const rideId = rideData.rideId;
          this.createdRideId.set(rideId);

          this.matches.update(list =>
            list.map(item =>
              item.matchId === match.matchId
                ? { ...item, status: 'Accepted' }
                : item
            )
          );

          this.message.set(
            rideData.isSharedTrip
              ? 'You joined the driver’s active shared ride! Redirecting to Ride Lifecycle...'
              : 'Match accepted. Your ride has been created.'
          );

          setTimeout(() => {
            void this.router.navigate(['/app/rides/lifecycle', rideId]);
          }, 900);
        },
        error: err => {
          this.acceptingMatchId.set(null);
          this.error.set(
            err.error?.message || 'Failed to respond to match.'
          );
        }
      });
  }

  isAccepted(match: MatchResultDto): boolean {
    return (
      match.status === 'Accepted' ||
      match.status === 'accepted'
    );
  }

  getInitials(name: string): string {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(x => x.charAt(0).toUpperCase())
      .join('');
  }
}