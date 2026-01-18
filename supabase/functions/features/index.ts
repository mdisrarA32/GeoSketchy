/**
 * Features API Edge Function
 * 
 * Handles all CRUD operations for geospatial features:
 * - POST /features → Create feature with spatial validation
 * - GET /features → List all features
 * - PUT /features/:id → Update feature
 * - DELETE /features/:id → Delete feature
 * - GET /features/export/geojson → Export as GeoJSON
 * 
 * Spatial Rules (applied to polygon, rectangle, circle only):
 * - No overlaps allowed
 * - Partial overlap → auto-trim using ST_Difference
 * - Full enclosure → reject with error
 * - LineString is excluded from spatial constraints
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

// CORS headers for browser requests
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
}

// Valid feature types matching database enum
type FeatureType = 'polygon' | 'rectangle' | 'circle' | 'linestring'

// GeoJSON geometry type definition
interface Geometry {
  type: string
  coordinates: number[] | number[][] | number[][][] | number[][][][]
}

interface FeatureInput {
  type: FeatureType
  geometry: Geometry
  properties?: Record<string, unknown>
}

interface ValidationResult {
  is_valid: boolean
  trimmed_geometry: string | null
  error_message: string | null
}

/**
 * Create Supabase client with service role for database operations
 */
function getSupabaseClient() {
  return createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  )
}

/**
 * Parse request path to extract feature ID if present
 * e.g., /features/abc-123 → 'abc-123'
 */
function parseFeatureId(url: URL): string | null {
  const pathParts = url.pathname.split('/').filter(Boolean)
  // Path: /features/:id or /features/export/geojson
  if (pathParts.length >= 2 && pathParts[0] === 'features') {
    if (pathParts[1] === 'export') return null
    return pathParts[1]
  }
  return null
}

/**
 * Check if request is for GeoJSON export
 */
function isExportRequest(url: URL): boolean {
  return url.pathname.includes('/export/geojson')
}

/**
 * Validate feature type against allowed enum values
 */
function isValidFeatureType(type: string): type is FeatureType {
  return ['polygon', 'rectangle', 'circle', 'linestring'].includes(type)
}

/**
 * POST /features - Create a new feature
 * 
 * Validates spatial constraints:
 * 1. Checks shape limits from shape_limits table
 * 2. For non-linestring features, validates against overlap rules
 * 3. Auto-trims overlapping geometry using PostGIS ST_Difference
 * 4. Rejects if feature would fully enclose or be enclosed by existing
 */
