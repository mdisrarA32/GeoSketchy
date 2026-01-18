/**
 * Type definitions for GeoJSON features and drawing tools
 */

import type { Polygon, LineString } from 'geojson';

// Supported feature types for drawing
export type FeatureType = 'polygon' | 'rectangle' | 'circle' | 'linestring';

// Drawing tool type (null means selection mode)
export type DrawingTool = FeatureType | null;

// Properties attached to drawn features
export interface DrawnFeatureProperties {
  id: string;
  name: string;
  shapeType: FeatureType;
  createdAt: string;
  center?: [number, number]; // For circles
  radiusMeters?: number; // For circles (in meters)
  [key: string]: unknown;
}

// Represents a drawn feature with GeoJSON structure
export interface DrawnFeature {
  type: 'Feature';
  geometry: Polygon | LineString;
  properties: DrawnFeatureProperties;
}

// GeoJSON Feature structure for export
export interface GeoJSONFeature {
  type: 'Feature';
  properties: {
    id: string;
    name: string;
    shapeType: FeatureType;
    createdAt: string;
    [key: string]: unknown;
  };
  geometry: Polygon | LineString;
}

// GeoJSON FeatureCollection for export
export interface GeoJSONExport {
  type: 'FeatureCollection';
  features: DrawnFeature[];
  metadata: {
    exportedAt: string;
    featureCount: number;
    application: string;
    version: string;
  };
}

// Overlap type classification for spatial validation
export type OverlapType = 'none' | 'partial' | 'encloses' | 'enclosed';

// Validation result for spatial operations
export interface OverlapValidationResult {
  isValid: boolean;
  overlapType: OverlapType;
  trimmedGeometry?: Polygon;
  errorMessage?: string;
  conflictingFeatureId?: string;
}
