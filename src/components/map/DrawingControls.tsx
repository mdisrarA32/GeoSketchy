/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef } from "react";
import { useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet-draw";
import type { FeatureType } from "@/types/geojson";

// Fix for Leaflet default marker icons
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png",
  iconUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png",
  shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png",
});

interface DrawingControlsProps {
  onFeatureCreated: (type: FeatureType, geometry: any, radius?: number) => boolean;
  activeTool: FeatureType | null;
  onToolDeactivate: () => void;
}

// Access leaflet-draw through the global L object
const LeafletDraw = (L as any).Draw;

export function DrawingControls({
  onFeatureCreated,
  activeTool,
  onToolDeactivate,
}: DrawingControlsProps) {
  const map = useMap();
  const drawnItemsRef = useRef<L.FeatureGroup>(new L.FeatureGroup());
  const currentHandlerRef = useRef<any>(null);

  useEffect(() => {
    map.addLayer(drawnItemsRef.current);
    return () => {
      map.removeLayer(drawnItemsRef.current);
    };
  }, [map]);

  useEffect(() => {
    // Disable any existing handler
    if (currentHandlerRef.current) {
      currentHandlerRef.current.disable();
      currentHandlerRef.current = null;
    }

    if (!activeTool) return;

    // Create the appropriate draw handler
    let handler: any = null;

    const drawOptions = {
      shapeOptions: {
        color: "#0096FF",
        fillColor: "#0096FF",
        fillOpacity: 0.2,
        weight: 2,
      },
    };

    switch (activeTool) {
      case "polygon":
        handler = new LeafletDraw.Polygon(map, drawOptions);
        break;
      case "rectangle":
        handler = new LeafletDraw.Rectangle(map, drawOptions);
        break;
      case "circle":
        handler = new LeafletDraw.Circle(map, {
          ...drawOptions,
          showRadius: true,
          metric: true,
        });
        break;
      case "linestring":
        handler = new LeafletDraw.Polyline(map, {
          shapeOptions: {
            color: "#F59E0B",
            weight: 3,
          },
        });
        break;
    }

    if (handler) {
      handler.enable();
      currentHandlerRef.current = handler;
    }

    return () => {
      if (handler) {
        handler.disable();
      }
    };
  }, [activeTool, map]);

  useEffect(() => {
    const handleCreated = (e: any) => {
      const layer = e.layer;
      let geometry: any;
      let radius: number | undefined;
      let type: FeatureType;

      if (e.layerType === "polygon") {
        type = "polygon";
        const latlngs = layer.getLatLngs()[0];
        const coordinates = [
          latlngs.map((ll: L.LatLng) => [ll.lng, ll.lat]),
        ];
        coordinates[0].push(coordinates[0][0]); // Close the polygon
        geometry = { type: "Polygon", coordinates };
      } else if (e.layerType === "rectangle") {
        type = "rectangle";
        const bounds = layer.getBounds();
        const coordinates = [
          [
            [bounds.getWest(), bounds.getSouth()],
            [bounds.getEast(), bounds.getSouth()],
            [bounds.getEast(), bounds.getNorth()],
            [bounds.getWest(), bounds.getNorth()],
            [bounds.getWest(), bounds.getSouth()],
          ],
        ];
        geometry = { type: "Polygon", coordinates };
      } else if (e.layerType === "circle") {
        type = "circle";
        const center = layer.getLatLng();
        radius = layer.getRadius();
        geometry = { type: "Point", coordinates: [center.lng, center.lat] };
      } else if (e.layerType === "polyline") {
        type = "linestring";
        const latlngs = layer.getLatLngs();
        const coordinates = latlngs.map((ll: L.LatLng) => [ll.lng, ll.lat]);
        geometry = { type: "LineString", coordinates };
      } else {
        return;
      }

      const success = onFeatureCreated(type, geometry, radius);

      if (success) {
        drawnItemsRef.current.addLayer(layer);
      }

      onToolDeactivate();
    };

    map.on(LeafletDraw.Event.CREATED, handleCreated);

    return () => {
      map.off(LeafletDraw.Event.CREATED, handleCreated);
    };
  }, [map, onFeatureCreated, onToolDeactivate]);

  return null;
}
