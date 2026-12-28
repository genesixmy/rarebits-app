# 4D.5 — Tempahan checkout di staging

29 Disember 2026 · [Migration 103](../supabase/migrations/20261229000103_vault_checkout_holds.sql) dan [penjadual](../tools/vault-expiry.sql) dipasang pada rarebits-staging sahaja. Tiada perubahan Hostinger, production, kod pelayar atau manifest. Katalog awam kekal baca sahaja. Suis pengurusan plugin tidak membatalkan tempahan. Jeda kedai menyekat permintaan baharu dan membenarkan pelepasan tempahan sedia ada.

## Kontrak server

Panggil `public.vault_checkout_v1(p_action, p_store, p_request, p_cart)` daripada backend dipercayai sahaja. Anon dan penjual tidak mempunyai hak menjalankan fungsi ini. Sebelum sambungan pelayar, backend mesti menjana UUID permintaan, mengesahkan pemilik checkout, mengehadkan kadar permintaan dan memastikan pengguna hanya boleh bertindak pada kedai dan sesi masing-masing. Sahkan identiti secara berasingan daripada UUID. Jangan hantar service role ke pelayar.

- `reserve` memerlukan UUID kedai awam, UUID permintaan dan 1–20 baris unik seperti `[{"variant_id":"<UUID variasi awam>","qty":1,"price_sen":3100}]`. Gunakan harga MYR dalam sen. Kunci item mengikut UUID, baca semula tawaran yang diluluskan dan pastikan semua unit bebas. Satu kegagalan membatalkan seluruh troli. Ulang dengan troli sama termasuk susunan baris untuk mendapat status asal tanpa melanjutkan masa. Troli berubah memerlukan permintaan baharu.
- `status`, `cancel` dan `report_late_payment` menggunakan kedua-dua UUID tanpa troli. Respons mengandungi `state` (held, cancelled atau expired), `expires_at` dan `review_required`. Status menyemak luput serta-merta. Pembatalan dan luput tidak memulihkan permintaan lama.
- Tempahan aktif menggunakan baris inventory_reservations tanpa pelanggan dengan nota Checkout web. Pautan peribadi mengenal pasti baris walaupun nama atau nota bertindih. Borang perlu mengekalkan baris itu sehingga tamat. Trigger dan kekangan FK menghalang suntingan, pemadaman dan tuntutan melalui pelanggan yang sama nama. Jualan kaunter masih boleh menggunakan baki bebas.
- `report_late_payment` menandakan permintaan tamat atau dibatalkan untuk semakan manual. Tiada caj, kredit wallet, invois, refund, webhook atau pengesahan bayaran. Fasa 4E perlu mengesahkan acara, jumlah dan mata wang, memproses bayaran sah tepat sekali dan memaparkan kes semakan.

## Operasi

- Tempoh dikira daripada jam server selama 10 minit. Job `rarebits-vault-expiry-v1` memanggil `rarebits_internal.expire_checkouts()` setiap minit, maksimum 100 permintaan setiap pusingan. Bacaan katalog boleh menunjukkan stok terkunci sehingga pusingan berikutnya. Semak cron.job_run_details dan bilangan permintaan held melepasi expires_at jika tertangguh. Kunci yang sibuk akan dicuba semula.
- Jika perlu berhenti, hentikan permintaan baharu dan jeda kedai. Biarkan penjadual berjalan sehingga tiada tempahan aktif. Jangan padam pautan atau baris inventori secara manual. Tangguhkan eksport atau pemulihan akaun sehingga tiada tempahan web aktif kerana ZIP akaun belum merangkumi pautan dalaman. Sebelum production, uji pemulihan termasuk metadata checkout dan tetapkan tempoh simpanan rekod tamat.
- Staging tiada sejarah migration CLI. Selepas backup, semak projek dan fungsi 102. Pasang SQL 103 dan penjadual dalam satu transaksi selepas ujian ROLLBACK. Jangan ulang pemasangan atau jalankan db push pukal. SHA-256 migration pada masa pemasangan ialah `93fb9674271d9ab7e9c96fb2b20d07d5e5d4b25191324ec82f690d9526e397cc`.

## Bukti ujian

1. Backup logik skema public, rarebits_internal, auth dan storage disahkan boleh dibaca. Ujian pemulihan tempatan meliputi 106 item dan 13 tempahan. Fail objek Storage tidak termasuk.
2. Dalam [makmal ujian](../tests/database/README.md), jalankan vault-stock.mjs, vault-catalog.mjs, invoice-smoke.mjs dan product-groups.mjs melalui node --test. Kesemua 63 lulus. Jalankan reservation-race.mjs berasingan untuk sesi PostgreSQL bertindih, perebutan unit terakhir, pembatalan, permintaan berulang, troli gagal dan perlindungan borang. Runner kini menggunakan migration 103.
3. Melalui HTTPS staging, akaun rekaan menyediakan dua unit, satu tempahan manual dan dua permintaan checkout serentak dengan UUID sama. Satu baris web dicipta. Akses anon dan penjual ditolak (401 dan 403). Bayaran walk-in semasa tiada baki dan cubaan membuang tempahan melalui borang ditolak. Pembatalan melepaskan satu unit.
4. Tempoh 10 minit disemak pada respons. Untuk menguji penjadual, anjak expires_at hanya bagi permintaan ujian kedua. Pantau senarai tempahan tanpa memanggil RPC checkout. Job melepaskan unit web dan mengekalkan ID tempahan manual. Laporan bayaran lewat menyalakan tanda semakan tanpa perubahan baki wallet atau stok. Selepas pembersihan, 12 akaun, 106 item, 13 tempahan, 17 invois, 13 wallet, 45 transaksi, 14 refund, satu kedai dan empat listing kekal.
