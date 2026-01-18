/**
 * Spatial Utility Functions
 * 
 * This file contains all Turf.js-based spatial operations for:
 * - Converting circles to polygons
 * - Detecting overlaps between features
 * - Trimming overlapping polygons
 * - Validating spatial constraints
 */

import * as turf from '@turf/turf';
import type { Feature, Polygon, Position } from 'geojson';
import type { DrawnFeature, OverlapValidationResult } from '@/types/geojson';

/**
 * Convert a circle (center + radius) to a polygon approximation
 * Uses 64 segments for smooth visual representation
 * 
 * @param center - [lng, lat] center coordinates
 * @param radiusMeters - Radius in meters
 * @returns Polygon feature representing the circle
 */
export const circleToPolygon = (
  center: [number, number],
  radiusMeters: number
): Feature<Polygon> => {
  // Turf.circle creates a polygon approximation with specified number of steps
  // More steps = smoother circle, but more coordinates
  return turf.circle(center, radiusMeters / 1000, { 
    steps: 64, 
    units: 'kilometers' 
  });
};

/**
 * Convert Leaflet LatLng coordinates to GeoJSON [lng, lat] format
 * Note: Leaflet uses [lat, lng] but GeoJSON uses [lng, lat]
 */
export const latLngToCoords = (latLng: L.LatLng): [number, number] => {
  return [latLng.lng, latLng.lat];
};

/**
 * Convert Leaflet LatLng array to GeoJSON coordinates
 * Ensures the polygon is closed (first point = last point)
 */
export const latLngsToCoords = (latLngs: L.LatLng[]): Position[] => {
  const coords = latLngs.map((ll) => [ll.lng, ll.lat] as Position);
  // Ensure polygon is closed
  if (coords.length > 0 && 
      (coords[0][0] !== coords[coords.length - 1][0] || 
       coords[0][1] !== coords[coords.length - 1][1])) {
    coords.push([...coords[0]] as Position);
  }
  return coords;
};

/**
 * Check if one polygon completely contains another
 * Used to detect "enclosure" overlap type which should be blocked
 * 
 * @param container - The potentially containing polygon
 * @param contained - The potentially contained polygon
 * @returns true if container fully encloses contained
 */
export const isFullyEnclosed = (
  container: Feature<Polygon>,
  contained: Feature<Polygon>
): boolean => {
  try {
    // booleanContains returns true if the first geometry completely contains the second
    return turf.booleanContains(container, contained);
  } catch (error) {
    console.error('Error checking enclosure:', error);
    return false;
  }
};

/**
 * Check if two polygons overlap (intersect but don't just touch)
 */
export const doPolygonsOverlap = (
  poly1: Feature<Polygon>,
  poly2: Feature<Polygon>
): boolean => {
  try {
    // booleanOverlap checks if geometries share some but not all points
    // We also check intersects as a fallback for edge cases
    return turf.booleanOverlap(poly1, poly2) || 
           (turf.booleanIntersects(poly1, poly2) && 
            !turf.booleanDisjoint(poly1, poly2));
  } catch (error) {
    console.error('Error checking overlap:', error);
    return false;
  }
};

/**
 * Trim a new polygon to remove areas that overlap with existing polygons
 * Uses Turf.difference to subtract existing polygons from the new one
 * 
 * @param newPolygon - The new polygon being added
 * @param existingPolygon - An existing polygon to subtract
 * @returns The trimmed polygon, or null if completely consumed
 */
export const trimPolygon = (
  newPolygon: Feature<Polygon>,
  existingPolygon: Feature<Polygon>
): Feature<Polygon> | null => {
  try {
    // difference returns the part of poly1 that doesn't overlap with poly2
    const difference = turf.difference(
      turf.featureCollection([newPolygon, existingPolygon])
    );
    
    if (!difference) {
      // New polygon is completely inside existing polygon
      return null;
    }
    
    // If result is a MultiPolygon, take the largest piece
    if (difference.geometry.type === 'MultiPolygon') {
      let largestArea = 0;
      let largestPolygon: Feature<Polygon> | null = null;
      
      for (const coords of difference.geometry.coordinates) {
        const poly = turf.polygon(coords);
        const area = turf.area(poly);
        if (area > largestArea) {
          largestArea = area;
          largestPolygon = poly;
        }
      }
      
      return largestPolygon;
    }
    
    return difference as Feature<Polygon>;
  } catch (error) {
    console.error('Error trimming polygon:', error);
    return null;
  }
};

/**
 * Convert DrawnFeature to Turf Feature<Polygon> for spatial operations
 */
const toTurfPolygon = (feature: DrawnFeature): Feature<Polygon> | null => {
  if (feature.geometry.type !== 'Polygon') return null;
  return {
    type: 'Feature',
    geometry: feature.geometry as Polygon,
    properties: {},
  };
};

