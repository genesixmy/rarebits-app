-- Apply after 89-92. Changes apply to future payments only.
-- Serialize reservation changes on the inventory row, including direct writes.
CREATE FUNCTION public.guard_reservation_stock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  target uuid;
  stock integer;
  held bigint;
  seller uuid;
  state text;
BEGIN
  IF TG_TABLE_NAME = 'items' THEN
    SELECT coalesce(sum(quantity_reserved),0) INTO held
      FROM public.inventory_reservations WHERE item_id = NEW.id;
    IF greatest(held, coalesce(NEW.quantity_reserved,0)) > coalesce(NEW.quantity,0)
       OR (held > 0 AND NEW.status = 'terjual') THEN
      RAISE EXCEPTION 'Stok tidak mencukupi untuk tempahan aktif.';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.item_id <> OLD.item_id OR NEW.id <> OLD.id) THEN
    RAISE EXCEPTION 'Identiti tempahan tidak boleh ditukar.';
  END IF;
  target := CASE WHEN TG_OP = 'DELETE' THEN OLD.item_id ELSE NEW.item_id END;
  SELECT i.quantity, i.user_id, i.status INTO stock, seller, state
    FROM public.items i WHERE i.id = target FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF; -- cascade on item deletion
  IF TG_OP <> 'DELETE' AND NEW.customer_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.clients c WHERE c.id = NEW.customer_id AND c.user_id = seller
  ) THEN RAISE EXCEPTION 'Pelanggan tempahan tidak sah.'; END IF;
  SELECT coalesce(sum(quantity_reserved),0) INTO held
    FROM public.inventory_reservations WHERE item_id = target;
  IF held > coalesce(stock,0) OR (held > 0 AND state = 'terjual') THEN
    RAISE EXCEPTION 'Jumlah tempahan melebihi stok tersedia.';
  END IF;
  UPDATE public.items SET quantity_reserved = held,
    status = CASE WHEN held > 0 THEN 'reserved' WHEN status = 'reserved' THEN 'tersedia' ELSE status END
    WHERE id = target;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_reservation_stock() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER reservation_capacity AFTER INSERT OR UPDATE OR DELETE ON public.inventory_reservations
  FOR EACH ROW EXECUTE FUNCTION public.guard_reservation_stock();
CREATE TRIGGER item_stock_floor BEFORE INSERT OR UPDATE OF quantity, quantity_reserved, status ON public.items
  FOR EACH ROW EXECUTE FUNCTION public.guard_reservation_stock();

