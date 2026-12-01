import "./_env";
import { runMaintenance } from "@/lib/job-runner";

runMaintenance().then(
  (r) => {
    console.log(JSON.stringify(r));
    process.exit(0);
  },
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
