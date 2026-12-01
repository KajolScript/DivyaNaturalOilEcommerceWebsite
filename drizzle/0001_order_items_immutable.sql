-- Order line snapshots are immutable once written (price, tax, product and quantity history).
CREATE OR REPLACE FUNCTION reject_order_item_update() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'order_items rows are immutable';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS order_items_immutable ON order_items;
--> statement-breakpoint
CREATE TRIGGER order_items_immutable BEFORE UPDATE ON order_items
  FOR EACH ROW EXECUTE FUNCTION reject_order_item_update();
