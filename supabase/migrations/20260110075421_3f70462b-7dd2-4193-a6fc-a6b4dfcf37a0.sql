-- Fix function search_path security warnings

-- 1. Fix update_updated_at_column function
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER 
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

-- 2. Fix check_enclosure function
CREATE OR REPLACE FUNCTION public.check_enclosure(new_geom geometry, feature_type feature_type)
RETURNS TABLE(enclosed_id UUID, enclosure_type TEXT) 
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
    -- Skip check for linestrings (they can overlap freely)
    IF feature_type = 'linestring' THEN
        RETURN;
    END IF;
    
    -- Check if new geometry fully contains any existing feature
    RETURN QUERY
    SELECT f.id, 'new_encloses_existing'::TEXT
    FROM public.features f
    WHERE f.type != 'linestring'
      AND ST_Contains(new_geom, f.geometry)
      AND NOT ST_Equals(new_geom, f.geometry);
    
    -- Check if any existing feature fully contains the new geometry
    RETURN QUERY
    SELECT f.id, 'existing_encloses_new'::TEXT
    FROM public.features f
    WHERE f.type != 'linestring'
      AND ST_Contains(f.geometry, new_geom)
      AND NOT ST_Equals(new_geom, f.geometry);
END;
$$;

-- 3. Fix trim_overlapping_geometry function
CREATE OR REPLACE FUNCTION public.trim_overlapping_geometry(new_geom geometry, feature_type feature_type)
RETURNS geometry 
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    result_geom geometry;
    existing_union geometry;
BEGIN
    -- Skip trimming for linestrings
    IF feature_type = 'linestring' THEN
        RETURN new_geom;
    END IF;
    
    -- Get union of all existing non-linestring features
    SELECT ST_Union(f.geometry)
    INTO existing_union
    FROM public.features f
    WHERE f.type != 'linestring';
    
    -- If no existing features, return original
    IF existing_union IS NULL THEN
        RETURN new_geom;
    END IF;
    
    -- Trim the new geometry by removing overlapping parts
    result_geom := ST_Difference(new_geom, existing_union);
    
    -- If result is empty or too small, return NULL
    IF result_geom IS NULL OR ST_IsEmpty(result_geom) OR ST_Area(result_geom::geography) < 1 THEN
        RETURN NULL;
    END IF;
    
    -- Ensure result is valid
    IF NOT ST_IsValid(result_geom) THEN
        result_geom := ST_MakeValid(result_geom);
    END IF;
    
    RETURN result_geom;
END;
$$;

-- 4. Fix validate_feature_creation function
CREATE OR REPLACE FUNCTION public.validate_feature_creation(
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
    current_count INTEGER;
    max_allowed INTEGER;
BEGIN
    -- 1. Check shape limits
    SELECT sl.max_count INTO max_allowed
    FROM public.shape_limits sl
    WHERE sl.type = feature_type;
    
    SELECT COUNT(*) INTO current_count
    FROM public.features f
    WHERE f.type = feature_type;
    
    IF current_count >= COALESCE(max_allowed, 10) THEN
        RETURN QUERY SELECT false, NULL::geometry, 
            format('Maximum %s limit reached (%s/%s)', feature_type, current_count, max_allowed);
        RETURN;
    END IF;
    
    -- 2. For linestrings, skip spatial validation
    IF feature_type = 'linestring' THEN
        RETURN QUERY SELECT true, new_geom, NULL::TEXT;
        RETURN;
    END IF;
    
    -- 3. Check for enclosure (blocking condition)
    SELECT * INTO enclosure_check
    FROM public.check_enclosure(new_geom, feature_type)
    LIMIT 1;
    
    IF enclosure_check IS NOT NULL THEN
        IF enclosure_check.enclosure_type = 'new_encloses_existing' THEN
            RETURN QUERY SELECT false, NULL::geometry,
                'Cannot create: new feature would fully enclose an existing feature';
        ELSE
            RETURN QUERY SELECT false, NULL::geometry,
                'Cannot create: new feature is fully enclosed by an existing feature';
        END IF;
        RETURN;
    END IF;
    
    -- 4. Trim overlapping parts
    trimmed_geom := public.trim_overlapping_geometry(new_geom, feature_type);
    
    IF trimmed_geom IS NULL THEN
        RETURN QUERY SELECT false, NULL::geometry,
            'Cannot create: feature would be completely overlapped by existing features';
        RETURN;
    END IF;
    
    -- Return success with potentially trimmed geometry
    RETURN QUERY SELECT true, trimmed_geom, NULL::TEXT;
END;
$$;

-- 5. Fix export_features_as_geojson function
CREATE OR REPLACE FUNCTION public.export_features_as_geojson()
RETURNS JSONB 
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
    RETURN jsonb_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE(
            (SELECT jsonb_agg(
                jsonb_build_object(
                    'type', 'Feature',
                    'id', f.id,
                    'geometry', ST_AsGeoJSON(f.geometry)::jsonb,
                    'properties', f.properties || jsonb_build_object(
                        'shapeType', f.type,
                        'createdAt', f.created_at,
                        'updatedAt', f.updated_at
                    )
                )
            )
            FROM public.features f),
            '[]'::jsonb
        ),
        'metadata', jsonb_build_object(
            'exportedAt', now(),
            'featureCount', (SELECT COUNT(*) FROM public.features)
        )
    );
END;
$$;