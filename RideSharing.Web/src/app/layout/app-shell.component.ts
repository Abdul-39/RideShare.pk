import {
  Component,
  OnDestroy,
  OnInit,
  HostListener,
  inject,
  signal
} from '@angular/core';

import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';

import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet
} from '@angular/router';

import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';

import { AuthService } from '../core/services/auth.service';
import { SignalRService } from '../core/services/signalr.service';
import { NotificationService } from '../core/services/notification.service';
import { SoundService } from '../core/services/sound.service';
import { environment } from '../../environments/environment';
import { RsIconComponent } from '../shared/rs-icon.component';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [
    CommonModule,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    RsIconComponent
  ],
  template: `
    <div class="shell">
      <header class="top glass">
        <div class="tl">
          <a routerLink="/app/dashboard" class="brand">
            <span class="logo">
              <app-rs-icon name="logo" [size]="18" color="#fff"></app-rs-icon>
            </span>
            <span class="bn">
              <strong>RideShare.pk</strong>
              <small>Daily Repeat Commutes</small>
            </span>
          </a>
        </div>

        <div class="tr">
          <span class="role-pill desk-only">{{ roleLabel() }}</span>

          @if (hubState() === 'connected') {
            <span class="live-dot desk-only" title="Live">● Live</span>
          }

          <a routerLink="/app/safety" class="sos" title="SOS" (click)="onTopSosClick()">
            <app-rs-icon name="shield" [size]="14" color="#fff"></app-rs-icon>
            <span class="sos-txt">SOS</span>
          </a>

          <a
            routerLink="/app/notifications"
            class="ib"
            title="Alerts"
            (click)="refreshUnread()">

            <app-rs-icon name="bell" [size]="16"></app-rs-icon>

            @if (unread() > 0) {
              <i>{{ unread() > 9 ? '9+' : unread() }}</i>
            }
          </a>

          <div class="user desk">
            <span class="av">{{ initials() }}</span>
            <div class="um">
              <strong>{{ shortName() }}</strong>
              <small>{{ roleLabel() }}</small>
            </div>
          </div>

          <button type="button" class="out desk" (click)="logout()" title="Logout">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
              <polyline points="16 17 21 12 16 7"/>
              <line x1="21" y1="12" x2="9" y2="12"/>
            </svg>
            <span>Logout</span>
          </button>

          <button
            type="button"
            class="ib menu-btn mob"
            (click)="more.set(true)"
            aria-label="Open menu">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
              <line x1="4" y1="7" x2="20" y2="7"/>
              <line x1="4" y1="12" x2="20" y2="12"/>
              <line x1="4" y1="17" x2="20" y2="17"/>
            </svg>
          </button>
        </div>
      </header>

      @if (toast()) {
        <div class="toast" (click)="toast.set(null)">
          <strong>{{ toast()!.title }}</strong>
          <span>{{ toast()!.body }}</span>
        </div>
      }

      <!-- DRIVER INCOMING MATCHING RIDE REQUEST POPUP -->
      @if (incomingRequest(); as req) {
        <div class="req-mask">
          <div class="req-modal">
            <div class="req-head">
              <span class="req-badge">● NEW RIDE REQUEST</span>
              @if (req.fare) {
                <span class="req-fare">Rs. {{ req.fare }}</span>
              }
            </div>

            <div class="req-passenger">
              <div class="req-av">{{ req.passengerInitials }}</div>
              <div>
                <h3>{{ req.passengerName }}</h3>
                <small>{{ req.seats }} seat(s) requested · Ready for pickup</small>
              </div>
            </div>

            <div class="req-route">
              <div class="req-stop">
                <span class="rdot g"></span>
                <div>
                  <small>PICKUP</small>
                  <p>{{ req.sourceAddress }}</p>
                </div>
              </div>
              <div class="req-line"></div>
              <div class="req-stop">
                <span class="rdot r"></span>
                <div>
                  <small>DROP-OFF</small>
                  <p>{{ req.destinationAddress }}</p>
                </div>
              </div>
            </div>

            @if (reqError()) {
              <p class="req-err">{{ reqError() }}</p>
            }

            <div class="req-actions">
              <button
                type="button"
                class="req-btn decline"
                (click)="respondIncomingRequest(false)"
                [disabled]="reqBusy()">
                Decline
              </button>
              <button
                type="button"
                class="req-btn accept"
                (click)="respondIncomingRequest(true)"
                [disabled]="reqBusy()">
                {{ reqBusy() ? 'Processing…' : 'Accept' }}
              </button>
            </div>
          </div>
        </div>
      }

      <div class="body">
        <aside class="side glass desk">
          <nav>
            @for (t of tabs(); track t.path) {
              <a [routerLink]="t.path" routerLinkActive="on" class="ni">
                <span class="tile">
                  <app-rs-icon [name]="t.icon" [size]="16" color="#fff"></app-rs-icon>
                </span>

                <span class="lb">{{ t.label }}</span>

                @if (tabBadge(t.path) > 0) {
                  <span class="nb">
                    {{ tabBadge(t.path) > 9 ? '9+' : tabBadge(t.path) }}
                  </span>
                }
              </a>
            }
          </nav>

          <div class="safe-card">
            <strong>Safe &amp; Reliable</strong>
            <p>Your safety is our priority.</p>
            <a routerLink="/app/safety">Learn more →</a>
          </div>
        </aside>

        <main class="main">
          <router-outlet />
        </main>
      </div>

      <nav class="bot glass mob">
        <a routerLink="/app/dashboard" routerLinkActive="on" class="tab">
          <span class="btile">
            <app-rs-icon name="home" [size]="14"></app-rs-icon>
          </span>
          <span>Home</span>
        </a>

        @if (!isDriver() && !isAdmin()) {
          <a routerLink="/app/profile" routerLinkActive="on" class="tab">
            <span class="btile">
              <app-rs-icon name="user" [size]="14"></app-rs-icon>
            </span>
            <span>Profile</span>
          </a>
        } @else {
          <a routerLink="/app/driver-profile" routerLinkActive="on" class="tab">
            <span class="btile">
              <app-rs-icon name="user" [size]="14"></app-rs-icon>
            </span>
            <span>Driver</span>
          </a>
        }

        <a routerLink="/app/rides/lifecycle" routerLinkActive="on" class="tab">
          <span class="btile">
            <app-rs-icon name="car" [size]="14"></app-rs-icon>
          </span>
          <span>Rides</span>

          @if (rideUnread() > 0) {
            <span class="bb">
              {{ rideUnread() > 9 ? '9+' : rideUnread() }}
            </span>
          }
        </a>

        <a routerLink="/app/chat" routerLinkActive="on" class="tab">
          <span class="btile">
            <app-rs-icon name="chat" [size]="14"></app-rs-icon>
          </span>
          <span>Chat</span>

          @if (chatUnread() > 0) {
            <span class="bb">
              {{ chatUnread() > 9 ? '9+' : chatUnread() }}
            </span>
          }
        </a>

        <button type="button" class="tab" (click)="more.set(true)">
          <span class="btile">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
              <line x1="4" y1="7" x2="20" y2="7"/>
              <line x1="4" y1="12" x2="20" y2="12"/>
              <line x1="4" y1="17" x2="20" y2="17"/>
            </svg>
          </span>
          <span>More</span>
        </button>
      </nav>

      @if (more()) {
        <div class="mask" (click)="more.set(false)"></div>

        <div class="sheet glass">
          <div class="handle"></div>

          <div class="sh">
            <span class="av">{{ initials() }}</span>
            <div>
              <b>{{ displayName() }}</b>
              <small>{{ roleLabel() }}</small>
            </div>
          </div>

          <div class="sg">
            @for (t of tabs(); track t.path) {
              <a [routerLink]="t.path" (click)="more.set(false)">
                {{ t.label }}
              </a>
            }
          </div>

          <button type="button" class="sout" (click)="logout()">
            Logout
          </button>
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; min-height: 100%; }
    *, *::before, *::after { box-sizing: border-box; }
    .shell {
      min-height: 100dvh; display: flex; flex-direction: column;
      font-family: var(--rs-font, system-ui, sans-serif); color: #0f172a;
      background: linear-gradient(165deg, #e8faf3 0%, #eef6ff 40%, #f8fafc 100%);
      padding-top: env(safe-area-inset-top);
      width: 100%;
      overflow-x: hidden;
    }
    .glass {
      background: rgba(255,255,255,.78);
      backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);
      border: 1px solid rgba(255,255,255,.75);
      box-shadow: 0 10px 36px rgba(15,23,42,.07);
    }
    .top {
      position: sticky; top: 0; z-index: 40; min-height: 58px;
      margin: 0.55rem 0.75rem 0; padding: 0.42rem 0.8rem; border-radius: 18px;
      display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;
    }
    .tl { display: flex; align-items: center; gap: 0.4rem; min-width: 0; flex: 1; }
    .tr { display: flex; align-items: center; gap: 0.45rem; flex-shrink: 0; }
    .brand {
      display: flex; align-items: center; gap: 0.45rem; text-decoration: none; color: inherit;
      min-width: 0;
    }
    .logo {
      width: 36px; height: 36px; border-radius: 12px; display: grid; place-items: center; flex-shrink: 0;
      background: linear-gradient(145deg, #34d399, #12b76a, #0d9f6e);
      box-shadow: 0 1px 0 rgba(255,255,255,.4) inset, 0 6px 14px rgba(18,183,106,.35);
    }
    .bn { min-width: 0; }
    .bn strong {
      display: block; font-size: 0.98rem; font-weight: 800; color: #0d9f6e; line-height: 1.15;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .bn small { display: block; font-size: 0.65rem; color: #64748b; font-weight: 600; }
    .role-pill {
      padding: 0.3rem 0.7rem; border-radius: 999px; font-size: 0.72rem; font-weight: 800;
      color: #0b7f58; background: #e8f8f1; border: 1px solid #b7ebc9; white-space: nowrap;
    }
    .live-dot { font-size: 0.7rem; font-weight: 800; color: #0d9f6e; white-space: nowrap; }
    .sos {
      display: inline-flex; align-items: center; justify-content: center; gap: 0.3rem; height: 38px; min-width: 38px;
      padding: 0 0.85rem; border-radius: 999px; background: linear-gradient(180deg, #fb7185, #e11d48);
      color: #fff !important; font-weight: 800; font-size: 0.75rem; text-decoration: none;
      box-shadow: 0 6px 14px rgba(225,29,72,.35); white-space: nowrap; flex-shrink: 0;
    }
    .ib {
      position: relative; width: 38px; height: 38px; min-width: 38px; padding: 0; border-radius: 12px;
      border: 1px solid rgba(15,23,42,.08); background: rgba(255,255,255,.92);
      display: inline-flex; align-items: center; justify-content: center;
      color: #0f172a; line-height: 1;
      cursor: pointer; text-decoration: none; flex-shrink: 0;
      box-shadow: 0 2px 8px rgba(15,23,42,.05);
    }
    .ib svg { display: block; flex-shrink: 0; }
    .ib i {
      position: absolute; top: -3px; right: -3px; min-width: 17px; height: 17px; padding: 0 4px;
      border-radius: 999px; background: #e11d48; color: #fff; font-size: 0.62rem; font-weight: 800;
      font-style: normal; display: grid; place-items: center; border: 1.5px solid #fff;
    }
    .user {
      display: flex; align-items: center; gap: 0.45rem; height: 38px;
      padding: 0 0.65rem 0 0.22rem; border-radius: 999px;
      background: rgba(255,255,255,.75); border: 1px solid rgba(15,23,42,.06);
    }
    .av {
      width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; flex-shrink: 0;
      font-weight: 800; font-size: 0.72rem; color: #fff;
      background: linear-gradient(145deg, #0d9f6e, #14b8a6);
    }
    .um { display: flex; flex-direction: column; line-height: 1.15; }
    .um strong { font-size: 0.78rem; color: #0f172a; }
    .um small { font-size: 0.64rem; color: #64748b; }

    /* DESKTOP TOP-RIGHT LOGOUT PILL BUTTON */
    .out {
      display: inline-flex; align-items: center; justify-content: center; gap: 0.38rem;
      height: 38px; min-height: 38px; padding: 0 0.9rem; border-radius: 999px;
      border: 1px solid #fecdd3; background: #fff1f2; color: #be123c;
      font-weight: 800; font-size: 0.76rem; line-height: 1; white-space: nowrap;
      cursor: pointer; flex-shrink: 0;
      box-shadow: 0 2px 8px rgba(190, 18, 60, 0.08);
      transition: background 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
    }
    .out:hover {
      background: #ffe4e6;
      transform: translateY(-1px);
      box-shadow: 0 5px 14px rgba(190, 18, 60, 0.16);
    }
    .out svg { display: block; flex-shrink: 0; }

    .body { display: flex; flex: 1; min-height: 0; padding: 0.7rem 0.75rem; width: 100%; }
    .side {
      width: 250px; flex-shrink: 0; border-radius: 20px; margin-right: 0.75rem;
      display: flex; flex-direction: column; padding: 0.55rem 0.45rem;
      position: sticky; top: 74px; height: calc(100dvh - 96px);
    }
    .side nav { flex: 1; overflow: auto; }
    .ni {
      display: flex; align-items: center; gap: 0.65rem; min-height: 46px;
      padding: 0.3rem 0.5rem; margin-bottom: 0.18rem; border-radius: 14px;
      font-weight: 600; font-size: 0.88rem; color: #475569; text-decoration: none;
    }
    .ni:hover { background: rgba(18,183,106,.08); }
    .ni.on {
      background: rgba(18,183,106,.14); color: #0d9f6e; font-weight: 800;
      box-shadow: inset 0 0 0 1px rgba(18,183,106,.18);
    }
    .tile {
      width: 36px; height: 36px; border-radius: 12px; flex-shrink: 0; display: grid; place-items: center;
      background: linear-gradient(145deg, #4ade80 0%, #22c55e 45%, #16a34a 100%);
      box-shadow: 0 1px 0 rgba(255,255,255,.45) inset, 0 -2px 5px rgba(0,0,0,.12) inset, 0 6px 14px rgba(22,163,74,.35);
      position: relative;
    }
    .tile::before {
      content: ''; position: absolute; left: 3px; right: 3px; top: 2px; height: 40%;
      border-radius: 10px 10px 40% 40%; background: linear-gradient(180deg, rgba(255,255,255,.45), transparent); pointer-events: none;
    }
    .ni.on .tile { transform: translateY(-1px); filter: brightness(1.05); }
    .lb { flex: 1; min-width: 0; }
    .nb {
      min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px;
      background: #e11d48; color: #fff; font-size: 0.65rem; font-weight: 800;
      display: grid; place-items: center;
    }
    .safe-card {
      margin: 0.4rem; padding: 0.8rem; border-radius: 14px;
      background: rgba(255,255,255,.55); border: 1px solid rgba(255,255,255,.85);
    }
    .safe-card strong { font-size: 0.82rem; }
    .safe-card p { margin: 0.25rem 0 0.35rem; font-size: 0.72rem; color: #64748b; }
    .safe-card a { font-size: 0.78rem; font-weight: 700; color: #12b76a; text-decoration: none; }
    .main { flex: 1; min-width: 0; max-width: 100%; padding: 0.15rem 0.15rem 1rem; overflow-x: hidden; }
    .bot {
      position: sticky; bottom: 0; z-index: 40; display: flex;
      margin: 0 0.55rem calc(0.3rem + env(safe-area-inset-bottom));
      border-radius: 18px; padding: 0.3rem 0.2rem;
    }
    .tab {
      position: relative; flex: 1; min-height: 56px; border: 0; background: transparent; cursor: pointer;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.1rem;
      font-size: 0.62rem; font-weight: 700; color: #94a3b8; text-decoration: none; border-radius: 12px;
    }
    .tab.on { color: #0d9f6e; background: rgba(18,183,106,.1); }
    .btile {
      width: 28px; height: 28px; border-radius: 9px; display: grid; place-items: center;
      background: linear-gradient(145deg, #f8fafc, #e2e8f0); color: #64748b;
    }
    .tab.on .btile {
      background: linear-gradient(145deg, #4ade80, #16a34a); color: #fff;
      box-shadow: 0 4px 10px rgba(22,163,74,.3);
    }
    .bb {
      position: absolute; top: 6px; right: calc(50% - 18px); min-width: 14px; height: 14px;
      padding: 0 3px; border-radius: 999px; background: #e11d48; color: #fff;
      font-size: 0.58rem; font-weight: 800; display: grid; place-items: center;
    }
    .mask { position: fixed; inset: 0; background: rgba(15,23,42,.35); z-index: 50; }
    .sheet {
      position: fixed; left: 0.5rem; right: 0.5rem; bottom: 0.5rem; z-index: 51;
      border-radius: 20px; padding: 0.4rem 1rem 1rem; max-height: 78dvh; overflow: auto;
    }
    .handle { width: 40px; height: 4px; background: rgba(15,23,42,.12); border-radius: 99px; margin: 0.35rem auto 0.75rem; }
    .sh { display: flex; gap: 0.7rem; align-items: center; padding-bottom: 0.75rem; border-bottom: 1px solid rgba(15,23,42,.06); }
    .sh b { display: block; } .sh small { color: #64748b; }
    .sg { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; padding: 0.9rem 0; }
    .sg a {
      min-height: 48px; display: flex; align-items: center; padding: 0 0.75rem; border-radius: 12px;
      background: rgba(255,255,255,.65); border: 1px solid rgba(255,255,255,.9);
      font-weight: 700; font-size: 0.85rem; text-decoration: none; color: inherit;
    }
    .sout {
      width: 100%; min-height: 48px; border: 0; border-radius: 12px;
      background: #fff1f2; color: #e11d48; font-weight: 800; cursor: pointer;
    }
    .toast {
      position: fixed; right: 1rem; bottom: 1rem; z-index: 100; max-width: 320px;
      padding: 0.85rem 1rem; border-radius: 14px; background: rgba(15,23,42,.92); color: #fff;
      box-shadow: 0 12px 40px rgba(0,0,0,.25); cursor: pointer; display: flex; flex-direction: column; gap: 0.25rem;
    }
    .toast strong { font-size: 0.85rem; }
    .toast span { font-size: 0.78rem; opacity: 0.9; }

    /* INCOMING RIDE REQUEST POPUP MODAL */
    .req-mask {
      position: fixed; inset: 0; z-index: 1400; padding: 1rem;
      background: rgba(15, 23, 42, 0.58); backdrop-filter: blur(6px);
      display: grid; place-items: center;
      animation: fadeIn 0.2s ease-out;
    }
    .req-modal {
      width: 100%; max-width: 440px;
      background: #ffffff; border-radius: 24px; padding: 1.35rem;
      border: 2px solid #22c55e;
      box-shadow: 0 24px 60px rgba(15, 23, 42, 0.32), 0 0 0 6px rgba(34, 197, 94, 0.16);
      animation: popUp 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
    }
    .req-head {
      display: flex; justify-content: space-between; align-items: center; gap: 0.5rem;
      margin-bottom: 1rem;
    }
    .req-badge {
      font-size: 0.72rem; font-weight: 900; letter-spacing: 0.05em;
      color: #15803d; background: #dcfce7; border: 1px solid #86efac;
      padding: 0.28rem 0.7rem; border-radius: 999px;
    }
    .req-fare {
      font-size: 0.92rem; font-weight: 900; color: #0f172a;
      background: #fef9c3; border: 1px solid #fde047;
      padding: 0.25rem 0.65rem; border-radius: 999px;
    }
    .req-passenger {
      display: flex; align-items: center; gap: 0.75rem;
      margin-bottom: 0.95rem;
    }
    .req-av {
      width: 46px; height: 46px; border-radius: 50%; flex-shrink: 0;
      display: grid; place-items: center; font-weight: 900; color: #fff; font-size: 0.95rem;
      background: linear-gradient(145deg, #34d399, #16a34a);
    }
    .req-passenger h3 { margin: 0; font-size: 1.08rem; font-weight: 800; color: #0f172a; }
    .req-passenger small { color: #64748b; font-size: 0.78rem; font-weight: 600; }
    .req-route {
      background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 16px;
      padding: 0.85rem; margin-bottom: 1rem;
    }
    .req-stop { display: flex; align-items: flex-start; gap: 0.6rem; }
    .req-stop small { display: block; font-size: 0.64rem; font-weight: 800; color: #64748b; letter-spacing: 0.04em; }
    .req-stop p { margin: 0.12rem 0 0; font-size: 0.86rem; font-weight: 700; color: #0f172a; line-height: 1.35; }
    .req-line { height: 14px; border-left: 2px dashed #cbd5e1; margin: 0.28rem 0 0.28rem 4px; }
    .rdot { width: 10px; height: 10px; border-radius: 50%; margin-top: 4px; flex-shrink: 0; }
    .rdot.g { background: #16a34a; }
    .rdot.r { background: #e11d48; }
    .req-err { color: #e11d48; font-size: 0.8rem; font-weight: 700; margin: 0 0 0.75rem; }
    .req-actions {
      display: grid; grid-template-columns: 1fr 1.25fr; gap: 0.65rem;
    }
    .req-btn {
      min-height: 46px; border-radius: 999px; font-weight: 800; font-size: 0.9rem;
      cursor: pointer; border: none; transition: transform 0.15s ease, filter 0.15s ease;
    }
    .req-btn:hover:not(:disabled) { transform: translateY(-1px); filter: brightness(1.05); }
    .req-btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .req-btn.decline {
      background: #fff1f2; color: #e11d48; border: 1.5px solid #fecdd3;
    }
    .req-btn.accept {
      color: #fff;
      background: linear-gradient(145deg, #4ade80 0%, #22c55e 45%, #16a34a 100%);
      box-shadow: 0 6px 18px rgba(22, 163, 74, 0.35);
    }
    @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
    @keyframes popUp { from { opacity: 0; transform: scale(0.92); } to { opacity: 1; transform: scale(1); } }

    .mob { display: none !important; }
    .desk { display: flex; }

    @media (max-width: 991px) {
      .desk { display: none !important; }
      .desk-only { display: none !important; }
      .mob { display: inline-flex !important; }
      .bot.mob { display: flex !important; }
      .side { display: none !important; }
      .body { padding: 0.5rem 0.55rem 0; }
      .main { padding: 0.1rem 0 calc(4.75rem + env(safe-area-inset-bottom)); }
      .top {
        margin: 0.4rem 0.5rem 0;
        padding: 0.35rem 0.55rem;
        gap: 0.35rem;
      }
      .bn small { display: none; }
      .bn strong { font-size: 0.88rem; max-width: 9.5rem; }
      .sos {
        height: 36px;
        min-width: 36px;
        padding: 0 0.65rem;
      }
      .sos-txt { display: none; }
      .tr { gap: 0.32rem; }
      .ib { width: 36px; height: 36px; min-width: 36px; }
    }

    @media (min-width: 992px) {
      .bot { display: none !important; }
      .mask, .sheet { display: none !important; }
    }
  `]
})
export class AppShellComponent implements OnInit, OnDestroy {
  private auth = inject(AuthService);
  private router = inject(Router);
  private signalR = inject(SignalRService);
  private notificationService = inject(NotificationService);
  private sound = inject(SoundService);
  private http = inject(HttpClient);
  private api = (environment.apiUrl || '/api/v1').replace(/\/$/, '');

