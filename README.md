# GeoCanvas - Map Drawing Application

A production-ready web application for drawing and managing geospatial features on OpenStreetMap tiles with advanced spatial constraints and backend persistence.

## Features

### 🗺️ Map Rendering
- OpenStreetMap free tiles via Leaflet
- Smooth zoom and pan navigation
- Responsive design for all screen sizes

### ✏️ Drawing Tools
- **Polygon**: Freeform multi-point shapes
- **Rectangle**: Quick rectangular areas
- **Circle**: Radius-based circular regions
- **Line String**: Connected line segments

### 🔒 Spatial Constraints
Non-overlapping geometry enforcement for Polygon, Rectangle, and Circle:

| Scenario | Behavior |
|----------|----------|
| Partial overlap | Auto-trim using PostGIS `ST_Difference` |
| New fully encloses existing | **Blocked** with error message |
| Existing fully encloses new | **Blocked** with error message |
| Line String overlap | ✅ Allowed (exempt from constraints) |

### 📤 Export
- One-click GeoJSON export
- Includes geometry + properties (shape type, ID, timestamps)
- Server-side export via PostGIS `ST_AsGeoJSON`

### ⚙️ Dynamic Limits
Configurable via database (no code changes required):

| Shape Type | Default Limit |
|------------|---------------|
| Polygon | 10 |
| Rectangle | 5 |
| Circle | 5 |
| Line String | 20 |

## Tech Stack

### Frontend
- **React 18** + **TypeScript**
- **Vite** for fast development
- **Leaflet** + **Leaflet.Draw** for map rendering
- **Zustand** for state management
- **Turf.js** for client-side spatial operations
- **Tailwind CSS** + **shadcn/ui** for styling

### Backend (Lovable Cloud)
- **PostgreSQL** + **PostGIS** for geospatial storage
- **Edge Functions** for REST API
- **RLS Policies** for access control

## API Endpoints

### Features API (`/functions/v1/features`)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/features` | Create feature (with spatial validation) |
| `GET` | `/features` | List all features |
| `GET` | `/features/:id` | Get single feature |
| `PUT` | `/features/:id` | Update feature |
| `DELETE` | `/features/:id` | Delete feature |
| `GET` | `/features/export/geojson` | Export as GeoJSON |

### Shape Limits API (`/functions/v1/shape-limits`)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/shape-limits` | Get all limits with counts |
| `PUT` | `/shape-limits/:type` | Update limit for type |

## Database Schema

```sql
-- Features table with PostGIS geometry
CREATE TABLE public.features (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type feature_type NOT NULL,  -- 'polygon' | 'rectangle' | 'circle' | 'linestring'
    geometry geometry(Geometry, 4326) NOT NULL,
    properties JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- GIST index for spatial queries
CREATE INDEX idx_features_geometry_gist ON public.features USING GIST (geometry);

-- Shape limits configuration
CREATE TABLE public.shape_limits (
    type feature_type PRIMARY KEY,
    max_count INTEGER NOT NULL DEFAULT 10,
    updated_at TIMESTAMPTZ DEFAULT now()
);
```

## Spatial Logic (PostGIS Functions)

### `validate_feature_creation(geometry, type)`
Main validation function that:
1. Checks shape limits from `shape_limits` table
2. Skips validation for `linestring` type
3. Checks for enclosure using `check_enclosure()`
4. Trims overlaps using `trim_overlapping_geometry()`

### `check_enclosure(geometry, type)`
Detects full enclosure scenarios:
- `ST_Contains(new_geom, existing)` → new encloses existing
- `ST_Contains(existing, new_geom)` → existing encloses new

### `trim_overlapping_geometry(geometry, type)`
Auto-trims partial overlaps:
```sql
ST_Difference(new_geom, ST_Union(all_existing_geometries))
```

### `export_features_as_geojson()`
Efficient server-side GeoJSON export:
```sql
SELECT jsonb_build_object(
    'type', 'FeatureCollection',
    'features', jsonb_agg(
        jsonb_build_object(
            'type', 'Feature',
            'geometry', ST_AsGeoJSON(geometry)::jsonb,
            'properties', properties
        )
    )
) FROM features;
```

## Sample GeoJSON Output

```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      "geometry": {
        "type": "Polygon",
        "coordinates": [[[lng, lat], [lng, lat], ...]]
      },
      "properties": {
        "shapeType": "polygon",
        "name": "Polygon 1",
        "createdAt": "2024-01-15T10:30:00Z",
        "updatedAt": "2024-01-15T10:30:00Z"
      }
    }
  ],
  "metadata": {
    "exportedAt": "2024-01-15T12:00:00Z",
    "featureCount": 1
  }
}
```

## Project Structure

```
src/
├── components/
│   ├── map/
│   │   ├── MapContainer.tsx      # Leaflet map initialization
│   │   ├── DrawingHandler.tsx    # Drawing tool management
│   │   └── DrawingControls.tsx   # Leaflet.Draw integration
│   ├── sidebar/
│   │   └── FeatureList.tsx       # Feature list with actions
│   ├── toolbar/
│   │   └── DrawingToolbar.tsx    # Tool selection UI
│   └── ui/                       # shadcn/ui components
├── config/
│   └── shapeLimits.ts           # Client-side limit fallbacks
├── hooks/
│   └── useFeatureStore.ts       # Store hook wrapper
├── pages/
│   └── Index.tsx                # Main app page
├── services/
│   └── api.ts                   # Backend API client
├── store/
│   └── featureStore.ts          # Zustand state management
├── types/
│   └── geojson.ts               # TypeScript type definitions
└── utils/
    ├── idGenerator.ts           # Unique ID generation
    └── spatialUtils.ts          # Turf.js spatial operations

supabase/
└── functions/
    ├── features/
    │   └── index.ts             # Features CRUD API
    └── shape-limits/
        └── index.ts             # Limits configuration API
```

## Development

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build
```

## License

MIT