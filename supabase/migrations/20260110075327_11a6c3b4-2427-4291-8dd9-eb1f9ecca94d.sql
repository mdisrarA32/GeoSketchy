-- Enable PostGIS extension for geospatial operations
CREATE EXTENSION IF NOT EXISTS postgis;

-- Create enum for feature types
CREATE TYPE public.feature_type AS ENUM ('polygon', 'rectangle', 'circle', 'linestring');

-- Create features table with PostGIS geometry
CREATE TABLE public.features (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    type feature_type NOT NULL,
    geometry geometry(Geometry, 4326) NOT NULL,
    properties JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create GIST index for spatial queries (critical for performance)
CREATE INDEX idx_features_geometry_gist ON public.features USING GIST (geometry);

-- Create index on type for filtering
CREATE INDEX idx_features_type ON public.features (type);

-- Create shape_limits configuration table
CREATE TABLE public.shape_limits (
    type feature_type PRIMARY KEY,
    max_count INTEGER NOT NULL DEFAULT 10,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Insert default limits
INSERT INTO public.shape_limits (type, max_count) VALUES
    ('polygon', 10),
    ('rectangle', 5),
    ('circle', 5),
    ('linestring', 20);

-- Function to update updated_at timestamp
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger for features table
CREATE TRIGGER update_features_updated_at
    BEFORE UPDATE ON public.features
    FOR EACH ROW
    EXECUTE FUNCTION public.update_updated_at_column();

-- Trigger for shape_limits table
CREATE TRIGGER update_shape_limits_updated_at
    BEFORE UPDATE ON public.shape_limits
    FOR EACH ROW
    EXECUTE FUNCTION public.update_updated_at_column();

-- Enable RLS on features (allow public access for this demo)
ALTER TABLE public.features ENABLE ROW LEVEL SECURITY;

-- Allow anyone to read features
CREATE POLICY "Anyone can read features"
    ON public.features FOR SELECT
    USING (true);

-- Allow anyone to insert features
CREATE POLICY "Anyone can insert features"
    ON public.features FOR INSERT
    WITH CHECK (true);

-- Allow anyone to update features
CREATE POLICY "Anyone can update features"
    ON public.features FOR UPDATE
    USING (true);

-- Allow anyone to delete features
CREATE POLICY "Anyone can delete features"
    ON public.features FOR DELETE
    USING (true);

-- Enable RLS on shape_limits
ALTER TABLE public.shape_limits ENABLE ROW LEVEL SECURITY;

-- Allow anyone to read shape limits
CREATE POLICY "Anyone can read shape limits"
    ON public.shape_limits FOR SELECT
    USING (true);

/**
 * SPATIAL VALIDATION FUNCTIONS
 * These functions implement the core spatial rules for polygon overlap detection
 */

-- Function to check if a geometry fully contains another
-- Used to block creation when new polygon would enclose existing ones
CREATE OR REPLACE FUNCTION public.check_enclosure(new_geom geometry, feature_type feature_type)
RETURNS TABLE(enclosed_id UUID, enclosure_type TEXT) AS $$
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
$$ LANGUAGE plpgsql STABLE;

-- Function to trim overlapping geometry using ST_Difference
-- Returns the trimmed geometry or NULL if completely overlapped
CREATE OR REPLACE FUNCTION public.trim_overlapping_geometry(new_geom geometry, feature_type feature_type)
RETURNS geometry AS $$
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
$$ LANGUAGE plpgsql STABLE;

-- Function to validate feature creation against spatial rules
CREATE OR REPLACE FUNCTION public.validate_feature_creation(
    new_geom geometry,
    feature_type feature_type
)
RETURNS TABLE(
    is_valid BOOLEAN,
    trimmed_geometry geometry,
    error_message TEXT
) AS $$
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
$$ LANGUAGE plpgsql STABLE;

-- Function to convert all features to GeoJSON FeatureCollection
CREATE OR REPLACE FUNCTION public.export_features_as_geojson()
RETURNS JSONB AS $$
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
$$ LANGUAGE plpgsql STABLE;