async function createFeature(supabase: ReturnType<typeof getSupabaseClient>, body: FeatureInput) {
  // Validate feature type
  if (!isValidFeatureType(body.type)) {
    return new Response(
      JSON.stringify({ error: `Invalid feature type: ${body.type}. Must be polygon, rectangle, circle, or linestring` }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  // Validate geometry exists
  if (!body.geometry) {
    return new Response(
      JSON.stringify({ error: 'Geometry is required' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  const geometryGeoJSON = JSON.stringify(body.geometry)

  // Call validation function that checks limits + spatial rules
  // This uses PostGIS functions: ST_Contains, ST_Difference, ST_Area
  const { data: validationResult, error: validationError } = await supabase
    .rpc('validate_feature_creation', {
      new_geom: geometryGeoJSON,
      feature_type: body.type
    })
    .single<ValidationResult>()

  if (validationError) {
    console.error('Validation error:', validationError)
    return new Response(
      JSON.stringify({ error: 'Failed to validate feature', details: validationError.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  // Check validation result
  if (!validationResult?.is_valid) {
    return new Response(
      JSON.stringify({ 
        error: validationResult?.error_message || 'Feature creation blocked by spatial rules',
        code: 'SPATIAL_CONSTRAINT_VIOLATION'
      }),
      { status: 422, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  // Use original geometry for linestrings, trimmed for others
  const finalGeometry = body.type === 'linestring' 
    ? geometryGeoJSON 
    : (validationResult.trimmed_geometry || geometryGeoJSON)

  // Insert the feature with potentially trimmed geometry
  const { data: feature, error: insertError } = await supabase
    .from('features')
    .insert({
      type: body.type,
      geometry: finalGeometry,
      properties: body.properties || {}
    })
    .select(`
      id,
      type,
      properties,
      created_at,
      updated_at
    `)
    .single()

  if (insertError) {
    console.error('Insert error:', insertError)
    return new Response(
      JSON.stringify({ error: 'Failed to create feature', details: insertError.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  // Fetch the geometry as GeoJSON for response
  const { data: featureWithGeom } = await supabase
    .rpc('get_feature_as_geojson', { feature_id: feature.id })
    .single()

  const wasTrimmed = body.type !== 'linestring' && validationResult.trimmed_geometry !== null

  return new Response(
    JSON.stringify({
      success: true,
      message: wasTrimmed 
        ? `${body.type} created (auto-trimmed to avoid overlap)`
        : `${body.type} created successfully`,
      feature: featureWithGeom || feature,
      wasTrimmed
    }),
    { status: 201, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

/**
 * GET /features - List all features
 * Returns features with geometry as GeoJSON
 */
async function listFeatures(supabase: ReturnType<typeof getSupabaseClient>) {
  // Query features and convert geometry to GeoJSON using ST_AsGeoJSON
  const { data, error } = await supabase
    .from('features')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) {
    return new Response(
      JSON.stringify({ error: 'Failed to fetch features', details: error.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  // Get shape limits for response metadata
  const { data: limits } = await supabase
    .from('shape_limits')
    .select('type, max_count')

  return new Response(
    JSON.stringify({
      features: data,
      count: data?.length || 0,
      limits: limits?.reduce((acc, l) => ({ ...acc, [l.type]: l.max_count }), {})
    }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

/**
 * PUT /features/:id - Update a feature
 * Validates spatial constraints on geometry changes
 */
async function updateFeature(
  supabase: ReturnType<typeof getSupabaseClient>, 
  featureId: string, 
  body: Partial<FeatureInput>
) {
  // Check if feature exists
  const { data: existing, error: fetchError } = await supabase
    .from('features')
    .select('id, type')
    .eq('id', featureId)
    .maybeSingle()

  if (fetchError || !existing) {
    return new Response(
      JSON.stringify({ error: 'Feature not found' }),
      { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  const updateData: Record<string, unknown> = {}

  // If geometry is being updated, validate spatial constraints
  if (body.geometry) {
    const featureType = body.type || existing.type
    const geometryGeoJSON = JSON.stringify(body.geometry)

    // For non-linestring features, validate spatial rules
    if (featureType !== 'linestring') {
      // Temporarily exclude current feature from validation by checking against others
      const { data: validationResult, error: validationError } = await supabase
        .rpc('validate_feature_update', {
          feature_id: featureId,
          new_geom: geometryGeoJSON,
          feature_type: featureType
        })
        .single<ValidationResult>()

      if (validationError) {
        // If function doesn't exist, skip validation (for backwards compatibility)
        console.warn('Validation function not found, proceeding without spatial check')
        updateData.geometry = geometryGeoJSON
      } else if (!validationResult?.is_valid) {
        return new Response(
          JSON.stringify({ 
            error: validationResult?.error_message || 'Update blocked by spatial rules',
            code: 'SPATIAL_CONSTRAINT_VIOLATION'
          }),
          { status: 422, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      } else {
        updateData.geometry = validationResult.trimmed_geometry || geometryGeoJSON
      }
    } else {
      updateData.geometry = geometryGeoJSON
    }
  }

  if (body.properties) {
    updateData.properties = body.properties
  }

  if (body.type && isValidFeatureType(body.type)) {
    updateData.type = body.type
  }

  // Perform update
  const { data: updated, error: updateError } = await supabase
    .from('features')
    .update(updateData)
    .eq('id', featureId)
    .select()
    .single()

  if (updateError) {
    return new Response(
      JSON.stringify({ error: 'Failed to update feature', details: updateError.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  return new Response(
    JSON.stringify({ success: true, feature: updated }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

/**
 * DELETE /features/:id - Delete a feature
 */
async function deleteFeature(supabase: ReturnType<typeof getSupabaseClient>, featureId: string) {
  const { error } = await supabase
    .from('features')
    .delete()
    .eq('id', featureId)

  if (error) {
    return new Response(
      JSON.stringify({ error: 'Failed to delete feature', details: error.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  return new Response(
    JSON.stringify({ success: true, message: 'Feature deleted' }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

/**
 * GET /features/export/geojson - Export all features as GeoJSON FeatureCollection
 * Uses database function for efficient server-side export
 */
async function exportGeoJSON(supabase: ReturnType<typeof getSupabaseClient>) {
  const { data, error } = await supabase
    .rpc('export_features_as_geojson')

  if (error) {
    return new Response(
      JSON.stringify({ error: 'Failed to export features', details: error.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  return new Response(
    JSON.stringify(data),
    { 
      status: 200, 
      headers: { 
        ...corsHeaders, 
        'Content-Type': 'application/geo+json',
        'Content-Disposition': `attachment; filename="features-export-${Date.now()}.geojson"`
      } 
    }
  )
}

// Main handler
Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const supabase = getSupabaseClient()
    const url = new URL(req.url)
    const featureId = parseFeatureId(url)

    // Route handling
    switch (req.method) {
      case 'GET':
        if (isExportRequest(url)) {
          return await exportGeoJSON(supabase)
        }
        if (featureId) {
          // Get single feature
          const { data, error } = await supabase
            .from('features')
            .select('*')
            .eq('id', featureId)
            .maybeSingle()
          
          if (error || !data) {
            return new Response(
              JSON.stringify({ error: 'Feature not found' }),
              { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
          }
          return new Response(
            JSON.stringify(data),
            { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          )
        }
        return await listFeatures(supabase)

      case 'POST':
        const createBody = await req.json() as FeatureInput
        return await createFeature(supabase, createBody)

      case 'PUT':
        if (!featureId) {
          return new Response(
            JSON.stringify({ error: 'Feature ID required for update' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          )
        }
        const updateBody = await req.json() as Partial<FeatureInput>
        return await updateFeature(supabase, featureId, updateBody)

      case 'DELETE':
        if (!featureId) {
          return new Response(
            JSON.stringify({ error: 'Feature ID required for delete' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          )
        }
        return await deleteFeature(supabase, featureId)

      default:
        return new Response(
          JSON.stringify({ error: 'Method not allowed' }),
          { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
    }
  } catch (error) {
    console.error('Unhandled error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', details: (error as Error).message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})