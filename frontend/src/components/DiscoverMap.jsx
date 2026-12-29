import { useEffect, useRef } from 'react';
import L from 'leaflet';

/**
 * Lightweight OpenStreetMap view built on Leaflet (no API key required).
 * Renders organization pins and the visitor's approximate position.
 */
export default function DiscoverMap({
  markers = [], userLocation = null, height = 420, selectedId = null, onSelect,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;
    const map = L.map(containerRef.current, {
      center: [19.076, 72.8777],
      zoom: 10,
      scrollWheelZoom: false,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const timer = setTimeout(() => map.invalidateSize(), 120);
    return () => {
      clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();

    const usable = markers.filter((item) => (
      item && Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng))
    ));
    const bounds = [];

    if (userLocation && Number.isFinite(Number(userLocation.lat)) && Number.isFinite(Number(userLocation.lng))) {
      const lat = Number(userLocation.lat);
      const lng = Number(userLocation.lng);
      L.circleMarker([lat, lng], {
        radius: 8,
        color: '#ffffff',
        weight: 3,
        fillColor: '#3779e0',
        fillOpacity: 1,
      }).addTo(layer).bindPopup('You are near here');
      bounds.push([lat, lng]);
    }

    for (const marker of usable) {
      const active = String(marker.id) === String(selectedId);
      const icon = L.divIcon({
        className: 'discover-pin-wrap',
        html: `<span class="discover-pin${active ? ' is-active' : ''}"><span></span></span>`,
        iconSize: [30, 38],
        iconAnchor: [15, 36],
        popupAnchor: [0, -32],
      });
      const point = L.marker([Number(marker.lat), Number(marker.lng)], { icon, title: marker.name });
      const popup = document.createElement('div');
      popup.className = 'discover-popup';
      const title = document.createElement('strong');
      title.textContent = marker.name;
      popup.appendChild(title);
      if (marker.subtitle) {
        const subtitle = document.createElement('span');
        subtitle.textContent = marker.subtitle;
        popup.appendChild(subtitle);
      }
      if (marker.meta) {
        const meta = document.createElement('small');
        meta.textContent = marker.meta;
        popup.appendChild(meta);
      }
      if (onSelect) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'text-btn';
        button.textContent = 'View details';
        button.addEventListener('click', () => onSelect(marker.id));
        popup.appendChild(button);
      }
      point.bindPopup(popup);
      point.addTo(layer);
      bounds.push([Number(marker.lat), Number(marker.lng)]);
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 13);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    }
  }, [markers, userLocation, selectedId, onSelect]);

  return (
    <div
      ref={containerRef}
      className="discover-map"
      style={{ height }}
      role="application"
      aria-label="Map of hospitals and clinics"
    />
  );
}
