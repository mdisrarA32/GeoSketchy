/**
 * Map Container Component
 * 
 * Initializes and manages the Leaflet map instance.
 * Uses vanilla Leaflet for reliable rendering.
 * Handles map lifecycle and exposes map instance via callback.
 */

import { useEffect, useRef } from 'react';
import L from 'leaflet';

interface MapContainerProps {
  onMapReady: (map: L.Map) => void;
}

// Default map center (San Francisco)
const DEFAULT_CENTER: L.LatLngExpression = [37.7749, -122.4194];
const DEFAULT_ZOOM = 13;

export const MapContainer = ({ onMapReady }: MapContainerProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    // Initialize map with OpenStreetMap tiles
    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: true,
      attributionControl: true,
    });

    // Add OpenStreetMap tile layer
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    // Move zoom control to bottom-right
    map.zoomControl.setPosition('bottomright');

    mapRef.current = map;
    onMapReady(map);

    // Cleanup on unmount
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, [onMapReady]);

  return (
    <div 
      ref={containerRef} 
      className="absolute inset-0 z-0"
      style={{ cursor: 'crosshair' }}
    />
  );
};
