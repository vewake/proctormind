"use client";
import { Printer } from "@/components/icons";
import { Button, type ButtonProps } from "@/components/ui/button";

/** "Save as PDF": opens the browser print dialog; report.css supplies the clean print stylesheet. */
export function PrintButton({ variant = "secondary", size = "md", className }: Pick<ButtonProps, "variant" | "size" | "className">) {
  return (
    <Button type="button" variant={variant} size={size} className={className} onClick={() => window.print()}>
      <Printer />
      Save as PDF
    </Button>
  );
}