  unread = this.notificationService.unreadCount;
  rideUnread = this.notificationService.rideUnreadCount;

  chatUnread = signal(0);

  hubState = signal<
    'disconnected' | 'connecting' | 'connected' | 'reconnecting'
  >('disconnected');

  toast = signal<{ title: string; body: string } | null>(null);
  more = signal(false);

  incomingRequest = signal<{
    rideId: string;
    matchId: string;
    passengerName: string;
    passengerInitials: string;
    sourceAddress: string;
    destinationAddress: string;
    fare: string;
    seats: number;
  } | null>(null);
  reqBusy = signal(false);
  reqError = signal('');
  private seenRideAlerts = new Set<string>(
    JSON.parse(sessionStorage.getItem('rs_seen_ride_alerts') || '[]')
  );
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private subs: Subscription[] = [];

  async ngOnInit(): Promise<void> {
    this.refreshUnread();

    try {
      await this.signalR.connect();
      this.hubState.set(this.signalR.connectionState());
    } catch {
      this.hubState.set('disconnected');
    }

    this.subs.push(
      this.router.events
        .pipe(filter(e => e instanceof NavigationEnd))
        .subscribe((e: any) => {
          this.more.set(false);

          const url = String(e.urlAfterRedirects || e.url || '');

          if (url.includes('/notifications')) {
            this.refreshUnread();
          }

          if (url.includes('/chat')) {
            this.chatUnread.set(0);
          }
        })
    );

    this.subs.push(
      this.signalR.userNotification$.subscribe((n: any) => {
        this.refreshUnread();
        this.hubState.set(this.signalR.connectionState());

        const title = String(n?.title || n?.Title || 'Notification');
        const body = String(n?.body || n?.Body || n?.message || n?.Message || '');
        const combined = `${title} ${body}`.toLowerCase();

        this.toast.set({ title, body });
        setTimeout(() => this.toast.set(null), 6000);

        if (/sos|emergency|1122/.test(combined)) {
          this.sound.play('sosAlarm');
        }

        if ((this.isDriver() || this.isAdmin()) && /match|book|request|join|new ride|commuter|passenger/.test(combined)) {
          this.handleIncomingRideNotification(n, title, body);
        }

        if (!this.isDriver()) {
          if (/confirm|accepted/.test(combined)) {
            this.sound.play('rideConfirm');
          } else if (/arrived/.test(combined)) {
            this.sound.play('driverArrived');
          } else if (/start|in progress/.test(combined)) {
            this.sound.play('rideStart');
          } else if (/cancel|declin/.test(combined)) {
            this.sound.play('rideCancel');
          }
        } else if (/cancel/.test(combined)) {
          this.sound.play('rideCancel');
        }
      })
    );

    this.subs.push(
      this.signalR.chatMessage$.subscribe(() => {
        this.chatUnread.update(c => c + 1);
      })
    );

    // Real-time fallback poll every 4s for driver/admin so incoming Matched rides always trigger popup + alert badge
    if (this.isDriver() || this.isAdmin()) {
      this.checkIncomingMatchedRides();
      this.pollTimer = setInterval(() => {
        this.hubState.set(this.signalR.connectionState());
        this.checkIncomingMatchedRides();
      }, 4000);
    }
  }