/**
 * Validate a new polygon against all existing polygons
 * Implements the spatial constraint logic:
 * 1. Line strings are always valid (excluded from overlap checks)
 * 2. If new polygon fully encloses an existing one → BLOCK
 * 3. If existing polygon fully encloses new one → BLOCK
 * 4. If partial overlap → TRIM the new polygon
 * 5. No overlap → VALID
 * 
 * @param newFeature - The new polygon feature to validate
 * @param existingFeatures - Array of existing features on the map
 * @returns Validation result with status and potentially trimmed geometry
 */
export const validateAndTrimPolygon = (
  newFeature: Feature<Polygon>,
  existingFeatures: DrawnFeature[]
): OverlapValidationResult => {
  // Filter to only polygon-type features (exclude line strings)
  const existingPolygons = existingFeatures
    .filter((f) => f.properties.shapeType !== 'linestring' && f.geometry.type === 'Polygon')
    .map((f) => toTurfPolygon(f))
    .filter((p): p is Feature<Polygon> => p !== null);

  if (existingPolygons.length === 0) {
    return { isValid: true, overlapType: 'none' };
  }

  let currentPolygon = newFeature;

  for (let i = 0; i < existingPolygons.length; i++) {
    const existing = existingPolygons[i];
    const existingFeature = existingFeatures.filter(
      (f) => f.properties.shapeType !== 'linestring' && f.geometry.type === 'Polygon'
    )[i];

    // Check if new polygon completely encloses an existing one
    // This should be blocked as it would "consume" the existing feature
    if (isFullyEnclosed(currentPolygon, existing)) {
      return {
        isValid: false,
        overlapType: 'encloses',
        errorMessage: `Cannot create: This shape would completely cover an existing ${existingFeature.properties.shapeType}`,
        conflictingFeatureId: existingFeature.properties.id,
      };
    }

    // Check if existing polygon completely encloses the new one
    // This should also be blocked as the new feature would be invisible
    if (isFullyEnclosed(existing, currentPolygon)) {
      return {
        isValid: false,
        overlapType: 'enclosed',
        errorMessage: `Cannot create: This shape is completely inside an existing ${existingFeature.properties.shapeType}`,
        conflictingFeatureId: existingFeature.properties.id,
      };
    }

    // Check for partial overlap
    if (doPolygonsOverlap(currentPolygon, existing)) {
      // Attempt to trim the new polygon
      const trimmed = trimPolygon(currentPolygon, existing);
      
      if (!trimmed) {
        // Trimming resulted in empty polygon
        return {
          isValid: false,
          overlapType: 'enclosed',
          errorMessage: 'Cannot create: Shape would be completely consumed by trimming',
          conflictingFeatureId: existingFeature.properties.id,
        };
      }
      
      // Update current polygon to the trimmed version for subsequent checks
      currentPolygon = trimmed;
    }
  }

  // Check if the final polygon has valid area (not too small after trimming)
  const finalArea = turf.area(currentPolygon);
  if (finalArea < 1) {
    // Less than 1 square meter - too small to be useful
    return {
      isValid: false,
      overlapType: 'partial',
      errorMessage: 'Shape too small after trimming overlapping areas',
    };
  }

  // Return valid result with potentially trimmed geometry
  const wasTrimmed = currentPolygon !== newFeature;
  return {
    isValid: true,
    overlapType: wasTrimmed ? 'partial' : 'none',
    trimmedGeometry: wasTrimmed ? currentPolygon.geometry : undefined,
  };
};

/**
 * Calculate the area of a polygon in square meters
 */
export const calculateArea = (polygon: Feature<Polygon>): number => {
  return turf.area(polygon);
};

/**
 * Format area for display (converts to appropriate units)
 */
export const formatArea = (areaInSquareMeters: number): string => {
  if (areaInSquareMeters >= 1000000) {
    return `${(areaInSquareMeters / 1000000).toFixed(2)} km²`;
  } else if (areaInSquareMeters >= 10000) {
    return `${(areaInSquareMeters / 10000).toFixed(2)} ha`;
  } else {
    return `${areaInSquareMeters.toFixed(0)} m²`;
  }
};

/**
 * Calculate the length of a line string in meters
 */
export const calculateLength = (coords: Position[]): number => {
  const line = turf.lineString(coords);
  return turf.length(line, { units: 'meters' });
};

/**
 * Format length for display
 */
export const formatLength = (lengthInMeters: number): string => {
  if (lengthInMeters >= 1000) {
    return `${(lengthInMeters / 1000).toFixed(2)} km`;
  } else {
    return `${lengthInMeters.toFixed(0)} m`;
  }
};