-- Item and its reservation diff commit together. RLS and explicit ownership checks apply.
CREATE FUNCTION public.save_item_with_reservations(p_item jsonb, p_expected jsonb, p_holds jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  actor uuid := auth.uid();
  input public.items%ROWTYPE;
  current_item public.items%ROWTYPE;
  existing jsonb;
  requested bigint;
  entry record;
BEGIN
  IF actor IS NULL OR jsonb_typeof(p_holds) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Permintaan item tidak sah.';
  END IF;
  input := jsonb_populate_record(NULL::public.items, p_item);
  IF input.quantity IS NULL OR input.quantity < 0 OR input.status IS NULL
     OR input.status NOT IN ('tersedia','reserved','terjual') THEN
    RAISE EXCEPTION 'Kuantiti atau status item tidak sah.';
  END IF;
  IF input.client_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.clients WHERE id = input.client_id AND user_id = actor
  ) THEN RAISE EXCEPTION 'Pelanggan tidak sah.'; END IF;

  SELECT coalesce(sum(quantity_reserved),0) INTO requested
    FROM jsonb_to_recordset(p_holds) AS r(quantity_reserved int);
  IF requested > input.quantity OR (requested > 0) <> (input.status = 'reserved')
    OR EXISTS (SELECT 1 FROM jsonb_to_recordset(p_holds) AS r(id uuid, quantity_reserved int)
               WHERE coalesce(r.quantity_reserved,0) <= 0)
    OR EXISTS (SELECT id FROM jsonb_to_recordset(p_holds) AS r(id uuid)
               WHERE id IS NOT NULL GROUP BY id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Semak kuantiti dan senarai tempahan.';
  END IF;
  IF input.id IS NULL THEN
    INSERT INTO public.items(user_id,name,quantity,status) VALUES (actor,input.name,input.quantity,'tersedia')
      RETURNING * INTO current_item;
    input.id := current_item.id;
  ELSE
    SELECT * INTO current_item FROM public.items WHERE id = input.id AND user_id = actor FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item tidak ditemui.'; END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'quantity_reserved',quantity_reserved,
      'customer_id',customer_id,'customer_name',customer_name,'note',note)), '[]'::jsonb)
      INTO existing FROM public.inventory_reservations WHERE item_id = input.id;
    IF current_item.quantity IS DISTINCT FROM (p_expected->>'quantity')::integer
      OR current_item.status IS DISTINCT FROM p_expected->>'status'
      OR coalesce(current_item.quantity_reserved,0) IS DISTINCT FROM (p_expected->>'reserved')::integer
      OR (existing @> (p_expected->'holds') AND existing <@ (p_expected->'holds')) IS NOT TRUE THEN
      RAISE EXCEPTION 'Stok atau tempahan berubah. Muat semula item sebelum menyimpan.';
    END IF;
    IF input.status = 'terjual' AND (existing <> '[]'::jsonb OR current_item.quantity_reserved > 0) THEN
      RAISE EXCEPTION 'Gunakan invois untuk menjual item yang masih ditempah.';
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_holds) AS h(id uuid)
    WHERE h.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.inventory_reservations r
      WHERE r.id = h.id AND r.item_id = input.id)) THEN
    RAISE EXCEPTION 'Tempahan asal tidak ditemui.';
  END IF;
  -- Grow first. Release removed rows and shrink existing ones before allocating.
  IF input.quantity > current_item.quantity THEN
    UPDATE public.items SET quantity = input.quantity WHERE id = input.id;
  END IF;
  DELETE FROM public.inventory_reservations r WHERE r.item_id = input.id
    AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(p_holds) AS h(id uuid) WHERE h.id = r.id);
  FOR entry IN
    SELECT h.* FROM jsonb_to_recordset(p_holds)
      AS h(id uuid,quantity_reserved int,customer_id uuid,customer_name text,note text)
      LEFT JOIN public.inventory_reservations r ON r.id = h.id
      ORDER BY h.quantity_reserved - coalesce(r.quantity_reserved,0), h.id
  LOOP
    IF entry.id IS NULL THEN
      INSERT INTO public.inventory_reservations(item_id,quantity_reserved,customer_id,customer_name,note)
        VALUES (input.id,entry.quantity_reserved,entry.customer_id,entry.customer_name,entry.note);
    ELSE
      UPDATE public.inventory_reservations r SET quantity_reserved = entry.quantity_reserved,
        customer_id = entry.customer_id, customer_name = entry.customer_name, note = entry.note
        WHERE r.id = entry.id AND r.item_id = input.id
        AND (r.quantity_reserved,r.customer_id,r.customer_name,r.note) IS DISTINCT FROM
            (entry.quantity_reserved,entry.customer_id,entry.customer_name,entry.note);
    END IF;
  END LOOP;
  UPDATE public.items SET name=input.name, category=input.category, sku=input.sku,
    description=input.description, rack_location=input.rack_location, cost_price=input.cost_price,
    selling_price=input.selling_price, date_bought=input.date_bought, date_sold=input.date_sold,
    platforms=input.platforms, sold_platforms=input.sold_platforms, image_url=input.image_url,
    client_id=input.client_id, quantity=input.quantity, status=input.status, quantity_reserved=requested,
    reserved_customer_id=NULL, reserved_customer_name=NULL, reserved_note=NULL
    WHERE id=input.id AND user_id=actor RETURNING * INTO current_item;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item tidak dapat disimpan.'; END IF;
  RETURN to_jsonb(current_item);
