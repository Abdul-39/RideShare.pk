import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { AdminService } from '../../core/services/admin.service';
import { environment } from '../../../environments/environment';

type Tab = 'overview' | 'sos' | 'users' | 'drivers' | 'institutions' | 'rides' | 'payments' | 'ratings' | 'analytics';

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<div class="admin-page">
  <header class="page-head">
    <div>
      <h1>Admin Control Center</h1>
      <p>Monitor safety alerts, manage users, drivers, institutions, and platform reports.</p>
    </div>
    <button type="button" class="rs-btn rs-btn-ghost" (click)="refreshAll()">↻ Refresh All</button>
  </header>

  <nav class="tabs" role="tablist">
    <button
      *ngFor="let t of tabs"
      type="button"
      class="tab"
      [class.active]="activeTab() === t.id"
      [class.sos-tab]="t.id === 'sos' && unresolvedSosCount() > 0"
      (click)="selectTab(t.id)">
      <span>{{ t.icon }}</span>
      <span>{{ t.label }}</span>
      <span *ngIf="t.id === 'sos' && unresolvedSosCount() > 0" class="sos-pill-count">
        {{ unresolvedSosCount() }}
      </span>
    </button>
  </nav>

  <!-- OVERVIEW -->
  <section *ngIf="activeTab() === 'overview'" class="section">
    <div *ngIf="unresolvedSosCount() > 0" class="sos-top-banner" (click)="selectTab('sos')">
      <div>
        <strong>🚨 {{ unresolvedSosCount() }} Active SOS Emergency Alert(s) Require Attention!</strong>
        <span>Click here to inspect live GPS coordinates, ride details, and triggered reasons.</span>
      </div>
      <span class="rs-btn rs-btn-primary sm">View SOS Alerts →</span>
    </div>

    <div *ngIf="dashLoading()" class="muted">Loading dashboard metrics…</div>
    <div *ngIf="dashError()" class="err">{{ dashError() }}</div>

    <div *ngIf="dashboard() as d" class="kpi-grid">
      <div class="rs-card kpi">
        <span class="kpi-lbl">Total Users</span>
        <strong class="kpi-val">{{ d.totalUsers }}</strong>
        <span class="kpi-sub">Active: {{ d.activeUsers }}</span>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">Total Drivers</span>
        <strong class="kpi-val">{{ d.totalDrivers }}</strong>
        <span class="kpi-sub">Verified: {{ d.verifiedDrivers }} · Pending: {{ d.pendingDriverVerifications }}</span>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">Institutions</span>
        <strong class="kpi-val">{{ d.totalInstitutions }}</strong>
        <span class="kpi-sub">Pending Verifications: {{ d.pendingInstitutionVerifications }}</span>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">Total Rides</span>
        <strong class="kpi-val">{{ d.totalRides }}</strong>
        <span class="kpi-sub">Active: {{ d.activeRides }} · Completed: {{ d.completedRides }}</span>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">Total Revenue</span>
        <strong class="kpi-val">Rs. {{ d.totalRevenue | number:'1.0-0' }}</strong>
        <span class="kpi-sub">Avg Rating: {{ d.averagePlatformRating | number:'1.1-2' }} ★</span>
      </div>
      <div class="rs-card kpi sos-kpi" (click)="selectTab('sos')" style="cursor:pointer;">
        <span class="kpi-lbl">Active SOS Alerts</span>
        <strong class="kpi-val" [style.color]="unresolvedSosCount() > 0 ? '#e11d48' : '#0f172a'">
          {{ unresolvedSosCount() }}
        </strong>
        <span class="kpi-sub">Total Logged: {{ sosAlerts().length }}</span>
      </div>
    </div>
  </section>

  <!-- SOS ALERTS -->
  <section *ngIf="activeTab() === 'sos'" class="section">
    <div class="section-head">
      <h2>🚨 Live Ride SOS Alerts ({{ sosAlerts().length }})</h2>
      <div class="inline">
        <label class="check">
          <input type="checkbox" [(ngModel)]="sosUnresolvedOnly" (change)="loadSosAlerts()" />
          Unresolved only
        </label>
        <button type="button" class="rs-btn rs-btn-ghost sm" (click)="loadSosAlerts()">Refresh</button>
      </div>
    </div>

    <p *ngIf="sosLoading()" class="muted">Loading SOS alerts…</p>
    <p *ngIf="sosError()" class="err">{{ sosError() }}</p>

    <div class="list">
      <article
        *ngFor="let a of sosAlerts()"
        class="rs-card row-card"
        [style.borderLeft]="a.isResolved ? '4px solid #16a34a' : '4px solid #e11d48'">
        <div class="row-top">
          <div
            class="avatar-sm"
            [style.background]="a.isResolved ? '#dcfce7' : '#ffe4e6'"
            [style.color]="a.isResolved ? '#15803d' : '#be123c'">
            🚨
          </div>
          <div class="row-meta">
            <strong>
              {{ a.userName }} ({{ a.triggeredByRole }})
              <span class="rs-badge" [ngClass]="a.isResolved ? 'green' : 'red'">
                {{ a.isResolved ? 'Resolved' : 'ACTIVE EMERGENCY' }}
              </span>
            </strong>
            <span class="sos-reason-line">
              Reason: "{{ a.reason }}"
            </span>
            <span class="muted">
              Route: {{ a.sourceAddress }} → {{ a.destinationAddress }} · Ride Status: {{ a.rideStatus }}
            </span>
            <span class="muted">
              Phone: {{ a.userPhone || '—' }} · Email: {{ a.userEmail || '—' }} · Triggered: {{ a.triggeredAt | date:'medium' }}
              <ng-container *ngIf="a.latitude && a.longitude">
                · GPS: ({{ a.latitude | number:'1.4-4' }}, {{ a.longitude | number:'1.4-4' }})
              </ng-container>
            </span>
            <span *ngIf="a.isResolved && a.resolvedAt" class="muted" style="color:#15803d;">
              Resolved at: {{ a.resolvedAt | date:'medium' }}
            </span>
          </div>
          <div class="row-actions">
            <a
              *ngIf="a.latitude && a.longitude"
              class="rs-btn rs-btn-ghost sm"
              [href]="'https://www.google.com/maps?q=' + a.latitude + ',' + a.longitude"
              target="_blank"
              rel="noopener">
              📍 View on Map
            </a>
            <button
              *ngIf="!a.isResolved"
              type="button"
              class="rs-btn rs-btn-primary sm"
              (click)="resolveSos(a)">
              Mark Resolved
            </button>
          </div>
        </div>
      </article>
      <p *ngIf="!sosLoading() && sosAlerts().length === 0" class="muted">No SOS alerts found.</p>
    </div>
  </section>

  <!-- USERS -->
  <section *ngIf="activeTab() === 'users'" class="section">
    <div class="section-head">
      <h2>Users ({{ usersTotal() }})</h2>
      <div class="inline">
        <input class="inp" type="text" [(ngModel)]="userSearch" (keyup.enter)="loadUsers(1)" placeholder="Search name or email…" />
        <select class="inp" [(ngModel)]="userRoleFilter" (change)="loadUsers(1)">
          <option value="">All Roles</option>
          <option value="Passenger">Passenger</option>
          <option value="Driver">Driver</option>
          <option value="Admin">Admin</option>
        </select>
        <button type="button" class="rs-btn rs-btn-primary sm" (click)="loadUsers(1)">Search</button>
      </div>
    </div>

    <p *ngIf="usersLoading()" class="muted">Loading users…</p>
    <p *ngIf="usersError()" class="err">{{ usersError() }}</p>

    <div class="list">
      <article *ngFor="let u of users()" class="rs-card row-card">
        <div class="row-top">
          <div class="avatar-sm">{{ initials(u.firstName, u.lastName) }}</div>
          <div class="row-meta">
            <strong>
              {{ u.firstName }} {{ u.lastName }}
              <span class="rs-badge" [ngClass]="u.isActive ? 'green' : 'red'">
                {{ u.isActive ? 'Active' : 'Suspended' }}
              </span>
              <span *ngIf="u.isVerified" class="rs-badge blue">Verified</span>
            </strong>
            <span class="muted">{{ u.email }} · {{ u.phoneNumber || 'No phone' }} · Gender: {{ u.gender }}</span>
            <span class="muted">
              Roles: {{ u.roles?.join(', ') || 'User' }} · Rating: {{ u.averageRating | number:'1.1-2' }} ★ ({{ u.ratingCount }})
            </span>
          </div>
          <div class="row-actions">
            <button
              type="button"
              class="rs-btn sm"
              [ngClass]="u.isActive ? 'rs-btn-ghost' : 'rs-btn-primary'"
              (click)="toggleUser(u)">
              {{ u.isActive ? 'Deactivate' : 'Activate' }}
            </button>
          </div>
        </div>
      </article>
      <p *ngIf="!usersLoading() && users().length === 0" class="muted">No users found.</p>
    </div>

    <div class="pager" *ngIf="usersTotal() > pageSize">
      <button type="button" class="rs-btn rs-btn-ghost sm" [disabled]="usersPage() <= 1" (click)="loadUsers(usersPage() - 1)">← Prev</button>
      <span>Page {{ usersPage() }}</span>
      <button type="button" class="rs-btn rs-btn-ghost sm" [disabled]="usersPage() * pageSize >= usersTotal()" (click)="loadUsers(usersPage() + 1)">Next →</button>
    </div>
  </section>

  <!-- DRIVERS -->
  <section *ngIf="activeTab() === 'drivers'" class="section">
    <div class="section-head">
      <h2>Drivers ({{ driversTotal() }})</h2>
      <div class="inline">
        <input class="inp" type="text" [(ngModel)]="driverSearch" (keyup.enter)="loadDrivers(1)" placeholder="Search driver or license…" />
        <select class="inp" [(ngModel)]="driverVerifFilter" (change)="loadDrivers(1)">
          <option value="">All Statuses</option>
          <option value="Verified">Verified</option>
          <option value="Pending">Pending</option>
          <option value="Rejected">Rejected</option>
        </select>
        <button type="button" class="rs-btn rs-btn-primary sm" (click)="loadDrivers(1)">Search</button>
      </div>
    </div>

    <p *ngIf="driversLoading()" class="muted">Loading drivers…</p>
    <p *ngIf="driversError()" class="err">{{ driversError() }}</p>

    <div class="list">
      <article *ngFor="let drv of drivers()" class="rs-card row-card">
        <div class="row-top">
          <div class="avatar-sm">{{ initials(drv.firstName, drv.lastName) }}</div>
          <div class="row-meta">
            <strong>
              {{ drv.firstName }} {{ drv.lastName }}
              <span class="rs-badge" [ngClass]="drv.isActive ? 'green' : 'red'">
                {{ drv.isActive ? 'Active' : 'Suspended' }}
              </span>
              <span class="rs-badge blue">{{ drv.verificationStatus }}</span>
            </strong>
            <span class="muted">{{ drv.email }} · License: {{ drv.licenseNumber }}</span>
            <span class="muted">
              Trips: {{ drv.totalTrips }} · Vehicles: {{ drv.vehicleCount }} · Rating: {{ drv.averageRating | number:'1.1-2' }} ★
            </span>
          </div>
          <div class="row-actions">
            <button
              type="button"
              class="rs-btn sm"
              [ngClass]="drv.isActive ? 'rs-btn-ghost' : 'rs-btn-primary'"
              (click)="toggleDriver(drv)">
              {{ drv.isActive ? 'Deactivate' : 'Activate' }}
            </button>
          </div>
        </div>
      </article>
      <p *ngIf="!driversLoading() && drivers().length === 0" class="muted">No drivers found.</p>
    </div>

    <div class="pager" *ngIf="driversTotal() > pageSize">
      <button type="button" class="rs-btn rs-btn-ghost sm" [disabled]="driversPage() <= 1" (click)="loadDrivers(driversPage() - 1)">← Prev</button>
      <span>Page {{ driversPage() }}</span>
      <button type="button" class="rs-btn rs-btn-ghost sm" [disabled]="driversPage() * pageSize >= driversTotal()" (click)="loadDrivers(driversPage() + 1)">Next →</button>
    </div>
  </section>

  <!-- INSTITUTIONS -->
  <section *ngIf="activeTab() === 'institutions'" class="section">
    <div class="section-head">
      <h2>Institutions ({{ institutionsTotal() }})</h2>
      <div class="inline">
        <input class="inp" type="text" [(ngModel)]="instSearch" (keyup.enter)="loadInstitutions(1)" placeholder="Search institution…" />
        <select class="inp" [(ngModel)]="instVerifFilter" (change)="loadInstitutions(1)">
          <option value="">All Statuses</option>
          <option value="Verified">Verified</option>
          <option value="Pending">Pending</option>
          <option value="Rejected">Rejected</option>
        </select>
        <button type="button" class="rs-btn rs-btn-primary sm" (click)="loadInstitutions(1)">Search</button>
      </div>
    </div>

    <div class="rs-card add-inst">
      <strong>+ Add New Institution</strong>
      <div class="inline" style="margin-top:0.5rem;">
        <input class="inp" type="text" [(ngModel)]="newInstName" placeholder="Institution Name" />
        <select class="inp" [(ngModel)]="newInstType">
          <option [ngValue]="0">University</option>
          <option [ngValue]="1">College</option>
          <option [ngValue]="2">Corporate / Office</option>
          <option [ngValue]="3">School / Other</option>
        </select>
        <input class="inp" type="text" [(ngModel)]="newInstAddress" placeholder="Address / City" />
        <button type="button" class="rs-btn rs-btn-primary sm" (click)="createInstitution()">Create</button>
      </div>
    </div>

    <p *ngIf="instLoading()" class="muted">Loading institutions…</p>
    <p *ngIf="instError()" class="err">{{ instError() }}</p>

    <div class="list">
      <article *ngFor="let inst of institutions()" class="rs-card row-card">
        <div class="row-top">
          <div class="avatar-sm">🏫</div>
          <div class="row-meta">
            <strong>
              {{ inst.name }}
              <span class="rs-badge blue">{{ inst.verificationStatus }}</span>
              <span *ngIf="inst.isDeleted" class="rs-badge red">Deactivated</span>
            </strong>
            <span class="muted">
              Type: {{ formatInstitutionType(inst.type) }} · Address: {{ inst.address || inst.city || '—' }} · Members: {{ inst.userCount ?? 0 }}
            </span>
          </div>
          <div class="row-actions">
            <button
              *ngIf="inst.verificationStatus !== 'Verified'"
              type="button"
              class="rs-btn rs-btn-primary sm"
              (click)="verifyInst(inst, 'Verified')">
              Verify
            </button>
            <button
              *ngIf="inst.verificationStatus === 'Pending'"
              type="button"
              class="rs-btn rs-btn-ghost sm"
              (click)="verifyInst(inst, 'Rejected')">
              Reject
            </button>
            <button
              *ngIf="!inst.isDeleted"
              type="button"
              class="rs-btn rs-btn-ghost sm"
              (click)="deactivateInst(inst)">
              Deactivate
            </button>
            <button
              *ngIf="inst.isDeleted"
              type="button"
              class="rs-btn rs-btn-primary sm"
              (click)="restoreInst(inst)">
              Restore
            </button>
          </div>
        </div>
      </article>
      <p *ngIf="!instLoading() && institutions().length === 0" class="muted">No institutions found.</p>
    </div>
  </section>

  <!-- RIDES REPORT -->
  <section *ngIf="activeTab() === 'rides'" class="section">
    <div class="section-head">
      <h2>Rides Report</h2>
      <button type="button" class="rs-btn rs-btn-ghost sm" (click)="loadRideReport()">Refresh</button>
    </div>
    <p *ngIf="rideRepLoading()" class="muted">Loading ride report…</p>
    <div *ngIf="rideReport() as rr" class="kpi-grid">
      <div class="rs-card kpi">
        <span class="kpi-lbl">Total Rides</span>
        <strong class="kpi-val">{{ rr.totalRides }}</strong>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">Completed</span>
        <strong class="kpi-val">{{ rr.completedRides }}</strong>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">Cancelled</span>
        <strong class="kpi-val">{{ rr.cancelledRides }}</strong>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">In Progress</span>
        <strong class="kpi-val">{{ rr.inProgressRides }}</strong>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">Completion Rate</span>
        <strong class="kpi-val">{{ rr.completionRate | number:'1.1-1' }}%</strong>
      </div>
    </div>
  </section>

  <!-- PAYMENTS REPORT -->
  <section *ngIf="activeTab() === 'payments'" class="section">
    <div class="section-head">
      <h2>Payments Report</h2>
      <button type="button" class="rs-btn rs-btn-ghost sm" (click)="loadPaymentReport()">Refresh</button>
    </div>
    <p *ngIf="payRepLoading()" class="muted">Loading payment report…</p>
    <div *ngIf="paymentReport() as pr" class="kpi-grid">
      <div class="rs-card kpi">
        <span class="kpi-lbl">Total Volume</span>
        <strong class="kpi-val">Rs. {{ pr.totalVolume | number:'1.0-0' }}</strong>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">Completed Amount</span>
        <strong class="kpi-val">Rs. {{ pr.completedAmount | number:'1.0-0' }}</strong>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">Pending Amount</span>
        <strong class="kpi-val">Rs. {{ pr.pendingAmount | number:'1.0-0' }}</strong>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">Refunded Amount</span>
        <strong class="kpi-val">Rs. {{ pr.refundedAmount | number:'1.0-0' }}</strong>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">Total Transactions</span>
        <strong class="kpi-val">{{ pr.totalTransactions }}</strong>
      </div>
    </div>
  </section>

  <!-- RATINGS REPORT -->
  <section *ngIf="activeTab() === 'ratings'" class="section">
    <div class="section-head">
      <h2>Ratings &amp; Safety Flags</h2>
      <button type="button" class="rs-btn rs-btn-ghost sm" (click)="loadRatingReport()">Refresh</button>
    </div>
    <p *ngIf="ratRepLoading()" class="muted">Loading rating report…</p>
    <div *ngIf="ratingReport() as rat">
      <div class="kpi-grid" style="margin-bottom:1rem;">
        <div class="rs-card kpi">
          <span class="kpi-lbl">Total Ratings</span>
          <strong class="kpi-val">{{ rat.totalRatings }}</strong>
        </div>
        <div class="rs-card kpi">
          <span class="kpi-lbl">Average Rating</span>
          <strong class="kpi-val">{{ rat.averageRating | number:'1.1-2' }} ★</strong>
        </div>
      </div>

      <h3 style="margin:0 0 0.6rem;font-size:0.95rem;">Flagged Users ({{ rat.flaggedUsers?.length || 0 }})</h3>
      <div class="list">
        <article *ngFor="let f of rat.flaggedUsers" class="rs-card row-card">
          <div class="row-top">
            <div class="avatar-sm">⚠️</div>
            <div class="row-meta">
              <strong>{{ f.firstName }} {{ f.lastName }}</strong>
              <span class="muted">{{ f.email }} · Rating: {{ f.averageRating | number:'1.1-2' }} ★ ({{ f.ratingCount }} reviews)</span>
            </div>
          </div>
        </article>
        <p *ngIf="!rat.flaggedUsers?.length" class="muted">No flagged users.</p>
      </div>
    </div>
  </section>

  <!-- ANALYTICS -->
  <section *ngIf="activeTab() === 'analytics'" class="section">
    <div class="section-head">
      <h2>Platform Analytics</h2>
      <div class="inline">
        <select class="inp" [(ngModel)]="analyticsPeriod" (change)="loadAnalytics()">
          <option value="7d">Last 7 Days</option>
          <option value="30d">Last 30 Days</option>
          <option value="90d">Last 90 Days</option>
        </select>
        <button type="button" class="rs-btn rs-btn-ghost sm" (click)="loadAnalytics()">Refresh</button>
      </div>
    </div>
    <p *ngIf="anaLoading()" class="muted">Loading analytics…</p>
    <div *ngIf="analytics() as a" class="kpi-grid">
      <div class="rs-card kpi">
        <span class="kpi-lbl">New Users ({{ a.period }})</span>
        <strong class="kpi-val">{{ a.newUsersInPeriod }}</strong>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">Rides ({{ a.period }})</span>
        <strong class="kpi-val">{{ a.ridesInPeriod }}</strong>
      </div>
      <div class="rs-card kpi">
        <span class="kpi-lbl">Revenue ({{ a.period }})</span>
        <strong class="kpi-val">Rs. {{ a.revenueInPeriod | number:'1.0-0' }}</strong>
      </div>
    </div>
  </section>
