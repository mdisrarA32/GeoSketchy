/**
 * Feature Store
 * 
 * Centralized state management for drawn features using Zustand.
 * Handles:
 * - Adding features with validation
 * - Removing features
 * - Shape limits enforcement
 * - GeoJSON export
 */

import { create } from 'zustand';
import type { DrawnFeature, FeatureType, GeoJSONExport, DrawingTool, DrawnFeatureProperties } from '@/types/geojson';
import { SHAPE_LIMITS, getShapeLimit, getShapeTypeName } from '@/config/shapeLimits';
import { validateAndTrimPolygon } from '@/utils/spatialUtils';
import { generateId, generateFeatureName } from '@/utils/idGenerator';
import type { Polygon, LineString } from 'geojson';

interface FeatureStoreState {
  /** All drawn features on the map */
  features: DrawnFeature[];
  /** Currently selected drawing tool */
  activeTool: DrawingTool;
  /** Count of features by type (for naming) */
  featureCounts: Record<FeatureType, number>;
  /** History of polygonal features for undo (excludes linestrings) */
  undoStack: DrawnFeature[];
  
  // Actions
  setActiveTool: (tool: DrawingTool) => void;
  addFeature: (feature: { 
    type: 'Feature';
    geometry: Polygon | LineString;
    properties: Partial<DrawnFeatureProperties> & { shapeType: FeatureType }
  }) => { 
    success: boolean; 
    message: string; 
    feature?: DrawnFeature;
    wasTrimmed?: boolean;
  };
  removeFeature: (id: string) => void;
  clearAllFeatures: () => void;
  getFeaturesByType: (type: FeatureType) => DrawnFeature[];
  getFeatureCount: (type: FeatureType) => number;
  canAddFeature: (type: FeatureType) => { allowed: boolean; message?: string };
  exportToGeoJSON: () => GeoJSONExport;
  downloadGeoJSON: () => void;
  /** Undo the last polygonal feature (circle, polygon, rectangle) */
  undoLastPolygonal: () => DrawnFeature | null;
  /** Check if undo is available */
  canUndo: () => boolean;
}

export const useFeatureStore = create<FeatureStoreState>((set, get) => ({
  features: [],
  activeTool: null,
  featureCounts: {
    polygon: 0,
    rectangle: 0,
    circle: 0,
    linestring: 0,
  },
  undoStack: [],

  setActiveTool: (tool) => {
    set({ activeTool: tool });
  },

  addFeature: (partialFeature) => {
    const state = get();
    const { shapeType } = partialFeature.properties;
    
    // Check shape limits
    const canAdd = state.canAddFeature(shapeType);
    if (!canAdd.allowed) {
      return { success: false, message: canAdd.message! };
    }

    // For polygon-type features, validate spatial constraints
    let finalGeometry = partialFeature.geometry;
    let wasTrimmed = false;

    if (shapeType !== 'linestring' && partialFeature.geometry.type === 'Polygon') {
      const validationResult = validateAndTrimPolygon(
        { type: 'Feature', geometry: partialFeature.geometry as Polygon, properties: {} },
        state.features
      );

      if (!validationResult.isValid) {
        return { 
          success: false, 
          message: validationResult.errorMessage || 'Invalid shape placement' 
        };
      }

      // Use trimmed geometry if available
      if (validationResult.trimmedGeometry) {
        finalGeometry = validationResult.trimmedGeometry;
        wasTrimmed = true;
      }
    }

    // Generate feature properties
    const newCount = state.featureCounts[shapeType] + 1;
    const feature: DrawnFeature = {
      type: 'Feature',
      geometry: finalGeometry,
      properties: {
        id: generateId(shapeType),
        shapeType,
        name: generateFeatureName(shapeType, newCount),
        createdAt: new Date().toISOString(),
        ...partialFeature.properties,
      },
    };

    // Track polygonal features (not linestrings) in undo stack
    const isPolygonal = shapeType !== 'linestring';
    
    set((state) => ({
      features: [...state.features, feature],
      featureCounts: {
        ...state.featureCounts,
        [shapeType]: newCount,
      },
      undoStack: isPolygonal ? [...state.undoStack, feature] : state.undoStack,
    }));

    const message = wasTrimmed 
      ? `${getShapeTypeName(shapeType)} added (trimmed to avoid overlap)`
      : `${getShapeTypeName(shapeType)} added successfully`;

    return { success: true, message, feature, wasTrimmed };
  },

  removeFeature: (id) => {
    set((state) => ({
      features: state.features.filter((f) => f.properties.id !== id),
    }));
  },

  clearAllFeatures: () => {
    set({
      features: [],
      featureCounts: {
        polygon: 0,
        rectangle: 0,
        circle: 0,
        linestring: 0,
      },
      undoStack: [],
    });
  },

  getFeaturesByType: (type) => {
    return get().features.filter((f) => f.properties.shapeType === type);
  },

  getFeatureCount: (type) => {
    return get().features.filter((f) => f.properties.shapeType === type).length;
  },

  canAddFeature: (type) => {
    const count = get().getFeatureCount(type);
    const limit = getShapeLimit(type);
    
    if (count >= limit) {
      return {
        allowed: false,
        message: `Maximum ${limit} ${getShapeTypeName(type).toLowerCase()}s allowed`,
      };
    }
    
    return { allowed: true };
  },

  exportToGeoJSON: (): GeoJSONExport => {
    const features = get().features;
    return {
      type: 'FeatureCollection',
      features,
      metadata: {
        exportedAt: new Date().toISOString(),
        featureCount: features.length,
        application: 'GeoCanvas',
        version: '1.0.0',
      },
    };
  },

  downloadGeoJSON: () => {
    const geoJSON = get().exportToGeoJSON();
    const blob = new Blob([JSON.stringify(geoJSON, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `geocanvas-export-${Date.now()}.geojson`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },

  undoLastPolygonal: () => {
    const state = get();
    const { undoStack } = state;
    
    if (undoStack.length === 0) {
      return null;
    }
    
    // Get the last polygonal feature
    const lastFeature = undoStack[undoStack.length - 1];
    const featureId = lastFeature.properties.id;
    const shapeType = lastFeature.properties.shapeType;
    
    // Remove from features and undo stack
    set((state) => ({
      features: state.features.filter((f) => f.properties.id !== featureId),
      undoStack: state.undoStack.slice(0, -1),
    }));
    
    return lastFeature;
  },

  canUndo: () => {
    return get().undoStack.length > 0;
  },
}));
