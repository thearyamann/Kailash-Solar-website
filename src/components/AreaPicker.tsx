"use client";

import { useEffect } from "react";
import { AlertCircle } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { areaChoicesFor, BLOCKED_AREA_MESSAGE } from "@/lib/pincode";

/**
 * "Your area" list, shown only for PIN codes that mix good and blocked areas (250002, 250501).
 * For every other PIN it renders nothing, so most customers never see it.
 */
export default function AreaPicker({
  pincode,
  value,
  onChange,
  heightClass = "h-[42px]",
}: {
  pincode: string;
  value: string;
  onChange: (area: string) => void;
  heightClass?: string;
}) {
  const choices = areaChoicesFor(pincode);

  // A new PIN clears an area that belongs to another PIN.
  useEffect(() => {
    if (value && !choices?.some((c) => c.label === value)) onChange("");
  }, [pincode]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!choices) return null;
  const blocked = choices.find((c) => c.label === value)?.blocked;

  return (
    <div className="animate-in fade-in slide-in-from-top-1">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          className={`${heightClass} px-4 bg-background rounded-[10px] text-[14px] focus:outline-none focus:ring-0 ${
            blocked ? "border-destructive bg-destructive/5" : "border-border focus:border-slate-400"
          } ${value ? "text-foreground" : "text-muted-foreground"}`}
        >
          <SelectValue placeholder="Your area / colony*" />
        </SelectTrigger>
        <SelectContent className="rounded-[12px] z-[100]">
          {choices.map((c) => (
            <SelectItem key={c.label} value={c.label}>
              {c.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {blocked && (
        <p className="mt-1 px-1 text-[12px] font-medium text-destructive flex items-center gap-1">
          <AlertCircle className="w-3 h-3 shrink-0" />
          {BLOCKED_AREA_MESSAGE}
        </p>
      )}
    </div>
  );
}