  private markSeenAlert(key: string): void {
    this.seenRideAlerts.add(key);
    sessionStorage.setItem(
      'rs_seen_ride_alerts',
      JSON.stringify(Array.from(this.seenRideAlerts).slice(-80))
    );
  }

  private myUserId(): string {
    const a: any = this.auth;
    const u = a.currentUser?.() ?? a.user?.() ?? a.getUser?.();
    return String(u?.id || u?.userId || '');
  }

  private checkIncomingMatchedRides(): void {
    if (this.incomingRequest()) return;

    this.http.get<any>(`${this.api}/rides/my`).subscribe({
      next: (res) => {
        const d = res?.data ?? res;
        const list = Array.isArray(d) ? d : d?.items ?? d?.rides ?? [];
        const myId = this.myUserId();

        const incoming = list.find((r: any) => {
          const st = String(r.status || '');
          const drvId = String(r.driverUserId || r.driverId || r.driver?.id || '');
          const isMyDriverRide = !drvId || !myId || drvId === myId;
          const isNewMatch = /^(matched|pending|requested)$/i.test(st);
          const key = `ride_${r.id}_${st}`;
          return isMyDriverRide && isNewMatch && !this.seenRideAlerts.has(key);
        });

        if (incoming) {
          this.refreshUnread();
          this.handleIncomingRideNotification(
            {
              rideId: incoming.id,
              matchId: incoming.matchId || '',
              passengerName:
                incoming.passengerName ||
                incoming.passengers?.[0]?.name ||
                'Passenger',
              sourceAddress: incoming.sourceAddress || incoming.route?.sourceAddress,
              destinationAddress: incoming.destinationAddress || incoming.route?.destinationAddress,
              fare: incoming.agreedFare ?? incoming.fare ?? incoming.estimatedFare,
              seats: incoming.seatsBooked ?? incoming.seatsNeeded ?? 1
            },
            'New Ride Request',
            `${incoming.sourceAddress || 'Pickup'} → ${incoming.destinationAddress || 'Destination'}`
          );
        }
      },
      error: () => {}
    });
  }

