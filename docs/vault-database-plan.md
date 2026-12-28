# Fasa 4C.4 — Pelan database Vault

29 Disember 2026 · Pelan berdasarkan develop pada `bab60f24`. Fasa 4C.4B dipasang pada rarebits-staging sahaja. Bahagian selepas rekod pelaksanaan menerangkan sasaran reka bentuk termasuk kerja yang belum dilaksanakan.

Lihat [rekod 4C.5](vault-api.md) untuk API baca sahaja, had permintaan dan ujian HTTPS yang siap selepas asas ini.

## Rekod pelaksanaan 4C.4B

[Migration 99](../supabase/migrations/20261229000099_vault_catalog.sql) menambah dua jadual dengan RLS tertutup, view vault_candidates dan fungsi vault_stock serta vault_catalog dalam rarebits_internal. Hanya pemilik skema menjalankan ujian. Tiada hak aplikasi diberikan kepada anon, authenticated atau service_role. Tiada perubahan pada aliran jualan. RLS sengaja tiada polisi pengguna. Suis Plugin Center, akses penjual, penerbitan sebenar dan API Edge belum disambungkan.

- Katalog menyemak cap jari kandungan, SKU dan kumpulan sebelum memulangkan variasi. Perubahan harga dan baki dibaca semula. Harga alternatif dalam sen mesti positif dan selamat bagi integer JavaScript. Versi pertama tidak memulangkan imej. Sahkan asal media awam, naikkan versi cap jari dan minta kelulusan semula sebelum menambah imej.
- ID produk ialah ID listing kelihatan pertama mengikut UUID, dikira sebelum penomboran halaman. Variasi boleh merentasi halaman. API perlu menggabungkan variasi menggunakan ID produk dan mengendalikan perubahan ID apabila pilihan diterbitkan berubah. Had 100 variasi setiap panggilan.
- Jalankan `node --test <laluan-mutlak-ke-vault-catalog.mjs>` dari [makmal ujian](../tests/database/README.md) dengan skema sebelum 87. Fixture memuatkan 87–97 kemudian ujian memuatkan 99. Migration 98 khusus untuk Storage. [Probe SQL](../tests/database/vault-catalog.sql) memerlukan dua identiti rekaan dan mesti dijalankan dalam transaksi yang dibatalkan. Jangan jalankan terhadap production.
- Lulus 4 ujian Vault dan 11 regresi PGlite serta 6 senario persaingan transaksi PostgreSQL tempatan. Probe juga lulus di PostgreSQL tempatan dan staging. Ujian merangkumi dua pemilik, SKU sama, 20 variasi dengan 3 diterbitkan, perubahan kandungan, harga, sempadan halaman dan tempahan separa.
- Backup logik staging sebelum perubahan meliputi public, rarebits_internal, auth dan storage. Arkib boleh dibaca dan 106 baris items berjaya dipulihkan ke kluster tempatan sementara. Pemulihan ini hanya meliputi jadual item. Fail objek Storage tidak termasuk dalam dump.
- Staging tiada sejarah CLI. Selepas simulasi ROLLBACK, jalankan SQL 99 secara terus dalam satu transaksi dengan savepoint dan batalkan data probe sebelum COMMIT. SHA-256 fail SQL yang dipasang ialah `e3851bc936484d8771b98039e70c7784426cf83cfeafcff9b9fb772caf5f63f4`. Jangan ulang migration atau jalankan db push secara pukal. Selepas commit, 0 kedai, 0 listing, RLS aktif pada kedua-dua jadual. Kiraan 12 akaun, 106 item, 13 tempahan, 17 invois dan 13 wallet kekal.
- Sebelum 4C.5, pastikan API hanya diberi hak minimum melalui RPC terhad, semak akses silang penjual dengan sesi Auth sebenar dan uji cache. Sebelum production, lengkapi eksport dan pemulihan konfigurasi Vault ke akaun lain dengan pautan dinyahaktifkan. 4C.3B masih diperlukan sebelum penyambungan Preview.

## Keputusan dan skop

RareBits kekal sumber stok. Vault akan membaca katalog melalui API khusus. Penjual memilih item yang boleh dipaparkan. Tiada salinan stok, import pesanan lama atau penyegerakan dua hala dengan Hostinger Ecommerce. Jangan jual unit sama melalui dua checkout aktif.

Mulakan dengan katalog baca sahaja dalam makmal tempatan menggunakan data rekaan. Preview Hostinger masih terikat kepada store live. Tangguhkan sambungan Preview sehingga 4C.3B mengesahkan tiada permintaan ke perkhidmatan live. Ulang semakan selepas edit AI. Jika gagal, gunakan projek kosong tanpa Ecommerce. Jangan publish semasa ujian.

## Bukti daripada repo

