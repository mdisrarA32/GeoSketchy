import { Trash2, Pentagon, Square, Circle, Minus, Download, Trash } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DrawnFeature, FeatureType } from "@/types/geojson";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

interface FeatureListProps {
  features: DrawnFeature[];
  onRemoveFeature: (id: string) => void;
  onClearAll: () => void;
  onExport: () => void;
}

const typeIcons: Record<FeatureType, React.ComponentType<any>> = {
  polygon: Pentagon,
  rectangle: Square,
  circle: Circle,
  linestring: Minus,
};

const typeColors: Record<FeatureType, string> = {
  polygon: "text-primary",
  rectangle: "text-success",
  circle: "text-purple-500",
  linestring: "text-warning",
};

export function FeatureList({
  features,
  onRemoveFeature,
  onClearAll,
  onExport,
}: FeatureListProps) {
  return (
    <div className="absolute right-4 top-4 bottom-4 w-72 z-[1000]">
      <div className="bg-sidebar h-full rounded-lg shadow-xl border border-sidebar-border flex flex-col overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-sidebar-border">
          <h2 className="text-lg font-semibold text-sidebar-foreground">
            Features
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            {features.length} {features.length === 1 ? "feature" : "features"} drawn
          </p>
        </div>

        {/* Feature List */}
        <ScrollArea className="flex-1">
          <div className="p-2">
            {features.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <Pentagon className="w-12 h-12 mx-auto mb-3 opacity-30" />
                <p className="text-sm">No features yet</p>
                <p className="text-xs mt-1">Use the toolbar to draw</p>
              </div>
            ) : (
              <div className="space-y-1">
                {features.map((feature, index) => {
                  const Icon = typeIcons[feature.properties.shapeType];
                  return (
                    <div
                      key={feature.properties.id}
                      className="feature-item group flex items-center gap-3 p-2.5 rounded-md hover:bg-sidebar-accent transition-colors"
                      style={{ animationDelay: `${index * 50}ms` }}
                    >
                      <div className={cn("flex-shrink-0", typeColors[feature.properties.shapeType])}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-sidebar-foreground truncate">
                          {feature.properties.name}
                        </p>
                        <p className="text-xs text-muted-foreground capitalize">
                          {feature.properties.shapeType}
                        </p>
                      </div>
                      <button
                        onClick={() => onRemoveFeature(feature.properties.id)}
                        className="opacity-0 group-hover:opacity-100 p-1.5 rounded hover:bg-destructive/20 text-destructive transition-all"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </ScrollArea>

        {/* Actions */}
        <div className="p-3 border-t border-sidebar-border space-y-2">
          <Button
            onClick={onExport}
            disabled={features.length === 0}
            className="w-full"
            variant="default"
          >
            <Download className="w-4 h-4 mr-2" />
            Export GeoJSON
          </Button>
          <Button
            onClick={onClearAll}
            disabled={features.length === 0}
            variant="outline"
            className="w-full border-sidebar-border text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            <Trash className="w-4 h-4 mr-2" />
            Clear All
          </Button>
        </div>
      </div>
    </div>
  );
}
