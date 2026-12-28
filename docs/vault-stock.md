# 4D.3 — Stok, tempahan dan pemulangan Vault

29 Disember 2026 · Ujian tempatan dan rarebits-staging. Tiada perubahan skema, kod aplikasi, Edge Function, Hostinger atau production.

## Skop

RareBits mengira stok bebas daripada kuantiti fizikal dan baris tempahan. Kaunter quantity_reserved menyemak konsistensi. Baki positif masih boleh dijual apabila sebahagian unit ditempah. Konflik data menyekat jualan melalui status Unavailable. [API](vault-api.md) membaca stok semasa permintaan. Halaman yang sudah terbuka perlu memuat semula data. Membaca katalog atau memasukkan produk ke troli tidak mengunci stok.

## Ujian HTTPS staging

Gunakan satu identiti Auth rekaan baharu pada projek ujian sahaja. Pastikan kiraan awal direkodkan. Cipta satu item baharu dua unit, kos RM10, harga RareBits RM25. Sediakan kedai sendiri dan luluskan variasi dengan harga Vault RM31. Aktifkan kedai ujian itu sahaja.

Pada setiap baris, bandingkan bacaan katalog dan pertanyaan variant melalui Edge Function dengan vault_inventory_v1 bagi penjual. Semak harga Vault kekal 3100 sen dan jumlah wallet Business berubah mengikut harga invois walk-in. Jadual menunjukkan hasil sebenar. Perubahan wallet diukur daripada baki permulaan.

| Langkah | Status Vault | Unit bebas | Perubahan wallet |
| --- | --- | ---: | ---: |
| Sediakan invois draf satu unit | Available | 2 | RM0 |
| Tempah kedua-dua unit, cuba bayar draf lama | Reserved | 0 | RM0 |
| Kurangkan tempahan kepada satu unit | Available | 1 | RM0 |
| Bayar invois walk-in satu unit | Reserved | 0 | +RM25 |
| Pulangkan unit itu secara fizikal | Available | 1 | RM0 |
| Lepaskan tempahan asal | Available | 2 | RM0 |
| Dua invois walk-in meminta dua unit setiap satu secara serentak | Sold | 0 | +RM50 |
| Pulangkan satu unit | Available | 1 | +RM25 |
| Pulangkan unit terakhir | Available | 2 | RM0 |

Simpanan tempahan menggunakan save_item_with_reservations. Invois dicipta dengan shipping_method walk_in tanpa penghantaran. Dua permintaan mark_invoice_as_paid menerima ralat stok tidak cukup yang dijangka, iaitu draf semasa semua unit ditempah dan invois kedua yang kalah dalam persaingan. Selepas pulangan pertama, ID tempahan asal masih sama. Bayaran dan pulangan berganda ditolak. Selepas akaun rekaan dibersihkan, kiraan kembali kepada 12 akaun, 106 item, 13 tempahan, 17 invois, 13 wallet, 45 transaksi, 14 refund, satu kedai dan empat listing.

## Ulang ujian tempatan

Gunakan [makmal database](../tests/database/README.md) dan salinan skema tanpa data. Dari direktori makmal, jalankan Node dengan laluan mutlak ke fail dalam tests/database.

1. Jalankan `node --test` dengan vault-stock.mjs, vault-catalog.mjs, invoice-smoke.mjs dan product-groups.mjs. Fixture memuatkan migration Vault 99–102 dan Storage rekaan. Jangan muatkan fixture ke Supabase.
2. Jalankan `node <laluan-mutlak-ke-reservation-race.mjs>` secara berasingan. Sediakan initdb, pg_ctl dan psql pada PATH. Runner mencipta kluster sementara. Dua sesi PostgreSQL mesti bertindih dan menunggu kunci sebenar. Semak perebutan tempahan, bayaran semasa unit terakhir ditempah dan dua jualan terhadap satu unit. Hanya satu kredit jualan dan satu pengurangan stok dibenarkan. Bandingkan ketiga-tiga bacaan Vault selepas commit.
3. Pastikan goodwill tidak menambah stok, pembelian menggunakan tempahan sendiri tidak mengurangkan unit bebas dua kali dan pembalikan pembayaran mengembalikan ID tempahan yang sama.

## Batas ujian

Pembelian serentak yang diuji menggunakan laluan invois RareBits. Checkout Vault belum mempunyai operasi kunci stok. Fasa berikutnya perlu mensimulasikan percubaan membeli daripada paparan lama dan jualan kaunter secara serentak. Jangan aktifkan jualan laman web atas dasar keputusan ujian bacaan sahaja. Pemisahan Preview Hostinger 4C.3B juga masih belum disahkan.
