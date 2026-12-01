import { changePasswordAction } from "@/app/admin/team-actions";
import { Flash, inputCls, PageHeader, Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { requireStaffPage } from "@/lib/authz";

export default async function MyPasswordPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaffPage();
  const sp = await searchParams;
  const field = (name: string, label: string, auto: string) => (
    <div>
      <label htmlFor={name} className="mb-1 block text-sm font-medium">{label}</label>
      <input id={name} name={name} type="password" required autoComplete={auto} minLength={name === "current" ? 1 : 12} className={inputCls} />
    </div>
  );
  return (
    <>
      <PageHeader title="My password" />
      <Flash sp={sp} />
      <Panel className="max-w-md">
        <form action={changePasswordAction} className="space-y-3">
          <input type="hidden" name="returnTo" value="/admin/my-password" />
          {field("current", "Current password", "current-password")}
          {field("next", "New password (12+ characters)", "new-password")}
          {field("confirm", "Repeat new password", "new-password")}
          <p className="text-xs text-muted">You&apos;ll be signed out everywhere and asked to sign in again.</p>
          <Button type="submit">Change password</Button>
        </form>
      </Panel>
    </>
  );
}