| Sumber | Implikasi |
| --- | --- |
| Migration 93, guard_reservation_stock dan save_item_with_reservations | Kaunter items.quantity_reserved mencerminkan jumlah inventory_reservations. Simpan borang memadam baris yang tiada dalam p_holds. Tempahan web memerlukan perlindungan server sebelum checkout. |
| Migration 93–94, mark_invoice_as_paid | Pembayaran menyemak stok dengan kunci baris dan mengambil kira tempahan pelanggan. Status terjual mengatasi baki positif. RPC sedia ada memerlukan identiti penjual. |
| Migration 95, items_owner_sku_unique | SKU dinormalisasi mengikut pemilik dan boleh berubah. Item lama mungkin tiada SKU. |
| Migration 96–97, product_groups dan product_variants | Satu item boleh dipautkan kepada satu kumpulan. Item menyimpan harga dan kuantiti. Kumpulan menyimpan nama, gambar dan definisi atribut. |
| [Runtime plugin](../src/plugins/runtime/README.md) dan [sempadan plugin](development/PLUGIN_BOUNDARY_RULES.md) | Suis dalaman hanya mengawal pengurusan. Kekalkan penerbitan awam ketika plugin ditutup. Gunakan kawalan berasingan untuk menghentikan penerbitan. |
| [Persediaan Vault](vault-readiness.md) dan supabase/functions | Pemulihan ke akaun lain menukar UUID. Fungsi Edge sedia ada mengurus backup dan restore. API Vault belum tersedia. |

## Model minimum untuk katalog

Cadangan dua jadual dalam rarebits_internal. Satu kedai bagi satu penjual untuk percubaan. Semua rekod bermula tertutup. Jangan cipta kedai atau pautan secara automatik ketika migration.

| Jadual | Medan dan kekangan dicadangkan |
| --- | --- |
| vault_stores | id UUID PK, user_id UUID unik merujuk auth.users, public_id UUID rawak unik, state draft/active/paused (default draft), updated_at, unique(user_id,id). |
| vault_listings | id UUID rawak PK sebagai ID variasi awam, user_id, store_id, item_id, published boolean default false, price_sen bigint pilihan positif, approved_content_hash wajib jika published, updated_at. Unique(store_id,item_id). FK komposit (user_id,store_id) ke vault_stores dan (user_id,item_id) ke items. |

Padam item atau kedai menyingkirkan pautan katalog melalui ON DELETE CASCADE. Menyahterbit hanya menukar published supaya ID kekal. Tambah indeks (user_id,item_id) bagi FK dan (store_id,published,id) bagi halaman katalog. Tiada pemadaman berantai ke sejarah pesanan masa hadapan.

Satu listing mewakili satu item. Cantum dengan product_variants melalui (user_id,item_id), kemudian product_groups melalui (user_id,group_id). Kumpulkan selepas menapis listing. Item tunggal menggunakan ID listing sebagai kunci produk dan mempunyai satu variasi. Bagi kumpulan gunakan kunci produk awam berasingan yang stabil, misalnya UUID rawak dalam jadual pemetaan kumpulan jika URL produk kekal diperlukan. Untuk prototaip dua jadual, gunakan ID salah satu listing diterbitkan sebagai laluan detail dan cari adik-beradik diterbitkan pada server. Tiada jaminan URL kekal apabila listing tersebut ditutup. Jangan dedahkan ID dalaman atau bina pautan berdasarkan SKU.

Penerbitan memerlukan SKU sah, harga sah dan pratonton maklumat awam termasuk gambar serta atribut kumpulan. Menambah variasi baharu tidak menerbitkannya. Selepas gabungan atau perubahan kandungan bersama, perlukan pengesahan semula sebelum memaparkan kandungan baharu. Untuk melaksanakannya, simpan cap jari kandungan yang diluluskan pada listing ketika publish dan bandingkan ketika baca. Sertakan identiti kumpulan, nama, deskripsi, gambar, SKU dan atribut. Kecualikan stok dan harga dinamik. Jika berbeza, sorok sehingga diluluskan semula. Elak menerbitkan nota peribadi atau URL gambar peribadi.

## Kontrak bacaan

