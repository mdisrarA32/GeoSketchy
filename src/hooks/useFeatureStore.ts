/**
 * Legacy Feature Store Hook
 * 
 * This hook bridges the Zustand store with the component API.
 * Handles:
 * - Converting circle Point geometry to Polygon
 * - Proper geometry type handling for all feature types
 */

import { useFeatureStore as useZustandStore } from '@/store/featureStore';
import { circleToPolygon } from '@/utils/spatialUtils';
import type { FeatureType } from '@/types/geojson';
import type { Polygon, LineString, Point } from 'geojson';
import { toast } from 'sonner';

export function useFeatureStore() {
  const store = useZustandStore();
  
  return {
    features: store.features,
    
    /**
     * Add a feature to the store with proper geometry handling
     * 
     * For Circle:
     * - Input geometry is Point with center coordinates
     * - Radius is provided separately
     * - Converts to Polygon approximation for storage and overlap validation
     * 
     * For Polygon/Rectangle:
     * - Input geometry is already Polygon
     * - Validated against overlap rules (auto-trim or block)
     * 
     * For LineString:
     * - Input geometry is LineString
     * - No overlap validation (can cross anything)
     */
    addFeature: (type: FeatureType, geometry: any, radius?: number): boolean => {
      let finalGeometry: Polygon | LineString;
      let center: [number, number] | undefined;

      // Convert circle Point to Polygon for storage
      if (type === 'circle' && geometry.type === 'Point' && radius) {
        center = geometry.coordinates as [number, number];
        // Convert circle to 64-sided polygon approximation
        const circlePolygon = circleToPolygon(center, radius);
        finalGeometry = circlePolygon.geometry;
      } else if (geometry.type === 'Polygon') {
        // Polygon or Rectangle - use as-is
        finalGeometry = geometry as Polygon;
      } else if (geometry.type === 'LineString') {
        // LineString - use as-is (no overlap validation)
        finalGeometry = geometry as LineString;
      } else {
        console.error('Unsupported geometry type:', geometry.type);
        toast.error('Unsupported geometry type');
        return false;
      }

      // Call the store's addFeature with processed geometry
      const result = store.addFeature({
        type: 'Feature',
        geometry: finalGeometry,
        properties: {
          shapeType: type,
          radiusMeters: radius,
          center: center, // Store original center for circle rendering
        },
      });

      // Show appropriate toast message
      if (result.success) {
        toast.success(result.message);
      } else {
        toast.error(result.message);
      }

      return result.success;
    },
    
    removeFeature: (id: string) => store.removeFeature(id),
    clearAllFeatures: store.clearAllFeatures,
    exportToGeoJSON: store.exportToGeoJSON,
    downloadGeoJSON: store.downloadGeoJSON,
    undoLastPolygonal: store.undoLastPolygonal,
    canUndo: store.canUndo,
  };
}