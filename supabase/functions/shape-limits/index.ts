/**
 * Shape Limits API Edge Function
 * 
 * Manages configurable limits for each shape type.
 * - GET /shape-limits → Get all shape limits
 * - PUT /shape-limits/:type → Update limit for a shape type
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
}

type FeatureType = 'polygon' | 'rectangle' | 'circle' | 'linestring'

function getSupabaseClient() {
  return createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  )
}

function parseFeatureType(url: URL): FeatureType | null {
  const pathParts = url.pathname.split('/').filter(Boolean)
  if (pathParts.length >= 2 && pathParts[0] === 'shape-limits') {
    const type = pathParts[1] as FeatureType
    if (['polygon', 'rectangle', 'circle', 'linestring'].includes(type)) {
      return type
    }
  }
  return null
}

/**
 * GET /shape-limits - Get all shape limits with current counts
 */
async function getShapeLimits(supabase: ReturnType<typeof getSupabaseClient>) {
  // Get limits
  const { data: limits, error: limitsError } = await supabase
    .from('shape_limits')
    .select('type, max_count, updated_at')

  if (limitsError) {
    return new Response(
      JSON.stringify({ error: 'Failed to fetch limits', details: limitsError.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  // Get current counts for each type
  const { data: features } = await supabase
    .from('features')
    .select('type')

  const counts: Record<string, number> = {
    polygon: 0,
    rectangle: 0,
    circle: 0,
    linestring: 0
  }

  features?.forEach(f => {
    if (counts[f.type] !== undefined) {
      counts[f.type]++
    }
  })

  // Combine limits with counts
  const result = limits?.map(l => ({
    type: l.type,
    maxCount: l.max_count,
    currentCount: counts[l.type] || 0,
    remaining: l.max_count - (counts[l.type] || 0),
    updatedAt: l.updated_at
  }))

  return new Response(
    JSON.stringify({ limits: result }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

/**
 * PUT /shape-limits/:type - Update limit for a specific shape type
 */
async function updateShapeLimit(
  supabase: ReturnType<typeof getSupabaseClient>, 
  type: FeatureType, 
  body: { maxCount: number }
) {
  // Validate maxCount
  if (typeof body.maxCount !== 'number' || body.maxCount < 0 || body.maxCount > 1000) {
    return new Response(
      JSON.stringify({ error: 'maxCount must be a number between 0 and 1000' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  const { data, error } = await supabase
    .from('shape_limits')
    .update({ max_count: body.maxCount })
    .eq('type', type)
    .select()
    .single()

  if (error) {
    return new Response(
      JSON.stringify({ error: 'Failed to update limit', details: error.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  return new Response(
    JSON.stringify({ 
      success: true, 
      message: `${type} limit updated to ${body.maxCount}`,
      limit: data 
    }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const supabase = getSupabaseClient()
    const url = new URL(req.url)
    const featureType = parseFeatureType(url)

    switch (req.method) {
      case 'GET':
        return await getShapeLimits(supabase)

      case 'PUT':
        if (!featureType) {
          return new Response(
            JSON.stringify({ error: 'Valid feature type required (polygon, rectangle, circle, linestring)' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          )
        }
        const body = await req.json()
        return await updateShapeLimit(supabase, featureType, body)

      default:
        return new Response(
          JSON.stringify({ error: 'Method not allowed' }),
          { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
    }
  } catch (error) {
    console.error('Error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', details: (error as Error).message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})