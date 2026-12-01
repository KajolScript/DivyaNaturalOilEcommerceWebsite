import { requirePermissionPage } from "@/lib/authz";
import { desc, eq } from "drizzle-orm";
import { moderateReviewAction } from "@/app/admin/actions";
import { Flash, PageHeader, StatusBadge, Table } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { products, reviews, users } from "@/lib/db/schema";
import { formatDate } from "@/lib/utils";

export default async function AdminReviews({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requirePermissionPage("marketing");
  const sp = await searchParams;
  const list = await db()
    .select({ r: reviews, product: products.name, email: users.email })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    .innerJoin(users, eq(users.id, reviews.userId))
    .orderBy(desc(reviews.createdAt))
    .limit(100);
  return (
    <>
      <PageHeader title="Reviews" />
      <Flash sp={sp} />
      <p className="mb-3 text-sm text-muted">Only approved reviews appear on product pages and in structured data.</p>
      <Table>
        <thead><tr><th>Product</th><th>Rating</th><th>Review</th><th>Status</th><th>Moderate</th></tr></thead>
        <tbody>
          {list.map(({ r, product, email }) => (
            <tr key={r.id}>
              <td>{product}<br /><span className="text-xs text-muted">{email} · {formatDate(r.createdAt)}{r.verifiedPurchase && " · verified"}</span></td>
              <td>{r.rating}/5</td>
              <td className="max-w-md">{r.title && <strong>{r.title}. </strong>}{r.body}</td>
              <td><StatusBadge value={r.status} /></td>
              <td className="flex gap-1">
                {(["approved", "rejected"] as const).filter((s) => s !== r.status).map((s) => (
                  <form key={s} action={moderateReviewAction}>
                    <input type="hidden" name="reviewId" value={r.id} />
                    <input type="hidden" name="status" value={s} />
                    <input type="hidden" name="returnTo" value="/admin/reviews" />
                    <Button size="sm" variant={s === "approved" ? "default" : "outline"} type="submit">{s === "approved" ? "Approve" : "Reject"}</Button>
                  </form>
                ))}
              </td>
            </tr>
          ))}
          {list.length === 0 && <tr><td colSpan={5} className="text-center text-muted">No reviews</td></tr>}
        </tbody>
      </Table>
    </>
  );
}
