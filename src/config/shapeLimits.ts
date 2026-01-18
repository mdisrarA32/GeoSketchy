/**
 * Shape Limits Configuration
 * 
 * This file contains all configurable limits for the map drawing application.
 * Modify these values to change the maximum number of each shape type allowed.
 */

export interface ShapeLimitsConfig {
  /** Maximum number of polygons allowed on the map */
  maxPolygons: number;
  /** Maximum number of rectangles allowed on the map */
  maxRectangles: number;
  /** Maximum number of circles allowed on the map */
  maxCircles: number;
  /** Maximum number of line strings allowed on the map */
  maxLineStrings: number;
}

/**
 * Default shape limits configuration
 * Adjust these values to set limits for each shape type
 */
export const SHAPE_LIMITS: ShapeLimitsConfig = {
  maxPolygons: 10,
  maxRectangles: 10,
  maxCircles: 10,
  maxLineStrings: 20,
};

/**
 * Get the limit for a specific feature type
 */
export const getShapeLimit = (type: 'polygon' | 'rectangle' | 'circle' | 'linestring'): number => {
  switch (type) {
    case 'polygon':
      return SHAPE_LIMITS.maxPolygons;
    case 'rectangle':
      return SHAPE_LIMITS.maxRectangles;
    case 'circle':
      return SHAPE_LIMITS.maxCircles;
    case 'linestring':
      return SHAPE_LIMITS.maxLineStrings;
    default:
      return 10;
  }
};

/**
 * Get human-readable name for shape type
 */
export const getShapeTypeName = (type: 'polygon' | 'rectangle' | 'circle' | 'linestring'): string => {
  const names: Record<string, string> = {
    polygon: 'Polygon',
    rectangle: 'Rectangle',
    circle: 'Circle',
    linestring: 'Line String',
  };
  return names[type] || type;
};
