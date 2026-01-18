import { MapContainer, TileLayer, Polygon, Circle, Polyline } from "react-leaflet";
import { DrawingControls } from "./DrawingControls";
import type { DrawnFeature, FeatureType } from "@/types/geojson";
import type { LatLngExpression } from "leaflet";

interface MapViewProps {
  features: DrawnFeature[];
  onFeatureCreated: (type: FeatureType, geometry: any, radius?: number) => boolean;
  activeTool: FeatureType | null;
  onToolDeactivate: () => void;
}

const FEATURE_COLORS = {
  polygon: { fill: "#0096FF", stroke: "#0077CC" },
  rectangle: { fill: "#22C55E", stroke: "#16A34A" },
  circle: { fill: "#A855F7", stroke: "#9333EA" },
  linestring: { fill: "transparent", stroke: "#F59E0B" },
};

export function MapView({
  features,
  onFeatureCreated,
  activeTool,
  onToolDeactivate,
}: MapViewProps) {
  const renderFeature = (feature: DrawnFeature) => {
    const colors = FEATURE_COLORS[feature.properties.shapeType];
    const geometry = feature.geometry;

    if (feature.properties.shapeType === "circle" && feature.properties.radiusMeters) {
      // Circle stored as polygon - extract center from properties or first coord
      const center = feature.properties.center || 
        (geometry.type === 'Polygon' ? geometry.coordinates[0][0] : [0, 0]);
      return (
        <Circle
          key={feature.properties.id}
          center={[center[1], center[0]]}
          radius={feature.properties.radiusMeters}
          pathOptions={{
            color: colors.stroke,
            fillColor: colors.fill,
            fillOpacity: 0.25,
            weight: 2,
          }}
        />
      );
    }

    if (feature.properties.shapeType === "linestring" && geometry.type === 'LineString') {
      const coords = geometry.coordinates;
      const positions: LatLngExpression[] = coords.map(
        (c) => [c[1], c[0]] as LatLngExpression
      );
      return (
        <Polyline
          key={feature.properties.id}
          positions={positions}
          pathOptions={{
            color: colors.stroke,
            weight: 3,
          }}
        />
      );
    }

    // Polygon or Rectangle
    if (geometry.type === 'Polygon') {
      const coords = geometry.coordinates[0];
      const positions: LatLngExpression[] = coords.map(
        (c) => [c[1], c[0]] as LatLngExpression
      );

      return (
        <Polygon
          key={feature.properties.id}
          positions={positions}
          pathOptions={{
            color: colors.stroke,
            fillColor: colors.fill,
            fillOpacity: 0.25,
            weight: 2,
          }}
        />
      );
    }

    return null;
  };

  return (
    <div style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
      <MapContainer
        center={[40.7128, -74.006]}
        zoom={13}
        style={{ height: "100%", width: "100%" }}
        zoomControl={true}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <DrawingControls
          onFeatureCreated={onFeatureCreated}
          activeTool={activeTool}
          onToolDeactivate={onToolDeactivate}
        />
        {features.map(renderFeature)}
      </MapContainer>
    </div>
  );
}
