"use client";

import { useActionState } from "react";
import { importCsvAction, type ImportState } from "@/app/admin/bulk-actions";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";

export function CsvImport() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importCsvAction, {});
  const r = state.result;
  return (
    <form action={action} className="space-y-3">
      <input type="file" name="file" accept=".csv,text/csv" required aria-label="Product CSV file" className="block text-sm" />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="mode" value="check" size="sm" variant="outline" disabled={pending}>1. Check file</Button>
        <Button type="submit" name="mode" value="apply" size="sm" disabled={pending}>2. Import</Button>
      </div>
      <p className="text-xs text-muted">Choose the file again before pressing Import. If any row has a problem, nothing is changed.</p>
      <div aria-live="polite">
        {pending && <p className="text-sm text-muted">Working…</p>}
        {state.error && <Alert tone="error">{state.error}</Alert>}
        {r && !r.ok && (
          <Alert tone="error">
            <strong>Nothing was changed.</strong>
            <ul className="mt-1 list-disc pl-5">{r.errors.map((e) => <li key={e}>{e}</li>)}</ul>
          </Alert>
        )}
        {r?.ok && (
          <Alert tone="success">
            <strong>{r.applied ? "Imported." : "The file is valid. Nothing has been changed yet."}</strong> {r.applied ? "" : "Importing would: "}
            create {r.productsCreated} product(s), create {r.variantsCreated} and update {r.variantsUpdated} pack size(s), and change stock on {r.stockChanges}.
            {r.productsCreated > 0 && " New products are hidden until you activate them."}
          </Alert>
        )}
      </div>
    </form>
  );
}
