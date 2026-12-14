
import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NotificationService } from '../../core/services/notification.service';

type Filter = 'all' | 'rides' | 'sos';

/** Phase 7 — Glass notifications */
@Component({
  selector: 'app-notifications',
  standalone: true,
  imports: [CommonModule],
  template: `
<div class="page">
  <header class="head">
    <div>
      <div class="chips">
        <span class="chip">Inbox &amp; Alerts</span>
        <span class="chip gold">Real-time updates</span>
      </div>
      <h1>Notifications</h1>
      <p class="sub">Ride confirmations, ratings, chat, and emergency alerts.</p>
    </div>
    <button
      type="button"
      class="btn-ghost"
      (click)="markAll()"
      [disabled]="busy() || items().length === 0">
      Mark all read
    </button>
  </header>

  <div class="filters">
    <button
      type="button"
      class="fchip"
      [class.on]="filter()==='all'"
      (click)="filter.set('all')">
      All ({{ items().length }})
    </button>

    <button
      type="button"
      class="fchip"
      [class.on]="filter()==='rides'"
      (click)="filter.set('rides')">
      Rides
    </button>

    <button
      type="button"
      class="fchip"
      [class.on]="filter()==='sos'"
      (click)="filter.set('sos')">
      SOS &amp; Safety
    </button>
  </div>

  @if (err()) {
    <p class="err">{{ err() }}</p>
  }

  @if (loading()) {
    <p class="muted">Loading…</p>
  }

  <div class="list">
    @for (n of visible(); track n.id || $index) {
      <article
        class="card"
        [class.unread]="!n.isRead"
        [class.sos]="isSos(n)">

        <div class="icon" [class.sos-ico]="isSos(n)">
          {{ icon(n) }}
        </div>

        <div class="body">
          <div class="title-row">
            <strong>{{ n.title || n.type || 'Notification' }}</strong>

            @if (!n.isRead) {
              <span class="dot"></span>
            }

            @if (isSos(n)) {
              <span class="badge">CRITICAL SOS</span>
            }
          </div>

          <p class="msg">
            {{ n.message || n.body || n.content }}
          </p>

          <p class="meta">
            {{ formatDate(n.createdAt || n.sentAt) }}
            ·
            {{ n.type || n.category || 'Update' }}
          </p>
        </div>

        @if (!n.isRead) {
          <button
            type="button"
            class="btn-read"
            (click)="markOne(n)">
            Read
          </button>
        }
      </article>
    } @empty {
      @if (!loading()) {
        <div class="empty card">
          <div class="eico">🔔</div>
          <p>No notifications in this filter.</p>
        </div>
      }
    }
  </div>
</div>
  `,
  styles: [`
.page{max-width:720px}
.head{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;margin-bottom:1rem;flex-wrap:wrap}
.chips{display:flex;gap:.4rem;flex-wrap:wrap;margin-bottom:.45rem}
.chip{font-size:.72rem;font-weight:800;padding:.25rem .7rem;border-radius:999px;background:rgba(18,183,106,.12);color:#0d9f6e}
.chip.gold{background:rgba(245,158,11,.14);color:#b45309}
h1{margin:0;font-size:1.5rem;font-weight:800;letter-spacing:-.02em}
.sub{margin:.3rem 0 0;color:#64748b;font-size:.9rem}
.btn-ghost{
  min-height:42px;padding:0 1rem;border-radius:999px;border:1px solid rgba(15,23,42,.1);
  background:rgba(255,255,255,.85);font-weight:700;font-size:.82rem;cursor:pointer;flex-shrink:0;
}
.btn-ghost:disabled{opacity:.5;cursor:not-allowed}
.filters{display:flex;flex-wrap:wrap;gap:.4rem;margin-bottom:1rem}
.fchip{
  min-height:36px;padding:0 .9rem;border-radius:999px;border:1px solid rgba(15,23,42,.08);
  background:rgba(255,255,255,.7);font-weight:700;font-size:.8rem;color:#64748b;cursor:pointer;
}
.fchip.on{background:rgba(18,183,106,.14);color:#0d9f6e;border-color:rgba(18,183,106,.3)}
.list{display:flex;flex-direction:column;gap:.65rem}
.card{
  display:flex;gap:.85rem;align-items:flex-start;
  background:rgba(255,255,255,.88);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);
  border:1px solid rgba(255,255,255,.95);border-radius:18px;padding:1rem 1.1rem;
  box-shadow:0 10px 32px rgba(15,23,42,.07);
}
.card.unread{box-shadow:0 10px 32px rgba(18,183,106,.12);border-color:rgba(18,183,106,.25)}
.card.sos{border-color:rgba(225,29,72,.3);background:rgba(255,241,242,.9)}
.icon{
  width:44px;height:44px;border-radius:14px;flex-shrink:0;display:grid;place-items:center;
  background:linear-gradient(145deg,#4ade80,#16a34a);color:#fff;font-size:1.1rem;
  box-shadow:0 6px 14px rgba(22,163,74,.3);
}
.icon.sos-ico{background:linear-gradient(145deg,#fb7185,#e11d48);box-shadow:0 6px 14px rgba(225,29,72,.3)}
.body{flex:1;min-width:0}
.title-row{display:flex;align-items:center;gap:.4rem;flex-wrap:wrap}
.title-row strong{font-size:.95rem}
.dot{width:8px;height:8px;border-radius:50%;background:#12b76a}
.badge{font-size:.65rem;font-weight:800;padding:.2rem .5rem;border-radius:999px;background:#e11d48;color:#fff}
.msg{margin:.3rem 0;font-size:.88rem;color:#334155;line-height:1.4}
.meta{margin:0;font-size:.75rem;color:#94a3b8}
.btn-read{
  min-height:36px;padding:0 .85rem;border-radius:999px;border:none;cursor:pointer;flex-shrink:0;
  background:rgba(18,183,106,.12);color:#0d9f6e;font-weight:800;font-size:.78rem;
}
.empty{text-align:center;padding:2rem;color:#64748b}
.eico{font-size:2rem;margin-bottom:.35rem}
.muted{color:#64748b}
.err{color:#be123c;background:#fff1f2;border-radius:12px;padding:.6rem .85rem;margin-bottom:.75rem}
@media(max-width:560px){
  .card{flex-wrap:wrap}
  .btn-read{width:100%}
  .btn-ghost{width:100%}
}
  `]
})
export class NotificationsComponent implements OnInit {
  private notifications = inject(NotificationService);

