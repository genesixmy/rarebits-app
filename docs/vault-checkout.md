# 4D.4 — Simulasi checkout Vault dan jualan walk-in

29 Disember 2026 · PostgreSQL sementara pada localhost. Tiada perubahan pada aplikasi, Supabase, Hostinger atau kaedah pembayaran.

## Keputusan

Ujian bermula dengan satu unit, dua invois draf, harga Vault RM31 dan harga kaunter RM25. Kedua-dua pembeli web menggunakan salinan tawaran yang sama daripada `vault_read_v1`. Setiap percubaan dijalankan dalam sesi PostgreSQL berasingan. Ujian menunggu sehingga semua sesi pesaing melaporkan `wait_event_type='Lock'` sebelum transaksi pertama membuat commit.

| Urutan | Hasil untuk unit terakhir | Wallet |
| --- | --- | --- |
| Checkout A dahulu, B dan satu invois walk-in menunggu | A mendapat satu tempahan. B dan bayaran kaunter ditolak. Kedua-dua invois kekal draf. | RM100 |
| Tempahan A tamat, proses pelepasan diulang | Satu unit kembali tersedia. Permintaan lama tidak mengunci semula stok. | RM100 |
| Dua permintaan serentak dengan ID yang sama | Satu tempahan sahaja. Pelepasan lama tidak mengganggunya. Pembatalan melepaskan unit. | RM100 |
| Walk-in dahulu, dua checkout dan invois kedua menunggu | Satu unit terjual. Ketiga-tiga pesaing ditolak. Percubaan semula daripada troli lama juga ditolak. | RM125, satu kredit |

Ujian lain menolak variasi berganda, kuantiti sifar, pertukaran harga, kedai dijeda dan penggunaan semula ID dengan kandungan berbeza. Jika baris kedua troli gagal, transaksi membatalkan tempahan pertama dan perubahan kaunter stok.

## Cara ulang

1. Gunakan [makmal skema tempatan](../tests/database/README.md) dengan Node 24, PGlite, schema.sql tanpa data dan pemasangan PostgreSQL lengkap pada PATH. Semak `initdb`, `pg_ctl`, `psql` dan fail `share/postgres.bki`.
2. Dari makmal, jalankan `node <laluan-mutlak-ke-tests/database/reservation-race.mjs>`. Skrip menyediakan kluster sementara, memuatkan skema ujian dan membuang kluster selepas ujian. Tiada URL database diperlukan.
3. Semak keputusan checkout dan keputusan sedia ada untuk tempahan, bayaran, SKU serta kumpulan produk. Ulang [ujian stok 4D.3](vault-stock.md) untuk jualan, pembalikan dan pemulangan.

## Batas dan langkah seterusnya

Mulai [4D.5](vault-checkout-holds.md), runner menggunakan migration 103. Catatan di bawah merujuk kepada 4D.4 pada commit `eb620add`.

Model SQL asal digunakan oleh [simulasi tempatan](../tests/database/vault-checkout.mjs) sahaja. Ia menggunakan kunci item mengikut UUID, membaca semula tawaran melalui `vault_page` dan mencipta baris `inventory_reservations` dalam satu transaksi. Jualan kaunter menggunakan `mark_invoice_as_paid` sebenar dengan identiti penjual rekaan. Model web berjalan sebagai pemilik kluster ujian tanpa JWT penjual. Jangan pasang model ini sebagai migration atau RPC.

Tempoh 10 minit ialah contoh ujian. Ujian mengundurkan masa luput rekod dan memanggil fungsi pelepasan secara eksplisit. Tiada proses automatik atau pembayaran web. Sebelum checkout sebenar, lindungi pemilikan tempahan web daripada suntingan inventori, pemadaman item dan invois lain. Uji pelepasan automatik dan rekonsiliasi bayaran lewat. Sahkan pengasingan Network dalam Preview Hostinger (4C.3B) sebelum sambungan laman. Katalog kekal baca sahaja.