END;
$$;
REVOKE ALL ON FUNCTION public.save_item_with_reservations(jsonb,jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_item_with_reservations(jsonb,jsonb,jsonb) TO authenticated;

-- Preserve the payment checks from 87 and the Malaysian dates from 89.
CREATE OR REPLACE FUNCTION public.mark_invoice_as_paid(
  p_invoice_id UUID,
  p_user_id UUID
)
RETURNS TABLE(
  success BOOLEAN,
  message TEXT,
  invoice_id UUID,
  transaction_id UUID,
  new_balance NUMERIC
) AS $$
DECLARE
  v_stock JSONB := '{}'::jsonb;
  v_invoice RECORD;
  v_wallet RECORD;
  v_transaction_id UUID;
  v_new_balance NUMERIC;
  v_item RECORD;
  v_total_quantity INTEGER;
  v_reserved_quantity INTEGER;
  v_reserved_total INTEGER;
  v_reserved_for_client INTEGER;
  v_reservation_count INTEGER;
  v_reserved_legacy INTEGER;
  v_available_quantity INTEGER;
  v_item_name TEXT;
  v_new_quantity INTEGER;
  v_release_remaining INTEGER;
  v_reservation RECORD;
  v_taken INTEGER;
  v_holds jsonb := '[]'::jsonb;
  v_shipping_charged NUMERIC;
  v_shipping_needed BOOLEAN;
  v_shipping_method TEXT;
  v_shipping_state TEXT;
  v_shipment_id UUID;
  v_totals RECORD;
  v_courier_payment_mode TEXT;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Tiada akses kepada invois ini.' USING ERRCODE = '42501';
  END IF;

  SELECT
    invoices.id,
    invoices.invoice_number,
    invoices.total_amount,
    invoices.status,
    invoices.client_id,
    invoices.shipping_charged,
    invoices.shipping_required,
    invoices.shipping_method,
    invoices.courier_payment_mode,
    invoices.shipment_id
  INTO v_invoice
  FROM public.invoices
  WHERE invoices.id = p_invoice_id
    AND invoices.user_id = p_user_id
  FOR UPDATE;

  IF v_invoice IS NULL THEN
    RETURN QUERY SELECT FALSE, 'Invois tidak ditemui'::TEXT, NULL::UUID, NULL::UUID, NULL::NUMERIC;
    RETURN;
  END IF;

  IF v_invoice.status IS NULL OR v_invoice.status NOT IN ('draft', 'finalized') OR EXISTS (
    SELECT t.*
    FROM public.transactions t
    WHERE t.user_id = p_user_id AND t.invoice_id = p_invoice_id
      AND t.transaction_type = 'sale'
      AND NOT EXISTS (
        SELECT 1 FROM public.transactions r
        WHERE r.invoice_id = t.invoice_id AND r.user_id = t.user_id
          AND r.wallet_id = t.wallet_id AND r.amount = t.amount
          AND r.type = 'refund_adjustment'
          AND r.metadata->>'reverses_payment_id' = t.id::text
      )
  ) THEN
    RETURN QUERY SELECT FALSE, 'Invois tidak layak untuk pembayaran atau sudah dibayar'::TEXT, v_invoice.id, NULL::UUID, NULL::NUMERIC;
    RETURN;
  END IF;

  PERFORM 1 FROM public.invoice_items ii
  WHERE ii.invoice_id = p_invoice_id ORDER BY ii.id FOR UPDATE;
  IF NOT FOUND OR EXISTS (
    SELECT 1 FROM public.invoice_items ii WHERE ii.invoice_id = p_invoice_id
      AND (ii.quantity IS NULL OR ii.quantity <= 0 OR (ii.item_id IS NULL AND NOT ii.is_manual))
  ) THEN
    RAISE EXCEPTION 'Semak item dan kuantiti invois sebelum pembayaran.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.invoice_refunds r WHERE r.invoice_id = p_invoice_id)
     OR EXISTS (SELECT 1 FROM public.invoice_item_returns r WHERE r.invoice_id = p_invoice_id) THEN
    RAISE EXCEPTION 'Invois mempunyai pelarasan atau pulangan.';
  END IF;

  SELECT wallets.id, wallets.balance
  INTO v_wallet
  FROM public.wallets
  WHERE wallets.user_id = p_user_id
    AND wallets.account_type = 'Business'
  ORDER BY wallets.created_at ASC, wallets.id
  LIMIT 1 FOR UPDATE;

  IF v_wallet IS NULL THEN
    RETURN QUERY SELECT FALSE, 'Dompet tidak ditemui'::TEXT, v_invoice.id, NULL::UUID, NULL::NUMERIC;
    RETURN;
  END IF;

  FOR v_item IN
    SELECT ii.item_id, SUM(GREATEST(COALESCE(ii.quantity, 1), 1))::INTEGER AS quantity
    FROM public.invoice_items ii
    WHERE ii.invoice_id = v_invoice.id
      AND ii.item_id IS NOT NULL
    GROUP BY ii.item_id
    ORDER BY ii.item_id
  LOOP
    SELECT items.name, items.quantity, items.quantity_reserved
    INTO v_item_name, v_total_quantity, v_reserved_legacy
    FROM public.items
    WHERE items.id = v_item.item_id
      AND items.user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Item tidak ditemui';
    END IF;

    SELECT COALESCE(SUM(quantity_reserved), 0), COUNT(*)
    INTO v_reserved_total, v_reservation_count
    FROM public.inventory_reservations
    WHERE item_id = v_item.item_id;

    IF v_invoice.client_id IS NOT NULL THEN
      SELECT COALESCE(SUM(quantity_reserved), 0)
      INTO v_reserved_for_client
      FROM public.inventory_reservations
      WHERE item_id = v_item.item_id
        AND customer_id = v_invoice.client_id;

      v_reserved_quantity := GREATEST(COALESCE(v_reserved_total, 0) - COALESCE(v_reserved_for_client, 0), 0);
    ELSE
      v_reserved_quantity := COALESCE(v_reserved_total, 0);
    END IF;

    IF v_reservation_count = 0 THEN
      v_reserved_quantity := COALESCE(v_reserved_legacy, 0);
    END IF;

    v_available_quantity := GREATEST(COALESCE(v_total_quantity, 0) - COALESCE(v_reserved_quantity, 0), 0);

    IF COALESCE(v_item.quantity, 0) > v_available_quantity THEN
      RAISE EXCEPTION USING MESSAGE = format(
        'Insufficient stock for %s. Available: %s, Requested: %s',
        COALESCE(v_item_name, 'Item'),
        v_available_quantity,
        COALESCE(v_item.quantity, 0)
      );
    END IF;

    v_new_quantity := COALESCE(v_total_quantity, 0) - COALESCE(v_item.quantity, 0);
    IF v_new_quantity < 0 THEN
      RAISE EXCEPTION USING MESSAGE = format(
        'Insufficient stock for %s. Available: %s, Requested: %s',
        COALESCE(v_item_name, 'Item'),
        v_available_quantity,
        COALESCE(v_item.quantity, 0)
      );
    END IF;

    v_stock := v_stock || jsonb_build_object(v_item.item_id::text, v_item.quantity);
    -- Anonymous sales may use free stock only. Record the exact portion
    -- consumed from this buyer's reservations before reducing physical stock.
    v_release_remaining := v_item.quantity;
    IF v_invoice.client_id IS NOT NULL THEN
      FOR v_reservation IN
        SELECT r.* FROM public.inventory_reservations r
        WHERE r.item_id = v_item.item_id AND r.customer_id = v_invoice.client_id
        ORDER BY r.created_at, r.id FOR UPDATE
      LOOP
        EXIT WHEN v_release_remaining = 0;
        v_taken := least(v_reservation.quantity_reserved, v_release_remaining);
        v_holds := v_holds || jsonb_build_array(to_jsonb(v_reservation) ||
          jsonb_build_object('quantity_reserved', v_taken));
        IF v_taken = v_reservation.quantity_reserved THEN
          DELETE FROM public.inventory_reservations WHERE id = v_reservation.id;
        ELSE
          UPDATE public.inventory_reservations SET quantity_reserved = quantity_reserved - v_taken
          WHERE id = v_reservation.id;
        END IF;
        v_release_remaining := v_release_remaining - v_taken;
      END LOOP;
    END IF;
    UPDATE public.items SET quantity = v_new_quantity WHERE id = v_item.item_id;
  END LOOP;

  IF v_invoice.status = 'draft' THEN
    UPDATE public.invoices
    SET status = 'finalized', updated_at = NOW()
    WHERE invoices.id = v_invoice.id;

    v_invoice.status := 'finalized';
  END IF;

  UPDATE public.items i
  SET
    invoice_quantity = ii.quantity,
    actual_sold_amount = ii.line_total,
    client_id = CASE
      WHEN v_invoice.client_id IS NOT NULL THEN v_invoice.client_id
      ELSE i.client_id
    END
  FROM public.invoice_items ii
  WHERE ii.invoice_id = v_invoice.id
    AND ii.item_id = i.id;

  v_courier_payment_mode := public.normalize_courier_payment_mode(v_invoice.courier_payment_mode);
  v_shipping_charged := COALESCE(v_invoice.shipping_charged, 0);

  IF v_courier_payment_mode = 'platform' THEN
    v_shipping_charged := 0;
  ELSE
    IF v_shipping_charged <> v_shipping_charged THEN
      RAISE EXCEPTION 'Caj pos tidak sah.';
    END IF;

    IF v_shipping_charged < 0 THEN
      RAISE EXCEPTION 'Caj pos mesti 0 atau lebih.';
    END IF;

    IF v_shipping_charged > 9999 THEN
      RAISE EXCEPTION 'Nombor terlalu besar - semak semula.';
    END IF;

    v_shipping_charged := ROUND(v_shipping_charged, 2);
  END IF;

  UPDATE public.invoices
  SET
    shipping_charged = v_shipping_charged,
    courier_payment_mode = v_courier_payment_mode,
    updated_at = NOW()
  WHERE id = v_invoice.id;

  SELECT *
  INTO v_totals
  FROM public.recalculate_invoice_totals_internal(v_invoice.id);

  v_invoice.total_amount := COALESCE(v_totals.total_amount, 0);
  IF v_invoice.total_amount <= 0 THEN
    RAISE EXCEPTION 'Jumlah pembayaran mesti melebihi sifar.';
  END IF;

  v_shipping_method := lower(btrim(COALESCE(v_invoice.shipping_method, '')));
  v_shipping_needed := public.invoice_delivery_required(v_shipping_method, v_shipping_charged);
  v_shipping_state := CASE WHEN v_shipping_needed THEN 'ready_to_ship' ELSE 'not_required' END;

  IF v_shipping_needed THEN
    v_shipment_id := v_invoice.shipment_id;

    IF v_shipment_id IS NULL THEN
      INSERT INTO public.shipments (
        user_id,
        ship_status,
        shipping_cost,
        courier_paid
      )
      VALUES (
        p_user_id,
        'pending',
        0,
        CASE WHEN v_courier_payment_mode = 'platform' THEN TRUE ELSE FALSE END
      )
      RETURNING id INTO v_shipment_id;

      UPDATE public.invoices
      SET shipment_id = v_shipment_id, updated_at = NOW()
      WHERE id = v_invoice.id;
    ELSE
      UPDATE public.shipments
      SET
        ship_status = CASE WHEN ship_status = 'not_required' THEN 'pending' ELSE ship_status END,
        updated_at = NOW()
      WHERE id = v_shipment_id
        AND user_id = p_user_id;
    END IF;

    IF v_courier_payment_mode = 'platform' THEN
      UPDATE public.shipments
      SET
        shipping_cost = 0,
        courier_paid = TRUE,
        courier_paid_at = COALESCE(courier_paid_at, NOW()),
        updated_at = NOW()
      WHERE id = v_shipment_id
        AND user_id = p_user_id;
    END IF;

    INSERT INTO public.shipment_invoices (shipment_id, invoice_id)
    VALUES (v_shipment_id, v_invoice.id)
    ON CONFLICT ON CONSTRAINT shipment_invoices_pkey DO NOTHING;
  ELSE
    IF v_invoice.shipment_id IS NOT NULL THEN
      UPDATE public.shipments
      SET ship_status = 'not_required', updated_at = NOW()
      WHERE id = v_invoice.shipment_id
        AND user_id = p_user_id;
    END IF;
  END IF;

  INSERT INTO public.transactions (
    user_id,
    wallet_id,
    type,
    amount,
    description,
    transaction_date,
    invoice_id,
    reference_type,
    reference_id,
    metadata,
    created_at
  )
  VALUES (
    p_user_id,
    v_wallet.id,
    'sale',
    v_invoice.total_amount,
    'Pembayaran untuk invois ' || COALESCE(v_invoice.invoice_number, v_invoice.id::TEXT),
    CURRENT_DATE,
    v_invoice.id,
    'invoice',
    v_invoice.id,
    jsonb_build_object(
      'invoice_number', COALESCE(v_invoice.invoice_number, ''),
      'stock_debits', v_stock,
      'reservation_debits', v_holds,
      'includes_shipping', (v_shipping_charged > 0),
      'shipping_charged', v_shipping_charged,
      'courier_payment_mode', v_courier_payment_mode
    ),
    NOW()
  )
  RETURNING transactions.id INTO v_transaction_id;

  v_new_balance := COALESCE(v_wallet.balance, 0) + v_invoice.total_amount;

  UPDATE public.wallets
  SET balance = v_new_balance, updated_at = NOW()
  WHERE wallets.id = v_wallet.id;

  UPDATE public.invoices
  SET
    status = 'paid',
    shipping_state = v_shipping_state,
    shipping_charged = v_shipping_charged,
    courier_payment_mode = v_courier_payment_mode,
    updated_at = NOW()
  WHERE invoices.id = v_invoice.id;

  RETURN QUERY SELECT
    TRUE,
    'Invois berjaya ditandai sebagai dibayar. Saldo dompet diperbarui.'::TEXT,
    v_invoice.id,
    v_transaction_id,
    v_new_balance;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET timezone = 'Asia/Kuala_Lumpur';


-- A reversal is a compensating debit. Keep the original sale and the
-- exact quantities recorded when inventory was deducted.
CREATE OR REPLACE FUNCTION public.reverse_invoice_payment(p_invoice_id uuid, p_user_id uuid)
RETURNS TABLE(success boolean, message text, invoice_id uuid, new_balance numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET timezone = 'Asia/Kuala_Lumpur'
AS $$
DECLARE
  inv public.invoices%ROWTYPE;
  payment public.transactions%ROWTYPE;
  shipment public.shipments%ROWTYPE;
  stock jsonb;
  line record;
  hold public.inventory_reservations%ROWTYPE;
  balance_after numeric;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Tiada akses kepada invois ini.' USING ERRCODE = '42501';
  END IF;

  SELECT i.* INTO inv FROM public.invoices i
  WHERE i.id = p_invoice_id AND i.user_id = p_user_id FOR UPDATE;
  IF NOT FOUND OR inv.status IS DISTINCT FROM 'paid' THEN
    RETURN QUERY SELECT false, 'Invois belum dibayar atau tidak boleh dibatalkan.'::text, NULL::uuid, NULL::numeric;
    RETURN;
  END IF;

  IF inv.adjustment_total <> 0 OR inv.returned_total <> 0
     OR EXISTS (SELECT 1 FROM public.invoice_refunds r WHERE r.invoice_id = inv.id)
     OR EXISTS (SELECT 1 FROM public.invoice_item_returns r WHERE r.invoice_id = inv.id)
     OR EXISTS (SELECT 1 FROM public.refunds r WHERE r.invoice_id = inv.id) THEN
    RETURN QUERY SELECT false, 'Invois mempunyai pelarasan atau pulangan.'::text, inv.id, NULL::numeric;
    RETURN;
  END IF;

  BEGIN
    SELECT t.* INTO STRICT payment
    FROM public.transactions t
    WHERE t.user_id = p_user_id AND t.invoice_id = p_invoice_id
      AND t.transaction_type = 'sale'
      AND NOT EXISTS (
        SELECT 1 FROM public.transactions r
        WHERE r.invoice_id = t.invoice_id AND r.user_id = t.user_id
          AND r.wallet_id = t.wallet_id AND r.amount = t.amount
          AND r.type = 'refund_adjustment'
          AND r.metadata->>'reverses_payment_id' = t.id::text
      ) FOR UPDATE OF t;
  EXCEPTION WHEN no_data_found OR too_many_rows THEN
    RETURN QUERY SELECT false, 'Rekod bayaran hilang atau berganda. Semak dompet.'::text, inv.id, NULL::numeric;
    RETURN;
  END;

  PERFORM 1 FROM public.invoice_items ii WHERE ii.invoice_id = inv.id ORDER BY ii.id FOR UPDATE;
  SELECT coalesce(jsonb_object_agg(q.item_id::text, q.qty), '{}'::jsonb) INTO stock
  FROM (
    SELECT ii.item_id, sum(ii.quantity) AS qty FROM public.invoice_items ii
    WHERE ii.invoice_id = inv.id AND ii.item_id IS NOT NULL GROUP BY ii.item_id
  ) q;

  -- Never infer stock from current lines alone for older or edited sales.
  IF payment.amount IS DISTINCT FROM inv.total_amount OR payment.type <> 'sale'
     OR payment.reference_type IS DISTINCT FROM 'invoice' OR payment.reference_id IS DISTINCT FROM inv.id
     OR payment.metadata->'stock_debits' IS DISTINCT FROM stock THEN
    RETURN QUERY SELECT false, 'Butiran stok atau bayaran asal tidak dapat disahkan.'::text, inv.id, NULL::numeric;
    RETURN;
  END IF;

  SELECT w.balance - payment.amount INTO balance_after FROM public.wallets w
  WHERE w.id = payment.wallet_id AND w.user_id = inv.user_id AND w.account_type = 'Business'
  FOR UPDATE;
  IF NOT FOUND OR balance_after < 0 THEN
    RETURN QUERY SELECT false, 'Dompet asal tiada atau baki tidak mencukupi.'::text, inv.id, NULL::numeric;
    RETURN;
  END IF;

  IF inv.shipment_id IS NOT NULL THEN
    SELECT s.* INTO shipment FROM public.shipments s
    WHERE s.id = inv.shipment_id AND s.user_id = inv.user_id FOR UPDATE;
    IF NOT FOUND OR shipment.ship_status NOT IN ('pending', 'not_required')
       OR shipment.tracking_no IS NOT NULL OR shipment.shipped_at IS NOT NULL
       OR shipment.shipping_cost <> 0 OR (shipment.courier_paid AND inv.courier_payment_mode <> 'platform')
       OR EXISTS (SELECT 1 FROM public.shipment_invoices si
                  WHERE si.shipment_id = inv.shipment_id AND si.invoice_id <> inv.id) THEN
      RETURN QUERY SELECT false, 'Semak penghantaran sebelum membatalkan bayaran.'::text, inv.id, NULL::numeric;
      RETURN;
    END IF;
    UPDATE public.shipments SET ship_status = 'not_required' WHERE id = shipment.id;
  END IF;

  -- From here on any failure must roll back the entire statement.
  FOR line IN SELECT key::uuid AS id, value::int AS qty FROM jsonb_each_text(stock) ORDER BY 1
  LOOP
    UPDATE public.items i SET quantity = i.quantity + line.qty
    WHERE i.id = line.id AND i.user_id = inv.user_id AND i.quantity IS NOT NULL AND line.qty > 0;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Stok asal tidak dapat dipulihkan.';
    END IF;
  END LOOP;

  -- Old payments lack evidence of consumed holds. Never invent a reservation.
  FOR hold IN SELECT * FROM jsonb_populate_recordset(NULL::public.inventory_reservations,
    coalesce(payment.metadata->'reservation_debits', '[]'::jsonb))
  LOOP
    IF hold.id IS NULL OR hold.customer_id IS NULL OR hold.customer_id IS DISTINCT FROM inv.client_id
       OR coalesce(hold.quantity_reserved,0) <= 0 OR NOT (stock ? hold.item_id::text)
       OR hold.item_id IS NULL OR hold.created_at IS NULL OR NOT EXISTS (
         SELECT 1 FROM public.items i WHERE i.id = hold.item_id AND i.user_id = inv.user_id
       ) THEN RAISE EXCEPTION 'Rekod tempahan bayaran tidak dapat disahkan.'; END IF;
    INSERT INTO public.inventory_reservations AS r (id, item_id, customer_id, customer_name, note, created_at, quantity_reserved)
      VALUES (hold.id, hold.item_id, hold.customer_id, hold.customer_name, hold.note, hold.created_at, hold.quantity_reserved)
    ON CONFLICT (id) DO UPDATE SET quantity_reserved = r.quantity_reserved + excluded.quantity_reserved
      WHERE r.item_id = excluded.item_id AND r.customer_id = excluded.customer_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Pemilik tempahan telah berubah. Semak tempahan asal.'; END IF;
  END LOOP;

  UPDATE public.wallets SET balance = balance_after, updated_at = now() WHERE id = payment.wallet_id;
  INSERT INTO public.transactions
    (user_id, wallet_id, type, amount, description, transaction_date, invoice_id, reference_type, reference_id, metadata)
  VALUES
    (inv.user_id, payment.wallet_id, 'refund_adjustment', payment.amount,
     'Pembatalan bayaran invois ' || inv.invoice_number, current_date, inv.id, 'invoice', inv.id,
     jsonb_build_object('reverses_payment_id', payment.id));
  UPDATE public.invoices SET status = 'finalized', shipping_state = 'not_required', updated_at = now()
  WHERE id = inv.id;
  RETURN QUERY SELECT true, 'Bayaran dibatalkan. Baki dan stok telah dipulihkan.'::text, inv.id, balance_after;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.mark_invoice_as_paid(uuid,uuid), public.reverse_invoice_payment(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_invoice_as_paid(uuid,uuid), public.reverse_invoice_payment(uuid,uuid) TO authenticated;