- Hanya kedai active dan listing published yang lulus semakan. Harga MYR dalam sen menggunakan price_sen atau items.selling_price × 100 secara numeric tepat. Tolak nilai kosong, tidak positif atau pecahan sen. RM125.00 menjadi 12500.
- Kira jumlah tempahan setiap item sebelum join variasi. Ikut [audit stok](../tools/inventory-readiness.sql). Jika status terjual atau kuantiti sifar tanpa tempahan, baki jualan sifar. Tanda untuk semakan jika terjual masih berbaki, status tidak sah, kuantiti negatif/kosong, jumlah tidak sepadan, baris tempahan tidak positif atau tempahan melebihi stok. Sekat jualan bagi semua konflik dan hantar sebab kepada penjual sahaja.
- Untuk data sah, baki = quantity − jumlah baris tempahan. Jangan tolak kaunter sekali lagi. Baki positif memberi Available walaupun sebahagian ditempah. Semua unit ditempah memberi Reserved. Stok habis memberi Sold. Konflik memberi Unavailable.
- Pulangkan hanya ID awam, nama, deskripsi diluluskan, gambar awam, atribut, harga sen, MYR, baki dan status. Jangan sertakan kos, lokasi rak, pelanggan, nota, UUID dalaman atau data wallet. Baca stok semasa setiap permintaan tanpa cache bersama. Muat semula apabila tab aktif dan sebelum tindakan cart. Paparan lama tidak menjamin stok.
- RLS dan REVOKE akses jadual terus daripada PUBLIC, anon dan authenticated. RPC pengurusan mengesahkan auth.uid() dan pemilikan pada server. Laluan baca Edge memanggil RPC terhad kepada peranan server dengan search_path tetap, nama objek penuh dan output eksplisit. Hadkan saiz halaman dan kadar permintaan. ID awam bukan bukti pemilikan. Tiada kunci pentadbir dalam pelayar.
- Plugin 4C.6 menggunakan src/plugins/vault, manifest, canManage dan /plugins/vault. Tiada mutasi terus kepada core. Sediakan tindakan Jeda kedai yang boleh dicapai selepas mengaktifkan semula pengurusan. Jeda menyekat bacaan awam dan checkout baharu tanpa memadam data.

## Syarat sebelum membenarkan transaksi

Tangguhkan jadual pesanan dan bayaran. Cart tidak mengunci stok. Sebelum checkout sebenar, bina adapter core yang berkongsi kunci item dengan jualan dalaman. Kunci semua item mengikut UUID dalam satu transaksi, sahkan kedai, harga dan kuantiti semula. Jika satu gagal, batalkan seluruh cart.

Tempahan checkout perlu identiti milik server dan tarikh luput. Kaitkan setiap baris dengan satu inventory_reservations supaya jualan dalaman mengambil kira unit terkunci sekali sahaja. Lindungi baris daripada pemadaman melalui p_holds, suntingan langsung, tuntutan oleh pelanggan bernama sama, pemadaman item dan pembatalan invois yang tidak berkaitan. Uji semua laluan ini sebelum mengaktifkan kunci web. Jika perlindungan gagal, kekalkan katalog baca sahaja.

Lepas atau gunakan kunci sekali sahaja dalam transaksi yang sama dengan perubahan status. Bayaran lewat selepas kunci terlepas perlu rekonsiliasi manual. Acara bertandatangan mesti sepadan dengan kedai, pesanan, MYR dan jumlah. Kunci unik per kedai untuk permintaan checkout, acara, pesanan, bayaran dan refund. Satu bayaran penuh menghasilkan satu invois dan satu kredit wallet melalui adapter core yang disahkan. Jangan menyamar sebagai penjual. Akaun pembeli Vault tidak mendapat akses penjual RareBits.

## Pelaksanaan dan ujian penerimaan

1. Semak sejarah migration dan skema staging. Uji migration tambahan dalam PostgreSQL tempatan dahulu. Sahkan backup dan pemulihan sebelum mengubah staging. Tiada perubahan production.
2. Uji dua penjual dengan SKU sama. Cuba pautan silang pemilik, akses terus tanpa sesi, akses penjual lain dan bacaan kedai draft/paused. Semua perlu ditolak atau tidak memulangkan data.
3. Uji item tunggal serta kumpulan 20 variasi dengan tiga diterbitkan. Pastikan hanya tiga kelihatan. Uji perubahan SKU, gabungan, unpublish, tutup plugin dan jeda kedai. Selepas restore ke pemilik baharu, jangan aktifkan pautan lama. Uji pemulihan metadata Vault secara berasingan sebelum release.
4. Uji A RM125 (1 bebas), B RM110 (1 ditempah), C RM95 (habis), 5 unit dengan 4 ditempah, kaunter bercanggah dan terjual dengan baki positif. Selepas tempahan dilepas, bacaan seterusnya mesti menunjukkan baki terkini. Tiada perubahan invois atau wallet.
5. Ulang ujian inventory-readiness, inventory-sku, product-groups dan reservation-race dalam [makmal database](../tests/database/README.md). Rekod hasil sebenar sebelum 4C.5. Untuk checkout kemudian, uji dua pembeli dan satu jualan kaunter berebut unit terakhir, permintaan berulang, tamat tempoh dan bayaran lewat.
6. Jika ujian gagal, jeda kedai dan tarik hak akses RPC Vault. Kekalkan data dan rekod audit. Uji semula aliran core tanpa plugin. Jangan undur migration stok atau pembayaran.
