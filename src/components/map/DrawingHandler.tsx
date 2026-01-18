/// <reference types="leaflet-draw" />

/**
 * Drawing Handler Component
 * 
 * Manages Leaflet.Draw handlers for creating features.
 * Handles the complete drawing lifecycle:
 * 1. Activating/deactivating draw handlers based on selected tool
 * 2. Processing completed drawings
 * 3. Converting to GeoJSON and validating with store
 * 4. Rendering features on the map
 */

import { useEffect, useRef, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet-draw';
import { useFeatureStore } from '@/store/featureStore';
import { circleToPolygon, latLngsToCoords } from '@/utils/spatialUtils';
import type { DrawingTool, FeatureType } from '@/types/geojson';
import type { Polygon, LineString } from 'geojson';
import { toast } from 'sonner';

interface DrawingHandlerProps {
  map: L.Map | null;
}

// Style configuration for different feature types
const featureStyles: Record<FeatureType, L.PathOptions> = {
  polygon: {
    color: 'hsl(211, 100%, 50%)',
    fillColor: 'hsl(211, 100%, 50%)',
    fillOpacity: 0.3,
    weight: 2,
  },
  rectangle: {
    color: 'hsl(142, 76%, 36%)',
    fillColor: 'hsl(142, 76%, 36%)',
    fillOpacity: 0.3,
    weight: 2,
  },
  circle: {
    color: 'hsl(280, 60%, 50%)',
    fillColor: 'hsl(280, 60%, 50%)',
    fillOpacity: 0.3,
    weight: 2,
  },
  linestring: {
    color: 'hsl(38, 92%, 50%)',
    weight: 3,
    opacity: 0.8,
  },
};

type DrawHandler = L.Draw.Polygon | L.Draw.Rectangle | L.Draw.Circle | L.Draw.Polyline;

export const DrawingHandler = ({ map }: DrawingHandlerProps) => {
  const { activeTool, setActiveTool, addFeature, features } = useFeatureStore();
  
  // Store active draw handler
  const activeHandler = useRef<DrawHandler | null>(null);
  
  // Store feature layers for rendering
  const featureLayersRef = useRef<L.FeatureGroup>(new L.FeatureGroup());
  const featureLayerMap = useRef<Map<string, L.Layer>>(new Map());

  // Add feature group to map
  useEffect(() => {
    if (!map) return;
    
    featureLayersRef.current.addTo(map);
    
    return () => {
      featureLayersRef.current.remove();
    };
  }, [map]);

  // Handle tool activation
  useEffect(() => {
    if (!map) return;

    // Disable any existing handler
    if (activeHandler.current) {
      activeHandler.current.disable();
      activeHandler.current = null;
    }

    if (!activeTool) return;

    // Create and enable the appropriate handler
    const shapeOptions = featureStyles[activeTool as FeatureType] || featureStyles.polygon;

    let handler: DrawHandler;

    switch (activeTool) {
      case 'polygon':
        handler = new L.Draw.Polygon(map as L.DrawMap, {
          shapeOptions,
          allowIntersection: false,
          showArea: true,
        });
        break;
      case 'rectangle':
        handler = new L.Draw.Rectangle(map as L.DrawMap, { shapeOptions });
        break;
      case 'circle':
        handler = new L.Draw.Circle(map as L.DrawMap, {
          shapeOptions: featureStyles.circle,
        });
        break;
      case 'linestring':
        handler = new L.Draw.Polyline(map as L.DrawMap, {
          shapeOptions: featureStyles.linestring,
        });
        break;
      default:
        return;
    }

    handler.enable();
    activeHandler.current = handler;

    toast.info(`Drawing ${activeTool}`, {
      description: 'Click on the map to start drawing. Double-click or click first point to finish.',
      duration: 3000,
    });

  }, [map, activeTool]);

  // Process completed drawings
  const handleDrawCreated = useCallback((e: L.LeafletEvent) => {
    const event = e as L.DrawEvents.Created;
    const layer = event.layer;
    const layerType = event.layerType;

    let geometry: Polygon | LineString;
    let shapeType: FeatureType;
    let extraProps: Record<string, unknown> = {};

    // Convert layer to GeoJSON geometry based on type
    if (layerType === 'circle') {
      // Convert circle to polygon approximation for storage
      const circleLayer = layer as L.Circle;
      const center = circleLayer.getLatLng();
      const radius = circleLayer.getRadius();
      const circlePolygon = circleToPolygon(
        [center.lng, center.lat],
        radius
      );
      geometry = circlePolygon.geometry;
      shapeType = 'circle';
      extraProps = {
        center: [center.lng, center.lat],
        radiusMeters: radius,
      };
    } else if (layerType === 'polygon' || layerType === 'rectangle') {
      const polygonLayer = layer as L.Polygon;
      const latLngs = polygonLayer.getLatLngs()[0] as L.LatLng[];
      const coords = latLngsToCoords(latLngs);
      geometry = {
        type: 'Polygon',
        coordinates: [coords],
      };
      shapeType = layerType === 'rectangle' ? 'rectangle' : 'polygon';
    } else if (layerType === 'polyline') {
      const polylineLayer = layer as L.Polyline;
      const latLngs = polylineLayer.getLatLngs() as L.LatLng[];
      geometry = {
        type: 'LineString',
        coordinates: latLngs.map(ll => [ll.lng, ll.lat]),
      };
      shapeType = 'linestring';
    } else {
      console.warn('Unknown layer type:', layerType);
      return;
    }

    // Add feature to store (validation happens inside)
    const result = addFeature({
      type: 'Feature',
      geometry,
      properties: {
        shapeType,
        ...extraProps,
      },
    });

    if (result.success) {
      toast.success(result.message, {
        duration: 2000,
      });
      // Deselect tool after successful creation
      setActiveTool(null);
    } else {
      toast.error('Cannot create feature', {
        description: result.message,
        duration: 4000,
      });
    }
  }, [addFeature, setActiveTool]);

  // Listen for draw events
  useEffect(() => {
    if (!map) return;

    map.on(L.Draw.Event.CREATED, handleDrawCreated);

    return () => {
      map.off(L.Draw.Event.CREATED, handleDrawCreated);
    };
  }, [map, handleDrawCreated]);

  // Sync features to map layers
  useEffect(() => {
    if (!map) return;

    // Get current feature IDs
    const currentIds = new Set(features.map(f => f.properties.id));
    
    // Remove layers for deleted features
    featureLayerMap.current.forEach((layer, id) => {
      if (!currentIds.has(id)) {
        featureLayersRef.current.removeLayer(layer);
        featureLayerMap.current.delete(id);
      }
    });

    // Add layers for new features
    features.forEach(feature => {
      if (featureLayerMap.current.has(feature.properties.id)) return;

      const style = featureStyles[feature.properties.shapeType];
      let layer: L.Layer;

      if (feature.geometry.type === 'Polygon') {
        // Convert GeoJSON coordinates to Leaflet format [lat, lng]
        const coords = feature.geometry.coordinates[0].map(
          coord => [coord[1], coord[0]] as L.LatLngExpression
        );
        layer = L.polygon(coords, style);
      } else if (feature.geometry.type === 'LineString') {
        const coords = feature.geometry.coordinates.map(
          coord => [coord[1], coord[0]] as L.LatLngExpression
        );
        layer = L.polyline(coords, style);
      } else {
        return;
      }

      // Add tooltip with feature name
      if (layer instanceof L.Path) {
        layer.bindTooltip(feature.properties.name, {
          permanent: false,
          direction: 'center',
          className: 'feature-tooltip',
        });
      }

      featureLayersRef.current.addLayer(layer);
      featureLayerMap.current.set(feature.properties.id, layer);
    });
  }, [map, features]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (activeHandler.current) {
        activeHandler.current.disable();
      }
    };
  }, []);

  return null;
};