  private handleIncomingRideNotification(n: any, title: string, body: string): void {
    const rideId = String(n?.rideId || n?.RideId || n?.data?.rideId || n?.referenceId || '');
    const matchId = String(n?.matchId || n?.MatchId || n?.data?.matchId || '');
    const dedupeKey = rideId ? `ride_${rideId}_Matched` : (matchId || `${title}:${body}`);
    if (this.seenRideAlerts.has(dedupeKey)) return;
    this.markSeenAlert(dedupeKey);

    this.sound.play('rideRequest');
    this.reqError.set('');

    this.toast.set({ title: title || 'New Ride Request', body });
    setTimeout(() => this.toast.set(null), 6000);

    const fallbackName = String(n?.passengerName || n?.senderName || 'Passenger');
    const initials = fallbackName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s: string) => s[0]?.toUpperCase() || '')
      .join('') || 'P';

    this.incomingRequest.set({
      rideId,
      matchId,
      passengerName: fallbackName,
      passengerInitials: initials,
      sourceAddress: String(n?.sourceAddress || n?.pickupAddress || body || 'Pickup Location'),
      destinationAddress: String(n?.destinationAddress || n?.dropoffAddress || 'Destination'),
      fare: n?.fare != null ? String(n.fare) : '',
      seats: Number(n?.seatsNeeded || n?.seats || 1)
    });

    if (rideId) {
      this.http.get<any>(`${this.api}/rides/${rideId}`).subscribe({
        next: (res) => {
          const d = res?.data ?? res;
          if (!d) return;
          const parts: any[] = d?.participants || d?.Participants || [];
          const pax = parts.find((p: any) => !/driver|1/i.test(String(p.role ?? p.Role ?? '')));
          const pName =
            (pax?.fullName || pax?.name || [pax?.firstName, pax?.lastName].filter(Boolean).join(' ')).trim() ||
            d?.passengerName ||
            fallbackName;
          const pInit = pName
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((s: string) => s[0]?.toUpperCase() || '')
            .join('') || 'P';

          this.incomingRequest.set({
            rideId,
            matchId,
            passengerName: pName,
            passengerInitials: pInit,
            sourceAddress: String(d?.sourceAddress || d?.route?.sourceAddress || body || 'Pickup Location'),
            destinationAddress: String(d?.destinationAddress || d?.route?.destinationAddress || 'Destination'),
            fare: d?.fare ?? d?.agreedFare ?? d?.fareAmount ? String(d.fare ?? d.agreedFare ?? d.fareAmount) : '',
            seats: Number(d?.seatsNeeded || d?.bookedSeats || 1)
          });
        },
        error: () => {}
      });
    }
  }

  respondIncomingRequest(accept: boolean): void {
    const req = this.incomingRequest();
    if (!req) return;

    this.reqBusy.set(true);
    this.reqError.set('');

    if (req.rideId) {
      const endpoint = accept ? 'confirm' : 'cancel';
      this.http.post<any>(`${this.api}/rides/${req.rideId}/${endpoint}`, {}).subscribe({
        next: () => {
          this.reqBusy.set(false);
          this.incomingRequest.set(null);
          if (accept) {
            this.router.navigate(['/app/rides/lifecycle', req.rideId]);
          }
        },
        error: (e) => {
          // If ride is already in Matched state and /confirm returns 400/404/405, open live tracking directly on Accept
          if (accept && (e?.status === 400 || e?.status === 404 || e?.status === 405)) {
            this.reqBusy.set(false);
            this.incomingRequest.set(null);
            this.router.navigate(['/app/rides/lifecycle', req.rideId]);
            return;
          }
          this.reqBusy.set(false);
          this.reqError.set(e?.error?.message || (accept ? 'Could not accept ride' : 'Could not decline ride'));
        }
      });
      return;
    }

    if (req.matchId) {
      this.http.post<any>(`${this.api}/ride-requests/matches/${req.matchId}/respond`, { accept }).subscribe({
        next: (res) => {
          this.reqBusy.set(false);
          this.incomingRequest.set(null);
          const rideId = res?.data?.rideId || res?.rideId;
          if (accept && rideId) {
            this.router.navigate(['/app/rides/lifecycle', String(rideId)]);
          }
        },
        error: (e) => {
          this.reqBusy.set(false);
          this.reqError.set(e?.error?.message || 'Action failed');
        }
      });
      return;
    }

    this.reqBusy.set(false);
    this.incomingRequest.set(null);
    if (accept) {
      this.router.navigate(['/app/rides/lifecycle']);
    }
  }

  onTopSosClick(): void {
    this.sound.play('sosAlarm');
  }

  ngOnDestroy(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.subs.forEach(s => s.unsubscribe());
  }

  @HostListener('window:resize')
  onResize(): void {
    if (typeof window !== 'undefined' && window.innerWidth >= 992) {
      this.more.set(false);
    }
  }

  tabBadge(path: string): number {
    if (path.includes('/rides')) return this.rideUnread();
    if (path.includes('/chat')) return this.chatUnread();
    if (path.includes('/notifications')) return this.unread();

    return 0;
  }

  refreshUnread(): void {
    this.notificationService.refreshUnread();
  }

  private roles(): string[] {
    const a: any = this.auth;

    const fromSignal = a.roles?.();
    if (Array.isArray(fromSignal)) return fromSignal;

    const u = a.currentUser?.() ?? a.user?.() ?? a.getUser?.();
    return u?.roles ?? [];
  }

  isAdmin(): boolean {
    return this.roles().includes('Admin');
  }

  isDriver(): boolean {
    return this.roles().includes('Driver');
  }

  tabs(): { path: string; label: string; icon: string }[] {
    const items: { path: string; label: string; icon: string }[] = [
      { path: '/app/dashboard', label: 'Dashboard', icon: 'home' }
    ];

    items.push({ path: '/app/rides/lifecycle', label: 'My Rides', icon: 'car' });

    if (this.isDriver()) {
      items.push(
        { path: '/app/driver-profile', label: 'Driver', icon: 'user' },
        { path: '/app/vehicles', label: 'Vehicles', icon: 'car' },
        { path: '/app/payments', label: 'Earnings', icon: 'wallet' }
      );
    } else {
      items.push(
        { path: '/app/wallet', label: 'Wallet', icon: 'wallet' },
        { path: '/app/payments', label: 'Payments', icon: 'wallet' }
      );
    }

    items.push(
      { path: '/app/chat', label: 'Chat', icon: 'chat' },
      { path: '/app/notifications', label: 'Alerts', icon: 'bell' },
      { path: '/app/safety', label: 'Safety', icon: 'shield' },
      { path: '/app/profile', label: 'Profile', icon: 'user' },
      { path: '/app/verification', label: 'Verify', icon: 'check' },
      { path: '/app/settings', label: 'Settings', icon: 'settings' }
    );

    if (this.isAdmin()) {
      items.push(
        { path: '/app/admin/dashboard', label: 'Admin', icon: 'settings' },
        { path: '/app/admin/verification', label: 'Review', icon: 'check' }
      );
    }

    return items;
  }

  displayName(): string {
    const a: any = this.auth;
    const u = a.currentUser?.() ?? a.user?.() ?? a.getUser?.();

    if (!u) return 'User';

    const n = `${u.firstName || ''} ${u.lastName || ''}`.trim();

    return n || u.email || 'User';
  }

  shortName(): string {
    return this.displayName().split(/\s+/)[0] || 'User';
  }

  initials(): string {
    return this.displayName()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(s => s[0]?.toUpperCase() || '')
      .join('') || 'U';
  }

  roleLabel(): string {
    if (this.isAdmin()) return 'Admin';
    if (this.isDriver()) return 'Driver';

    return 'Passenger';
  }

  logout(): void {
    try {
      this.signalR.disconnect?.();
    } catch {
      // Ignore disconnect errors during logout.
    }

    this.more.set(false);
    (this.auth as any).logout?.();
    this.router.navigateByUrl('/auth');
  }
}