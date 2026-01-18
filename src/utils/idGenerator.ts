/**
 * ID Generator Utility
 * 
 * Generates unique identifiers for features
 */

/**
 * Generate a unique ID with optional prefix
 * Uses timestamp + random string for uniqueness
 */
export const generateId = (prefix: string = 'feature'): string => {
  const timestamp = Date.now().toString(36);
  const randomPart = Math.random().toString(36).substring(2, 8);
  return `${prefix}_${timestamp}_${randomPart}`;
};

/**
 * Generate a human-readable feature name
 * @param type - The feature type
 * @param count - The count of this type (1-indexed)
 */
export const generateFeatureName = (
  type: 'polygon' | 'rectangle' | 'circle' | 'linestring',
  count: number
): string => {
  const typeNames: Record<string, string> = {
    polygon: 'Polygon',
    rectangle: 'Rectangle',
    circle: 'Circle',
    linestring: 'Line',
  };
  return `${typeNames[type] || 'Feature'} ${count}`;
};