  items = signal<any[]>([]);
  filter = signal<Filter>('all');
  loading = signal(true);
  busy = signal(false);
  err = signal('');

  visible = computed(() => {
    const f = this.filter();
    const all = this.items();

    if (f === 'sos') {
      return all.filter(n => this.isSos(n));
    }

    if (f === 'rides') {
      return all.filter(n => {
        const t = String(n.type || n.category || '').toLowerCase();

        return (
          t.includes('ride') ||
          t.includes('match') ||
          t.includes('confirm') ||
          t.includes('rating') ||
          t.includes('driver') ||
          t.includes('cancel')
        );
      });
    }

    return all;
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.err.set('');

    this.notifications.getMine(100).subscribe({
      next: r => {
        if (r?.success === false) {
          this.err.set(r.message || 'Could not load notifications');
          this.items.set([]);
        } else {
          const data: any = r?.data ?? [];
          this.items.set(
            Array.isArray(data) ? data : data?.items ?? []
          );
        }

        this.loading.set(false);
      },
      error: e => {
        this.err.set(
          e.error?.message || 'Could not load notifications'
        );
        this.loading.set(false);
      }
    });
  }

  isSos(n: any): boolean {
    const t = String(
      n.type || n.category || n.title || ''
    ).toLowerCase();

    return (
      t.includes('sos') ||
      t.includes('emergency') ||
      t.includes('safety')
    );
  }

  icon(n: any): string {
    if (this.isSos(n)) return '🚨';

    const t = String(n.type || '').toLowerCase();

    if (t.includes('chat') || t.includes('message')) return '💬';
    if (t.includes('rating')) return '⭐';
    if (t.includes('ride') || t.includes('match')) return '🚐';

    return '🔔';
  }

  markAll(): void {
    if (this.busy()) return;

    this.busy.set(true);
    this.err.set('');

    this.notifications.markAllRead().subscribe({
      next: r => {
        this.busy.set(false);

        if (r?.success === false) {
          this.err.set(r.message || 'Could not mark notifications as read');
          return;
        }

        this.load();
      },
      error: e => {
        this.busy.set(false);
        this.err.set(
          e.error?.message || 'Could not mark notifications as read'
        );
      }
    });
  }

  markOne(n: any): void {
    if (!n.id) return;

    this.err.set('');

    this.notifications.markRead(n.id).subscribe({
      next: r => {
        if (r?.success === false) {
          this.err.set(r.message || 'Could not mark notification as read');
          return;
        }

        this.load();
      },
      error: e => {
        this.err.set(
          e.error?.message || 'Could not mark notification as read'
        );
      }
    });
  }

  formatDate(d?: string): string {
    if (!d) return '';

    try {
      return new Date(d).toLocaleString();
    } catch {
      return d;
    }
  }
}
