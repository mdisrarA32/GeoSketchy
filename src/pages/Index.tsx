/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState, useCallback, useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet-draw";
import { DrawingToolbar } from "@/components/toolbar/DrawingToolbar";
import { FeatureList } from "@/components/sidebar/FeatureList";
import { useFeatureStore } from "@/hooks/useFeatureStore";
import type { FeatureType } from "@/types/geojson";

const LeafletDraw = (L as any).Draw;

const FEATURE_COLORS: Record<FeatureType, { color: string; fillColor: string }> = {
  polygon: { color: "#0077CC", fillColor: "#0096FF" },
  rectangle: { color: "#16A34A", fillColor: "#22C55E" },
  circle: { color: "#9333EA", fillColor: "#A855F7" },
  linestring: { color: "#F59E0B", fillColor: "transparent" },
};

const Index = () => {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const drawnItemsRef = useRef<L.FeatureGroup>(new L.FeatureGroup());
  const currentHandlerRef = useRef<any>(null);
  
  const [activeTool, setActiveTool] = useState<FeatureType | null>(null);
  const {
    features,
    addFeature,
    removeFeature,
    clearAllFeatures,
    downloadGeoJSON,
    undoLastPolygonal,
    canUndo,
  } = useFeatureStore();

  // Initialize map
  useEffect(() => {
    if (mapRef.current && !mapInstanceRef.current) {
      mapInstanceRef.current = L.map(mapRef.current).setView([40.7128, -74.006], 13);
      
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(mapInstanceRef.current);

      mapInstanceRef.current.addLayer(drawnItemsRef.current);

      /**
       * Handle draw:created event - fired when any drawing is completed
       * 
       * Drawing completion:
       * - Polygon: Double-click to complete
       * - Rectangle: Release mouse after dragging
       * - Circle: Release mouse after dragging
       * - LineString (polyline): Double-click to complete
       * 
       * This event handler:
       * 1. Extracts geometry from the Leaflet layer
       * 2. Converts to GeoJSON format
       * 3. Calls addFeature which handles overlap validation
       * 4. Only adds layer to map if validation passes
       */
      mapInstanceRef.current.on(LeafletDraw.Event.CREATED, (e: any) => {
        const layer = e.layer;
        let geometry: any;
        let radius: number | undefined;
        let type: FeatureType;

        console.log('[Draw] Created event fired:', e.layerType);

        if (e.layerType === "polygon") {
          // POLYGON: Completed via double-click
          // getLatLngs()[0] returns array of LatLng for the outer ring
          type = "polygon";
          const latlngs = layer.getLatLngs()[0];
          
          if (!latlngs || latlngs.length < 3) {
            console.error('[Draw] Polygon has insufficient points');
            return;
          }
          
          // Convert to GeoJSON coordinates [lng, lat] and close the ring
          const coordinates = [latlngs.map((ll: L.LatLng) => [ll.lng, ll.lat])];
          // Ensure polygon is closed (first point = last point)
          if (coordinates[0].length > 0) {
            const first = coordinates[0][0];
            const last = coordinates[0][coordinates[0].length - 1];
            if (first[0] !== last[0] || first[1] !== last[1]) {
              coordinates[0].push([...first]);
            }
          }
          geometry = { type: "Polygon", coordinates };
          console.log('[Draw] Polygon geometry created:', coordinates[0].length, 'points');
          
        } else if (e.layerType === "rectangle") {
          // RECTANGLE: Completed via mouse release
          type = "rectangle";
          const bounds = layer.getBounds();
          geometry = {
            type: "Polygon",
            coordinates: [[
              [bounds.getWest(), bounds.getSouth()],
              [bounds.getEast(), bounds.getSouth()],
              [bounds.getEast(), bounds.getNorth()],
              [bounds.getWest(), bounds.getNorth()],
              [bounds.getWest(), bounds.getSouth()], // Close the ring
            ]]
          };
          console.log('[Draw] Rectangle geometry created');
          
        } else if (e.layerType === "circle") {
          // CIRCLE: Completed via mouse release
          // Store as Point geometry; hook will convert to Polygon
          type = "circle";
          const center = layer.getLatLng();
          radius = layer.getRadius();
          geometry = { type: "Point", coordinates: [center.lng, center.lat] };
          console.log('[Draw] Circle geometry created, radius:', radius);
          
        } else if (e.layerType === "polyline") {
          // LINESTRING: Completed via double-click
          // No overlap validation - can cross any feature
          type = "linestring";
          const latlngs = layer.getLatLngs();
          
          if (!latlngs || latlngs.length < 2) {
            console.error('[Draw] LineString has insufficient points');
            return;
          }
          
          geometry = { 
            type: "LineString", 
            coordinates: latlngs.map((ll: L.LatLng) => [ll.lng, ll.lat]) 
          };
          console.log('[Draw] LineString geometry created:', latlngs.length, 'points');
          
        } else {
          console.warn('[Draw] Unknown layer type:', e.layerType);
          return;
        }

        // Apply styling based on feature type
        const colors = FEATURE_COLORS[type];
        if (type === 'linestring') {
          layer.setStyle({ color: colors.color, weight: 3 });
        } else {
          layer.setStyle({ 
            color: colors.color, 
            fillColor: colors.fillColor, 
            fillOpacity: 0.25,
            weight: 2 
          });
        }
        
        /**
         * Add feature to store - this handles:
         * - Shape limit validation
         * - Circle → Polygon conversion
         * - Overlap detection for polygonal features
         * - Auto-trimming for partial overlaps
         * - Blocking full enclosure
         * - LineStrings bypass overlap checks
         */
        const success = addFeature(type, geometry, radius);
        
        if (success) {
          // Only add layer to map if feature was accepted
          drawnItemsRef.current.addLayer(layer);
          console.log('[Draw] Feature added successfully:', type);
        } else {
          // Feature was rejected (overlap/enclosure/limit)
          console.log('[Draw] Feature rejected:', type);
        }
        
        // Deactivate drawing tool after completion
        setActiveTool(null);
      });
    }

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [addFeature]);

  // Handle drawing tools
  useEffect(() => {
    if (!mapInstanceRef.current) return;

    if (currentHandlerRef.current) {
      currentHandlerRef.current.disable();
      currentHandlerRef.current = null;
    }

    if (!activeTool) return;

    const polygonOptions = {
      shapeOptions: { color: "#0096FF", fillColor: "#0096FF", fillOpacity: 0.2, weight: 2 },
      showArea: false, // Disable to avoid leaflet-draw bug with readableArea
    };

    let handler: any;
    switch (activeTool) {
      case "polygon": handler = new LeafletDraw.Polygon(mapInstanceRef.current, polygonOptions); break;
      case "rectangle": handler = new LeafletDraw.Rectangle(mapInstanceRef.current, { ...polygonOptions, showArea: false }); break;
      case "circle": handler = new LeafletDraw.Circle(mapInstanceRef.current, { shapeOptions: { color: "#A855F7", fillColor: "#A855F7", fillOpacity: 0.2, weight: 2 }, showRadius: true }); break;
      case "linestring": handler = new LeafletDraw.Polyline(mapInstanceRef.current, { shapeOptions: { color: "#F59E0B", weight: 3 } }); break;
    }

    if (handler) {
      handler.enable();
      currentHandlerRef.current = handler;
    }
  }, [activeTool]);

  // Handle undo - remove layer from map
  const handleUndo = useCallback(() => {
    const undoneFeature = undoLastPolygonal();
    if (undoneFeature && drawnItemsRef.current) {
      // Find and remove the layer from the map
      drawnItemsRef.current.eachLayer((layer: any) => {
        // Match by checking if this layer corresponds to the undone feature
        const layerGeoJSON = layer.toGeoJSON?.();
        if (layerGeoJSON && JSON.stringify(layerGeoJSON.geometry) === JSON.stringify(undoneFeature.geometry)) {
          drawnItemsRef.current.removeLayer(layer);
        }
      });
    }
  }, [undoLastPolygonal]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      
      // Handle Ctrl+Z for undo
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (canUndo()) {
          handleUndo();
        }
        return;
      }
      
      switch (e.key.toLowerCase()) {
        case "escape": setActiveTool(null); break;
        case "p": setActiveTool("polygon"); break;
        case "r": setActiveTool("rectangle"); break;
        case "c": setActiveTool("circle"); break;
        case "l": setActiveTool("linestring"); break;
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleUndo, canUndo]);

  const handleClearAll = useCallback(() => {
    drawnItemsRef.current.clearLayers();
    clearAllFeatures();
  }, [clearAllFeatures]);

  return (
    <div className="fixed inset-0">
      <div ref={mapRef} className="w-full h-full" />
      <DrawingToolbar activeTool={activeTool} onToolSelect={setActiveTool} />
      <FeatureList features={features} onRemoveFeature={removeFeature} onClearAll={handleClearAll} onExport={downloadGeoJSON} />
      {activeTool && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[1000]">
          <div className="bg-toolbar text-toolbar-foreground px-4 py-2 rounded-full shadow-lg border border-toolbar-border text-sm">
            Drawing: <span className="font-semibold capitalize">{activeTool}</span>
            <span className="text-muted-foreground ml-2">• Press Esc to cancel</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default Index;
