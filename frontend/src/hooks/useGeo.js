import { useCallback, useState } from 'react';

const KEY = 'smartclinic.location';

export function readSavedLocation() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Number.isFinite(parsed?.lat) && Number.isFinite(parsed?.lng)) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function saveLocation(location) {
  try {
    if (location) localStorage.setItem(KEY, JSON.stringify(location));
    else localStorage.removeItem(KEY);
  } catch { /* storage may be disabled */ }
}

/**
 * Resolves the browser's current position. Rejects with a friendly message when
 * the browser has no geolocation support, permission is denied or the request times out.
 */
export function requestGeolocation({ timeout = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('This browser does not support location sharing. Search by city instead.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        lat: Number(position.coords.latitude.toFixed(6)),
        lng: Number(position.coords.longitude.toFixed(6)),
        accuracy: Math.round(position.coords.accuracy || 0),
      }),
      (error) => {
        const messages = {
          1: 'Location permission was denied. Allow location access or search by city instead.',
          2: 'Your location is unavailable right now. Try again or search by city.',
          3: 'Finding your location took too long. Try again or search by city.',
        };
        reject(new Error(messages[error?.code] || 'Could not detect your location. Search by city instead.'));
      },
      { enableHighAccuracy: false, timeout, maximumAge: 5 * 60 * 1000 },
    );
  });
}

/** Stored coordinates (persisted across visits) plus helpers to update them. */
export function useSavedLocation() {
  const [location, setLocation] = useState(() => readSavedLocation());
  const update = useCallback((next) => {
    setLocation(next || null);
    saveLocation(next || null);
  }, []);
  return [location, update];
}
