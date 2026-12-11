import { T } from "@/components/localization-provider";

/** A quiet, consistent companion to a required field's visible label. */
export function RequiredLabel() {
  return <span aria-hidden="true" className="ms-1.5 text-[11px] font-medium normal-case tracking-normal text-muted-foreground"><T source="Required" /></span>;
}
