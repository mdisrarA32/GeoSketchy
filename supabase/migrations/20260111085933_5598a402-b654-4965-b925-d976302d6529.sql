-- Add helper function to get a single feature as GeoJSON
CREATE OR REPLACE FUNCTION public.get_feature_as_geojson(feature_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
    RETURN (
        SELECT jsonb_build_object(
            'type', 'Feature',
            'id', f.id,
            'geometry', ST_AsGeoJSON(f.geometry)::jsonb,
            'properties', f.properties || jsonb_build_object(
                'shapeType', f.type,
                'createdAt', f.created_at,
                'updatedAt', f.updated_at
            )
        )
        FROM public.features f
        WHERE f.id = feature_id
    );
END;
$$;

-- Add function for validating feature updates (excludes current feature from overlap check)
CREATE OR REPLACE FUNCTION public.validate_feature_update(
    feature_id UUID,
    new_geom geometry,
    feature_type feature_type
)
RETURNS TABLE(
    is_valid BOOLEAN,
    trimmed_geometry geometry,
    error_message TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    enclosure_check RECORD;
    trimmed_geom geometry;
    existing_union geometry;
BEGIN
    -- For linestrings, skip spatial validation
    IF feature_type = 'linestring' THEN
        RETURN QUERY SELECT true, new_geom, NULL::TEXT;
        RETURN;
    END IF;
    
    -- Check if new geometry fully contains any existing feature (excluding self)
    SELECT f.id, 'new_encloses_existing'::TEXT AS enclosure_type INTO enclosure_check
    FROM public.features f
    WHERE f.id != feature_id
      AND f.type != 'linestring'
      AND ST_Contains(new_geom, f.geometry)
      AND NOT ST_Equals(new_geom, f.geometry)
    LIMIT 1;
    
    IF enclosure_check IS NOT NULL THEN
        RETURN QUERY SELECT false, NULL::geometry,
            'Cannot update: feature would fully enclose an existing feature'::TEXT;
        RETURN;
    END IF;
    
    -- Check if any existing feature fully contains the new geometry (excluding self)
    SELECT f.id, 'existing_encloses_new'::TEXT AS enclosure_type INTO enclosure_check
    FROM public.features f
    WHERE f.id != feature_id
      AND f.type != 'linestring'
      AND ST_Contains(f.geometry, new_geom)
      AND NOT ST_Equals(new_geom, f.geometry)
    LIMIT 1;
    
    IF enclosure_check IS NOT NULL THEN
        RETURN QUERY SELECT false, NULL::geometry,
            'Cannot update: feature is fully enclosed by an existing feature'::TEXT;
        RETURN;
    END IF;
    
    -- Get union of all existing non-linestring features (excluding self)
    SELECT ST_Union(f.geometry)
    INTO existing_union
    FROM public.features f
    WHERE f.id != feature_id
      AND f.type != 'linestring';
    
    -- If no other features, return original
    IF existing_union IS NULL THEN
        RETURN QUERY SELECT true, new_geom, NULL::TEXT;
        RETURN;
    END IF;
    
    -- Trim the new geometry by removing overlapping parts
    trimmed_geom := ST_Difference(new_geom, existing_union);
    
    -- If result is empty or too small, return error
    IF trimmed_geom IS NULL OR ST_IsEmpty(trimmed_geom) OR ST_Area(trimmed_geom::geography) < 1 THEN
        RETURN QUERY SELECT false, NULL::geometry,
            'Cannot update: feature would be completely overlapped by existing features'::TEXT;
        RETURN;
    END IF;
    
    -- Ensure result is valid
    IF NOT ST_IsValid(trimmed_geom) THEN
        trimmed_geom := ST_MakeValid(trimmed_geom);
    END IF;
    
    RETURN QUERY SELECT true, trimmed_geom, NULL::TEXT;
END;
$$;