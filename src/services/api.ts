/**
 * API Service
 * 
 * Centralized API client for communicating with backend Edge Functions.
 * Handles all CRUD operations for geospatial features.
 */

import { supabase } from '@/integrations/supabase/client'
import type { FeatureType, GeoJSONExport } from '@/types/geojson'
import type { Polygon, LineString, Point, MultiPolygon, MultiLineString, MultiPoint, GeometryCollection } from 'geojson'

// GeoJSON geometry union type
type Geometry = Polygon | LineString | Point | MultiPolygon | MultiLineString | MultiPoint | GeometryCollection

// Types for API responses
export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
  message?: string
}

export interface CreateFeatureResponse {
  success: boolean
  message: string
  feature: BackendFeature
  wasTrimmed: boolean
}

export interface BackendFeature {
  id: string
  type: FeatureType
  geometry: Geometry
  properties: Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface ShapeLimitInfo {
  type: FeatureType
  maxCount: number
  currentCount: number
  remaining: number
  updatedAt: string
}

export interface FeaturesListResponse {
  features: BackendFeature[]
  count: number
  limits: Record<FeatureType, number>
}

/**
 * Get the Edge Functions base URL
 */
const getEdgeFunctionUrl = (functionName: string) => {
  const projectUrl = import.meta.env.VITE_SUPABASE_URL
  return `${projectUrl}/functions/v1/${functionName}`
}

/**
 * Get authorization headers for Edge Function calls
 */
const getHeaders = async () => {
  const { data: { session } } = await supabase.auth.getSession()
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${session?.access_token || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
    'apikey': import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  }
}

/**
 * Create a new feature
 * Validates spatial constraints on the backend
 */
export async function createFeature(
  type: FeatureType,
  geometry: Geometry,
  properties?: Record<string, unknown>
): Promise<CreateFeatureResponse> {
  const response = await fetch(getEdgeFunctionUrl('features'), {
    method: 'POST',
    headers: await getHeaders(),
    body: JSON.stringify({ type, geometry, properties }),
  })

  const data = await response.json()

  if (!response.ok) {
    throw new Error(data.error || 'Failed to create feature')
  }

  return data
}

/**
 * Get all features
 */
export async function listFeatures(): Promise<FeaturesListResponse> {
  const response = await fetch(getEdgeFunctionUrl('features'), {
    method: 'GET',
    headers: await getHeaders(),
  })

  const data = await response.json()

  if (!response.ok) {
    throw new Error(data.error || 'Failed to fetch features')
  }

  return data
}

/**
 * Get a single feature by ID
 */
export async function getFeature(id: string): Promise<BackendFeature> {
  const response = await fetch(`${getEdgeFunctionUrl('features')}/${id}`, {
    method: 'GET',
    headers: await getHeaders(),
  })

  const data = await response.json()

  if (!response.ok) {
    throw new Error(data.error || 'Feature not found')
  }

  return data
}

/**
 * Update a feature
 */
export async function updateFeature(
  id: string,
  updates: Partial<{
    type: FeatureType
    geometry: Geometry
    properties: Record<string, unknown>
  }>
): Promise<{ success: boolean; feature: BackendFeature }> {
  const response = await fetch(`${getEdgeFunctionUrl('features')}/${id}`, {
    method: 'PUT',
    headers: await getHeaders(),
    body: JSON.stringify(updates),
  })

  const data = await response.json()

  if (!response.ok) {
    throw new Error(data.error || 'Failed to update feature')
  }

  return data
}

/**
 * Delete a feature
 */
export async function deleteFeature(id: string): Promise<{ success: boolean; message: string }> {
  const response = await fetch(`${getEdgeFunctionUrl('features')}/${id}`, {
    method: 'DELETE',
    headers: await getHeaders(),
  })

  const data = await response.json()

  if (!response.ok) {
    throw new Error(data.error || 'Failed to delete feature')
  }

  return data
}

/**
 * Export all features as GeoJSON
 */
export async function exportFeaturesAsGeoJSON(): Promise<GeoJSONExport> {
  const response = await fetch(`${getEdgeFunctionUrl('features')}/export/geojson`, {
    method: 'GET',
    headers: await getHeaders(),
  })

  const data = await response.json()

  if (!response.ok) {
    throw new Error(data.error || 'Failed to export features')
  }

  return data
}

/**
 * Download GeoJSON export as file
 */
export async function downloadGeoJSON(): Promise<void> {
  const geoJSON = await exportFeaturesAsGeoJSON()
  const blob = new Blob([JSON.stringify(geoJSON, null, 2)], {
    type: 'application/geo+json',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `features-export-${Date.now()}.geojson`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

/**
 * Get all shape limits
 */
export async function getShapeLimits(): Promise<{ limits: ShapeLimitInfo[] }> {
  const response = await fetch(getEdgeFunctionUrl('shape-limits'), {
    method: 'GET',
    headers: await getHeaders(),
  })

  const data = await response.json()

  if (!response.ok) {
    throw new Error(data.error || 'Failed to fetch shape limits')
  }

  return data
}

/**
 * Update a shape limit
 */
export async function updateShapeLimit(
  type: FeatureType,
  maxCount: number
): Promise<{ success: boolean; message: string }> {
  const response = await fetch(`${getEdgeFunctionUrl('shape-limits')}/${type}`, {
    method: 'PUT',
    headers: await getHeaders(),
    body: JSON.stringify({ maxCount }),
  })

  const data = await response.json()

  if (!response.ok) {
    throw new Error(data.error || 'Failed to update shape limit')
  }

  return data
}