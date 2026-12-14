import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class LocationStateService {
  readonly permissionGranted = signal<boolean>(localStorage.getItem('rs_geo_granted') === '1');
  readonly lat = signal<number | null>(this.readNum('rs_last_lat'));
  readonly lng = signal<number | null>(this.readNum('rs_last_lng'));
  readonly placeName = signal<string>(localStorage.getItem('rs_last_place') || '');

  // Saved map camera across component navigation
  readonly mapCenter = signal<[number, number]>([
    this.readNum('rs_map_lat') ?? 33.6844,
    this.readNum('rs_map_lng') ?? 73.0479
  ]);
  readonly mapZoom = signal<number>(this.readNum('rs_map_zoom') ?? 13);

  private watchId: number | null = null;

  private readNum(key: string): number | null {
    const v = localStorage.getItem(key);
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  savePosition(lat: number, lng: number, place?: string): void {
    this.permissionGranted.set(true);
    this.lat.set(lat);
    this.lng.set(lng);
    localStorage.setItem('rs_geo_granted', '1');
    localStorage.setItem('rs_last_lat', String(lat));
    localStorage.setItem('rs_last_lng', String(lng));
    if (place) {
      this.placeName.set(place);
      localStorage.setItem('rs_last_place', place);
    }
  }

  saveMapView(lat: number, lng: number, zoom: number): void {
    this.mapCenter.set([lat, lng]);
    this.mapZoom.set(zoom);
    localStorage.setItem('rs_map_lat', String(lat));
    localStorage.setItem('rs_map_lng', String(lng));
    localStorage.setItem('rs_map_zoom', String(zoom));
  }

  ensureBackgroundTracking(onUpdate?: (lat: number, lng: number) => void): void {
    if (!navigator.geolocation) return;

    if (this.watchId != null) {
      const la = this.lat();
      const ln = this.lng();
      if (la != null && ln != null && onUpdate) onUpdate(la, ln);
      return;
    }

    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const la = +Number(pos.coords.latitude).toFixed(6);
        const ln = +Number(pos.coords.longitude).toFixed(6);
        this.savePosition(la, ln);
        if (onUpdate) onUpdate(la, ln);
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
    );
  }
}