</div>
  `,
  styles: [`
.admin-page { max-width: 1180px; display: flex; flex-direction: column; gap: 1rem; }
.page-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; }
.page-head h1 { margin: 0; font-size: 1.4rem; font-weight: 800; color: #0f172a; }
.page-head p { margin: 0.2rem 0 0; font-size: 0.85rem; color: #64748b; }

.tabs { display: flex; flex-wrap: wrap; gap: 0.45rem; }
.tab {
  display: inline-flex; align-items: center; gap: 0.4rem;
  padding: 0.5rem 0.95rem; border-radius: 999px;
  border: 1px solid #e2e8f0; background: #fff; color: #334155;
  font-size: 0.82rem; font-weight: 700; cursor: pointer;
}
.tab.active {
  background: linear-gradient(145deg, #22c55e, #16a34a);
  color: #fff; border-color: transparent;
}
.tab.sos-tab:not(.active) {
  border-color: #fda4af; background: #fff1f2; color: #be123c;
}
.sos-pill-count {
  background: #e11d48; color: #fff; font-size: 0.7rem; font-weight: 900;
  padding: 0.1rem 0.45rem; border-radius: 999px;
}

.sos-top-banner {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem;
  background: linear-gradient(135deg, #ffe4e6 0%, #fff1f2 100%);
  border: 1.5px solid #fb7185; border-radius: 16px; padding: 0.85rem 1.05rem;
  margin-bottom: 1rem; cursor: pointer;
}
.sos-top-banner strong { display: block; color: #9f1239; font-size: 0.92rem; font-weight: 900; }
.sos-top-banner span { display: block; color: #be123c; font-size: 0.8rem; margin-top: 0.15rem; }

.section-head {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
  gap: 0.65rem; margin-bottom: 0.85rem;
}
.section-head h2 { margin: 0; font-size: 1.1rem; font-weight: 800; color: #0f172a; }

.inline { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
.check { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.82rem; font-weight: 700; color: #334155; cursor: pointer; }
.inp {
  min-height: 36px; padding: 0 0.7rem; border-radius: 10px;
  border: 1px solid #cbd5e1; background: #fff; font-size: 0.82rem;
}

.kpi-grid {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0.85rem;
}
.rs-card {
  background: #fff; border: 1px solid #e2e8f0; border-radius: 16px;
  padding: 0.95rem 1.05rem; box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
}
.kpi { display: flex; flex-direction: column; gap: 0.3rem; }
.kpi-lbl { font-size: 0.75rem; font-weight: 700; color: #64748b; text-transform: uppercase; }
.kpi-val { font-size: 1.45rem; font-weight: 900; color: #0f172a; }
.kpi-sub { font-size: 0.76rem; color: #64748b; }

.list { display: flex; flex-direction: column; gap: 0.65rem; }
.row-top { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem; }
.avatar-sm {
  width: 38px; height: 38px; border-radius: 50%; flex-shrink: 0;
  display: grid; place-items: center; font-weight: 800; font-size: 0.84rem;
  background: #dcfce7; color: #15803d;
}
.row-meta { flex: 1; min-width: 220px; display: flex; flex-direction: column; gap: 0.2rem; }
.row-meta strong { font-size: 0.92rem; color: #0f172a; display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; }
.sos-reason-line { color: #be123c; font-weight: 800; font-size: 0.86rem; }
.row-actions { display: flex; flex-wrap: wrap; gap: 0.45rem; }

.rs-badge {
  padding: 0.16rem 0.55rem; border-radius: 999px; font-size: 0.7rem; font-weight: 800;
}
.rs-badge.green { background: #dcfce7; color: #15803d; }
.rs-badge.red { background: #ffe4e6; color: #be123c; }
.rs-badge.blue { background: #dbeafe; color: #1d4ed8; }

.rs-btn {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 36px; padding: 0 0.95rem; border-radius: 999px;
  font-size: 0.8rem; font-weight: 800; cursor: pointer; text-decoration: none; border: none;
}
.rs-btn.sm { min-height: 32px; padding: 0 0.75rem; font-size: 0.75rem; }
.rs-btn-primary { background: linear-gradient(145deg, #22c55e, #16a34a); color: #fff; }
.rs-btn-ghost { background: #f1f5f9; color: #0f172a; border: 1px solid #e2e8f0; }

.add-inst { margin-bottom: 0.85rem; }
.pager { display: flex; align-items: center; gap: 0.75rem; margin-top: 0.85rem; font-size: 0.82rem; font-weight: 700; }
.muted { color: #64748b; font-size: 0.82rem; }
.err { color: #be123c; font-size: 0.82rem; font-weight: 700; }
  `]
})
export class AdminDashboardComponent implements OnInit {
  private admin = inject(AdminService);
  private http = inject(HttpClient);
  private apiUrl = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  readonly pageSize = 10;
  activeTab = signal<Tab>('overview');

  tabs: { id: Tab; label: string; icon: string }[] = [
    { id: 'overview', label: 'Overview', icon: '📊' },
    { id: 'sos', label: 'SOS Alerts', icon: '🚨' },
    { id: 'users', label: 'Users', icon: '👥' },
    { id: 'drivers', label: 'Drivers', icon: '🚗' },
    { id: 'institutions', label: 'Institutions', icon: '🏫' },
    { id: 'rides', label: 'Rides', icon: '🛣️' },
    { id: 'payments', label: 'Payments', icon: '💳' },
    { id: 'ratings', label: 'Ratings', icon: '⭐' },
    { id: 'analytics', label: 'Analytics', icon: '📈' },
  ];

  // Overview
  dashboard = signal<any | null>(null);
  dashLoading = signal(false);
  dashError = signal('');

  // SOS Alerts
  sosAlerts = signal<any[]>([]);
  sosLoading = signal(false);
  sosError = signal('');
  sosUnresolvedOnly = false;
  unresolvedSosCount = computed(() => this.sosAlerts().filter(a => !a.isResolved).length);

  // Users
  users = signal<any[]>([]);
  usersTotal = signal(0);
  usersPage = signal(1);
  usersLoading = signal(false);
  usersError = signal('');
  userSearch = '';
  userRoleFilter = '';

  // Drivers
  drivers = signal<any[]>([]);
  driversTotal = signal(0);
  driversPage = signal(1);
  driversLoading = signal(false);
  driversError = signal('');
  driverSearch = '';
  driverVerifFilter = '';

  // Institutions
  institutions = signal<any[]>([]);
  institutionsTotal = signal(0);
  instLoading = signal(false);
  instError = signal('');
  instSearch = '';
  instVerifFilter = '';
  newInstName = '';
  newInstType = 0;
  newInstAddress = '';

  // Reports
  rideReport = signal<any | null>(null);
  rideRepLoading = signal(false);

  paymentReport = signal<any | null>(null);
  payRepLoading = signal(false);

  ratingReport = signal<any | null>(null);
  ratRepLoading = signal(false);

  analytics = signal<any | null>(null);
  anaLoading = signal(false);
  analyticsPeriod = '30d';

  ngOnInit(): void {
    this.loadDashboard();
    this.loadSosAlerts();
  }

  selectTab(tab: Tab): void {
    this.activeTab.set(tab);
    switch (tab) {
      case 'overview':
        this.loadDashboard();
        this.loadSosAlerts();
        break;
      case 'sos':
        this.loadSosAlerts();
        break;
      case 'users':
        if (!this.users().length) this.loadUsers(1);
        break;
      case 'drivers':
        if (!this.drivers().length) this.loadDrivers(1);
        break;
      case 'institutions':
        if (!this.institutions().length) this.loadInstitutions(1);
        break;
      case 'rides':
        this.loadRideReport();
        break;
      case 'payments':
        this.loadPaymentReport();
        break;
      case 'ratings':
        this.loadRatingReport();
        break;
      case 'analytics':
        this.loadAnalytics();
        break;
    }
  }

  refreshAll(): void {
    this.selectTab(this.activeTab());
  }

  initials(first?: string, last?: string): string {
    return `${(first || 'U')[0] || ''}${(last || '')[0] || ''}`.toUpperCase();
  }

  formatInstitutionType(t: any): string {
    if (typeof t === 'string') return t;
    switch (Number(t)) {
      case 0: return 'University';
      case 1: return 'College';
      case 2: return 'Corporate / Office';
      default: return 'School / Other';
    }
  }

  // Dashboard
  loadDashboard(): void {
    this.dashLoading.set(true);
    this.dashError.set('');
    this.admin.getDashboard().subscribe({
      next: (res: any) => {
        this.dashboard.set(res?.data ?? res ?? null);
        this.dashLoading.set(false);
      },
      error: (e: any) => {
        this.dashError.set(e?.error?.message || 'Failed to load dashboard.');
        this.dashLoading.set(false);
      }
    });
  }

  // SOS Alerts
  loadSosAlerts(): void {
    this.sosLoading.set(true);
    this.sosError.set('');
    this.http.get<any>(`${this.apiUrl}/admin/sos-alerts?unresolvedOnly=${this.sosUnresolvedOnly}`).subscribe({
      next: (res) => {
        const d = res?.data ?? res;
        this.sosAlerts.set(Array.isArray(d) ? d : []);
        this.sosLoading.set(false);
      },
      error: (e) => {
        this.sosError.set(e?.error?.message || 'Failed to load SOS alerts.');
        this.sosLoading.set(false);
      }
    });
  }

  resolveSos(alert: any): void {
    this.http.post<any>(`${this.apiUrl}/admin/sos-alerts/${alert.id}/resolve`, {}).subscribe({
      next: () => this.loadSosAlerts(),
      error: (e) => window.alert(e?.error?.message || 'Failed to resolve SOS alert.')
    });
  }

  // Users
  loadUsers(page = 1): void {
    this.usersPage.set(page);
    this.usersLoading.set(true);
    this.usersError.set('');
    this.admin.getUsers({
      search: this.userSearch || undefined,
      role: this.userRoleFilter || undefined,
      page,
      pageSize: this.pageSize
    }).subscribe({
      next: (res: any) => {
        const paged = res?.data ?? res;
        this.users.set(paged?.items ?? (Array.isArray(paged) ? paged : []));
        this.usersTotal.set(paged?.totalCount ?? this.users().length);
        this.usersLoading.set(false);
      },
      error: (e: any) => {
        this.usersError.set(e?.error?.message || 'Failed to load users.');
        this.usersLoading.set(false);
      }
    });
  }

  toggleUser(u: any): void {
    this.admin.toggleUserActive(u.id, !u.isActive).subscribe({
      next: () => this.loadUsers(this.usersPage()),
      error: (e: any) => window.alert(e?.error?.message || 'Failed to update user.')
    });
  }

  // Drivers
  loadDrivers(page = 1): void {
    this.driversPage.set(page);
    this.driversLoading.set(true);
    this.driversError.set('');
    this.admin.getDrivers({
      search: this.driverSearch || undefined,
      verificationStatus: this.driverVerifFilter || undefined,
      page,
      pageSize: this.pageSize
    }).subscribe({
      next: (res: any) => {
        const paged = res?.data ?? res;
        this.drivers.set(paged?.items ?? (Array.isArray(paged) ? paged : []));
        this.driversTotal.set(paged?.totalCount ?? this.drivers().length);
        this.driversLoading.set(false);
      },
      error: (e: any) => {
        this.driversError.set(e?.error?.message || 'Failed to load drivers.');
        this.driversLoading.set(false);
      }
    });
  }

  toggleDriver(d: any): void {
    this.admin.toggleDriverActive(d.id, !d.isActive).subscribe({
      next: () => this.loadDrivers(this.driversPage()),
      error: (e: any) => window.alert(e?.error?.message || 'Failed to update driver.')
    });
  }

  // Institutions
  loadInstitutions(page = 1): void {
    this.instLoading.set(true);
    this.instError.set('');
    this.admin.getInstitutions({
      search: this.instSearch || undefined,
      verificationStatus: this.instVerifFilter || undefined,
      includeDeleted: true,
      page,
      pageSize: 50
    }).subscribe({
      next: (res: any) => {
        const paged = res?.data ?? res;
        this.institutions.set(paged?.items ?? (Array.isArray(paged) ? paged : []));
        this.institutionsTotal.set(paged?.totalCount ?? this.institutions().length);
        this.instLoading.set(false);
      },
      error: (e: any) => {
        this.instError.set(e?.error?.message || 'Failed to load institutions.');
        this.instLoading.set(false);
      }
    });
  }

  createInstitution(): void {
    if (!this.newInstName.trim()) return;
    this.admin.createInstitution({
      name: this.newInstName.trim(),
      type: Number(this.newInstType) || 0,
      address: this.newInstAddress.trim() || undefined
    }).subscribe({
      next: () => {
        this.newInstName = '';
        this.newInstType = 0;
        this.newInstAddress = '';
        this.loadInstitutions(1);
      },
      error: (e: any) => window.alert(e?.error?.message || 'Failed to create institution.')
    });
  }

  verifyInst(inst: any, status: string): void {
    this.admin.verifyInstitution(inst.id, status).subscribe({
      next: () => this.loadInstitutions(1),
      error: (e: any) => window.alert(e?.error?.message || 'Failed to update institution.')
    });
  }

  deactivateInst(inst: any): void {
    this.admin.deactivateInstitution(inst.id).subscribe({
      next: () => this.loadInstitutions(1),
      error: (e: any) => window.alert(e?.error?.message || 'Failed to deactivate institution.')
    });
  }

  restoreInst(inst: any): void {
    this.admin.restoreInstitution(inst.id).subscribe({
      next: () => this.loadInstitutions(1),
      error: (e: any) => window.alert(e?.error?.message || 'Failed to restore institution.')
    });
  }

  // Reports
  loadRideReport(): void {
    this.rideRepLoading.set(true);
    this.admin.getRideReports().subscribe({
      next: (res: any) => {
        this.rideReport.set(res?.data ?? res ?? null);
        this.rideRepLoading.set(false);
      },
      error: () => this.rideRepLoading.set(false)
    });
  }

  loadPaymentReport(): void {
    this.payRepLoading.set(true);
    this.admin.getPaymentReports().subscribe({
      next: (res: any) => {
        this.paymentReport.set(res?.data ?? res ?? null);
        this.payRepLoading.set(false);
      },
      error: () => this.payRepLoading.set(false)
    });
  }

  loadRatingReport(): void {
    this.ratRepLoading.set(true);
    this.admin.getRatingReports().subscribe({
      next: (res: any) => {
        this.ratingReport.set(res?.data ?? res ?? null);
        this.ratRepLoading.set(false);
      },
      error: () => this.ratRepLoading.set(false)
    });
  }

  loadAnalytics(): void {
    this.anaLoading.set(true);
    this.admin.getAnalytics(this.analyticsPeriod).subscribe({
      next: (res: any) => {
        this.analytics.set(res?.data ?? res ?? null);
        this.anaLoading.set(false);
      },
      error: () => this.anaLoading.set(false)
    });
  }
}