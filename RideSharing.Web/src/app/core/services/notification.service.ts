
import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse } from '../models/auth.models';

export interface NotificationDto {
  id: string;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  relatedEntityId?: string;
  linkUrl?: string;
  createdAt: string;
}

@Injectable({
  providedIn: 'root'
})
export class NotificationService {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/notifications`;

  unreadCount = signal(0);
  rideUnreadCount = signal(0);

  private refreshVersion = 0;

  getMine(take = 100): Observable<ApiResponse<NotificationDto[]>> {
    return this.http.get<ApiResponse<NotificationDto[]>>(
      `${this.base}?take=${take}`
    );
  }

  refreshUnread(): void {
    const requestVersion = ++this.refreshVersion;

    this.http
      .get<ApiResponse<{ count: number }>>(`${this.base}/unread-count`)
      .subscribe({
        next: res => {
          if (requestVersion !== this.refreshVersion || res.success === false) {
            return;
          }

          const count = res.data?.count ?? 0;
          this.unreadCount.set(Math.max(0, Number(count) || 0));
        }
      });

    this.getMine(100).subscribe({
      next: res => {
        if (requestVersion !== this.refreshVersion || res.success === false) {
          return;
        }

        const list = Array.isArray(res.data) ? res.data : [];

        this.rideUnreadCount.set(
          list.filter(n => !n.isRead && this.isRideNotification(n)).length
        );
      }
    });
  }

  markRead(id: string): Observable<ApiResponse<unknown>> {
    return this.http
      .post<ApiResponse<unknown>>(`${this.base}/${id}/read`, {})
      .pipe(
        tap(res => {
          if (res?.success !== false) {
            this.refreshUnread();
          }
        })
      );
  }

  markAllRead(): Observable<ApiResponse<unknown>> {
    return this.http
      .post<ApiResponse<unknown>>(`${this.base}/read-all`, {})
      .pipe(
        tap(res => {
          if (res?.success === false) {
            return;
          }

          this.refreshVersion++;
          this.unreadCount.set(0);
          this.rideUnreadCount.set(0);
        })
      );
  }

  prependLocal(notification: NotificationDto): void {
    if (!notification.isRead) {
      this.unreadCount.update(count => count + 1);

      if (this.isRideNotification(notification)) {
        this.rideUnreadCount.update(count => count + 1);
      }
    }
  }

  private isRideNotification(notification: NotificationDto): boolean {
    const type = String(notification.type || '').toLowerCase();

    return (
      type.includes('ride') ||
      type.includes('match') ||
      type.includes('driver') ||
      type.includes('passenger') ||
      type.includes('arriv') ||
      type.includes('confirm') ||
      type.includes('cancel')
    );
  }
}
