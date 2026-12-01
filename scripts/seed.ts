import "./_env";
import { db } from "@/lib/db";
import { seedDemo } from "@/lib/seed";

seedDemo(db(), (m) => console.log(m)).then(
  () => {
    console.log("Demo seed complete (all products flagged as demo).");
    process.exit(0);
  },
  (err) => {
    console.error("Seed failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
