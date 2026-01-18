import { Pentagon, Square, Circle, Minus, MousePointer, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FeatureType } from "@/types/geojson";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useFeatureStore } from "@/store/featureStore";
import { toast } from "sonner";
import { getShapeTypeName } from "@/config/shapeLimits";

interface DrawingToolbarProps {
  activeTool: FeatureType | null;
  onToolSelect: (tool: FeatureType | null) => void;
}

const tools: { type: FeatureType | null; icon: React.ComponentType<any>; label: string; shortcut: string }[] = [
  { type: null, icon: MousePointer, label: "Select", shortcut: "Esc" },
  { type: "polygon", icon: Pentagon, label: "Polygon", shortcut: "P" },
  { type: "rectangle", icon: Square, label: "Rectangle", shortcut: "R" },
  { type: "circle", icon: Circle, label: "Circle", shortcut: "C" },
  { type: "linestring", icon: Minus, label: "Line", shortcut: "L" },
];

export function DrawingToolbar({ activeTool, onToolSelect }: DrawingToolbarProps) {
  const { undoLastPolygonal, canUndo } = useFeatureStore();
  const isUndoAvailable = canUndo();

  const handleUndo = () => {
    const undoneFeature = undoLastPolygonal();
    if (undoneFeature) {
      const typeName = getShapeTypeName(undoneFeature.properties.shapeType);
      toast.info(`Undone: ${undoneFeature.properties.name || typeName}`);
    }
  };

  return (
    <div className="absolute left-4 top-1/2 -translate-y-1/2 z-[1000]">
      <div className="bg-toolbar rounded-lg shadow-xl border border-toolbar-border p-2 flex flex-col gap-1">
        {tools.map(({ type, icon: Icon, label, shortcut }) => (
          <Tooltip key={label} delayDuration={0}>
            <TooltipTrigger asChild>
              <button
                onClick={() => onToolSelect(type)}
                className={cn(
                  "w-10 h-10 flex items-center justify-center rounded-md transition-all duration-150",
                  "hover:bg-toolbar-hover text-toolbar-foreground",
                  activeTool === type && type !== null && "bg-primary text-primary-foreground",
                  activeTool === null && type === null && "bg-toolbar-hover"
                )}
              >
                <Icon className="w-5 h-5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" className="flex items-center gap-2">
              <span>{label}</span>
              <kbd className="bg-muted px-1.5 py-0.5 rounded text-xs font-mono">
                {shortcut}
              </kbd>
            </TooltipContent>
          </Tooltip>
        ))}
        
        {/* Separator */}
        <div className="h-px bg-toolbar-border my-1" />
        
        {/* Undo button */}
        <Tooltip delayDuration={0}>
          <TooltipTrigger asChild>
            <button
              onClick={handleUndo}
              disabled={!isUndoAvailable}
              className={cn(
                "w-10 h-10 flex items-center justify-center rounded-md transition-all duration-150",
                "text-toolbar-foreground",
                isUndoAvailable 
                  ? "hover:bg-toolbar-hover" 
                  : "opacity-40 cursor-not-allowed"
              )}
            >
              <Undo2 className="w-5 h-5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right" className="flex items-center gap-2">
            <span>Undo Shape</span>
            <kbd className="bg-muted px-1.5 py-0.5 rounded text-xs font-mono">
              Ctrl+Z
            </kbd>
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}