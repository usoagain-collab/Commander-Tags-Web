"use client";

// "Your account has been deleted" on the home page after Delete my account (/?deleted=1). Read in the browser,
// so the home page itself stays one cached page for everyone.
import { useSearchParams } from "next/navigation";

export function DeletedNotice() {
  if (!useSearchParams().get("deleted")) return null;
  return (
    <p role="status" className="border-b border-accent/30 bg-accent/10 px-4 py-3 text-center text-sm">
      Your account and everything in it have been deleted. Thanks for building with us.
    </p>
  );
}
