# 4I.1 — Satu kedai bagi setiap penjual, beberapa alamat bagi setiap kedai

31 Disember 2026 · Audit RareBits `f0ad206c` dan [Vault `45b2850`](https://github.com/genesixmy/vault-app/tree/45b2850). Reka bentuk untuk 4I.2–4I.7. Belum ada perubahan skema, pelayan, DNS atau hosting dalam 4I.1.

## 4I.7 — Ujian empat kedai serentak

2 Januari 2027 · PostgreSQL 18 tempatan. [Arahan ujian](../tests/database/README.md#four-shop-concurrency-4i7) menggunakan data rekaan dan acara simulasi. Tiada perubahan pada Supabase, Stripe, DNS atau hosting.

Ujian awal menemui kunci seluruh jadual invois ketika menjana nombor. Jualan kedua menunggu sehingga had ujian 15 saat kerana ujian sengaja menahan transaksi pertama. [Migrasi 127](../supabase/migrations/20270102000127_invoice_number_lock.sql) menukar kunci tersebut kepada kunci transaksi bagi setiap penjual. Sisipan invois bernombor `RB-INV-` menggunakan kunci yang sama. Nombor sedia ada, format, zon waktu dan semakan pemilik dikekalkan.

| Kedai | Senario | Jualan | Dipulangkan | Baki awal | Baki akhir | Baki unit |
|---|---|---:|---:|---:|---:|---:|
| 1 | Dibayar | RM31 | RM0 | RM100 | RM131 | 0 |
| 2 | Bayaran balik separa | RM62 | RM5 | RM200 | RM257 | 0 |
| 3 | Bayaran balik penuh | RM93 | RM93 | RM300 | RM300 | 0 |
| 4 | Dibatalkan | RM0 | RM0 | RM400 | RM400 | 4 |

Empat penjual menggunakan SKU, pembeli dan ID permintaan yang sama. Sebelum ujian nombor invois tambahan, semakan mendapati tiga invois, lima transaksi, dua rekod bayaran balik dan tiada tempahan aktif. Bayaran balik sahaja tidak memulangkan barang ke stok.

**Had ujian.** Permintaan manual yang menjana nombor dan menyimpan dalam dua panggilan masih boleh bertembung jika nombor telah digunakan antara panggilan. Kekangan unik setiap penjual menolak nombor berganda. Ujian empat kedai menilai pertindihan transaksi database. Ujian pelayar dua kedai menggunakan respons simulasi. Ujian penuh melalui HTTPS di staging masih diperlukan.

## 4I.6C — Troli dan tempahan mengikut kedai

2 Januari 2027 · Makmal tempatan sahaja. Gunakan [migrasi 126](../supabase/migrations/20270102000126_vault_checkout_origins.sql) selepas 121–125 dalam transaksi. Belum dipasang pada Supabase.

- Direktori menentukan kedai, hos utama dan revisi alamat. Pelayan mengasingkan akses troli dan pembeli. Pelayar hanya menyimpan pengecam sementara dan label item dalam tab. Troli biasa masih dalam memori.
- RPC sebut harga dan pesanan menerima hos serta revisi daripada pelayan. Kedai tanpa pemetaan kekal serasi dengan parameter lama. Selepas alamat berubah, tempahan lama tidak boleh dituntut semula dengan revisi baharu. Stok kekal ditempah sehingga tempoh asal tamat. Pastikan tugas luput tempahan berjalan sebelum hosting.
- Selepas pesanan disahkan, gunakan RPC pesanan untuk status dan pembatalan supaya semakan pembeli kekal berkuat kuasa. Panggilan terus peranan perkhidmatan kepada `vault_checkout_v1` dan `vault_checkout_order_v1` ditutup. Semak pemanggil lama sebelum pemasangan.
- Ujian PGlite dalam `tests/database/seller-access.mjs` menggunakan dua penjual dengan SKU, identiti pembeli dan ID permintaan yang sama. Ujian memeriksa campuran variasi, perubahan alamat, pelepasan stok, pemilikan invois, transaksi, baki dan sejarah pesanan. Rekod penyedia rekaan hanya dimasukkan oleh pemilik pangkalan data ujian dan transaksi dibatalkan selepas ujian. Tiada akses acara baharu diberikan.
- Ujian pelayar Vault menggunakan respons simulasi untuk tempahan dan identiti. Ujian SQL menggunakan migrasi sebenar secara berasingan. Ujian sambungan terus ke Supabase melalui HTTPS masih belum dijalankan. Bayaran kekal dimatikan dalam makmal berbilang kedai.

## 4I.6B — Login dan jemputan mengikut kedai

2 Januari 2027 · Ujian tempatan sahaja. [Migrasi 125](../supabase/migrations/20270101000125_vault_buyer_origins.sql) belum dipasang pada Supabase. Tetapan Google dan alamat kembali staging kekal di port 3101.

- **Sesi.** Pelayan makmal Vault menggunakan konteks daripada direktori bagi setiap permintaan. Satu pengendali menyimpan cabaran dan sesi berasingan untuk asal, ID awam dan revisi kedai. Semakan diulangi selepas pengesahan dan sebelum memulangkan pesanan. Pelayar menyimpan pengenal sesi sementara mengikut kedai dan revisi dalam tab serta asal yang sama. Metadata halaman hanya membantu mengesan halaman lapuk. Ia tidak membuktikan identiti.
- **Perubahan alamat.** Tindakan menutup kedai yang mempunyai alamat menaikkan revisi. Setiap perubahan revisi alamat termasuk perubahan domain kedua membatalkan sesi terdahulu dan meluputkan jemputan yang belum ditebus. Penjual perlu mengeluarkan pautan baharu. Permintaan telefon yang telah dikemukakan untuk kelulusan penjual dan pelanggan yang sudah dipautkan dikekalkan. Tiada perubahan pada rekod jualan.
- **Jemputan.** Fungsi penjual menyemak revisi ketika mengeluarkan token dan mendapatkan hos utama daripada direktori. Versi lapuk membatalkan transaksi, termasuk sebarang penggantian token. Paparan staging satu kedai menyekat penjanaan untuk kedai beralamat. Pembina URL makmal memerlukan hos `.test` dan port ujian yang dinyatakan secara eksplisit. Tiada pautan sebenar atau mesej WhatsApp dihantar.
- **Akses pelayan.** Gateway membekalkan hos dan revisi yang telah disahkan kepada RPC v2 untuk kedai beralamat. Database mengunci kedai dan memeriksa pemetaan sekali lagi dalam transaksi pemautan atau bacaan pesanan. Akses API terus ke fungsi pembeli v1 ditutup. RPC v2 tanpa konteks alamat hanya digunakan untuk kedai tanpa pemetaan. Semakan identiti dan kelulusan telefon sedia ada kekal.
- **Bukti.** Ujian PGlite menggunakan migrasi sebenar dan pengguna rekaan. Ujian Edge menggunakan permintaan simulasi. Ujian pelayar di Vault menggunakan dua kedai pada satu pelayan dengan jawapan Google, Supabase dan pesanan rekaan. Header Fetch Metadata disimulasikan dalam skrip ujian HTTP sahaja. Port 3101 diuji dengan pintasan permintaan login tanpa e-mel sebenar.
- **Sebelum hosting.** Adapter berbilang kedai masih terhad kepada makmal. Sediakan pengesahan saluran pelayan ke Edge, konfigurasi alamat kembali HTTPS bagi setiap domain, penjanaan pautan penjual HTTPS dan pengurusan sesi merentas proses. Semak pemanggil lama RPC serta hak akses sebelum pemasangan. Uji login Google sebenar, pautan e-mel dan kelulusan penjual pada HTTPS terasing sebelum pelancaran.

## 4I.6A — Dasar wang penjual dan pengasingan Sandbox

RareBits mengurus produk, stok, pelanggan, pesanan, invois dan rekod jualan. Komisen RareBits atas jualan ialah **0%**. Tiada caj aplikasi, pemotongan hasil jualan, akaun kutipan bersama, baki yang boleh ditebus, pemindahan antara penjual atau kawalan bayaran keluar. Yuran pembekal pembayaran adalah perkara berasingan. Tiada keputusan harga langganan dibuat dalam fasa ini.

- **Penjual** ialah pihak yang menjual kepada pelanggan dan mengurus akaun pembayarannya sendiri. Maklumat bank, arahan pengeluaran, kelulusan refund serta pertikaian diurus melalui penyedia pembayaran. RareBits tidak meminta kunci rahsia penjual.
- **RareBits** menyelaraskan rekod selepas menerima pengesahan daripada sumber yang sah. Wallet ialah rekod perakaunan. Merekod refund tidak menghantar wang atau membuktikan barang telah diterima semula. Bayaran keluar ke bank tidak boleh dikira sebagai jualan baharu. Payout automatik dalam Wallet di luar skop.
- **Kedai tanpa sambungan yang diluluskan** kekal boleh mengurus katalog. Jangan beralih kepada akaun platform atau kedai lain. Jangan tandakan pesanan dibayar berdasarkan halaman kejayaan. Apabila semakan gagal, hentikan checkout baharu dan asingkan rekod yang meragukan untuk semakan.
- **Sebelum pertimbangan live**, sahkan identiti penjual sebagai penjual berdaftar untuk transaksi, caj penyedia dan pertikaian, tanggungjawab baki negatif dan kawalan akaun melalui konfigurasi serta terma penyedia sebenar. Jangan aktifkan aliran yang memerlukan RareBits memegang wang atau menjamin kerugian penjual. Jika syarat ini tidak dapat dipastikan, kekalkan pengurusan produk sahaja. Keputusan reka bentuk ini tidak menghapuskan tanggungjawab RareBits sendiri. Rujuk [Stripe SaaS](https://docs.stripe.com/connect/saas) dan [tanggungjawab risiko](https://docs.stripe.com/connect/risk-management).

### Pelaksanaan dan had ujian

[Migrasi 124](../supabase/migrations/20270101000124_vault_demo_scope.sql) mengehadkan laluan Stripe Sandbox asal kepada satu pasangan kedai dan pemilik rekaan. Tiada akaun penjual sebenar atau pemindahan dana. Kedai kedua tidak boleh menggunakan laluan itu. Hanya pemeriksa pelayan mempunyai akses ke RPC awam berkaitan. Laluan rekod lama yang lebih umum tidak lagi boleh dipanggil terus oleh peranan API.

- Pemasangan kosong menolak semua kedai. Fungsi [checkout ujian](../supabase/functions/vault-checkout-test/handler.ts) menyemak kesediaan dengan pangkalan data. Semakan gagal atau kedai dijeda menutup pilihan bayaran. Pelayan menyemak semula semasa membuka dan mengikat sesi.
- Penutupan checkout tidak memadam identiti asal. Status, notifikasi bayaran lewat dan refund yang disahkan masih dipadankan dengan pesanan ujian terdahulu. Pemprosesan berulang diuji dalam [makmal SQL](../tests/database/seller-access.mjs).
- **Belum dipasang pada Supabase.** Sebelum sebarang pemasangan staging, semak semua pemanggil RPC lama, sandarkan skema dan padankan sejarah sesi dengan kedai demo asal. Kekalkan pasangan asal secara atomik ketika pemasangan untuk mengelakkan gangguan pada webhook tertunda. Jika sejarah tidak boleh dipadankan dengan satu kedai, jangan pasang. Jangan gunakan migrasi ujian ini sebagai pendaftaran penjual production.
- Pengesahan masa depan untuk beberapa penjual perlu mengikat penyedia, mod, akaun, pesanan dan sesi secara kekal. Kunci pendua mesti diasingkan mengikut akaun dan mod. Jangan tentukan pemilik transaksi daripada hos semasa, metadata pelayar atau ID kedai yang dihantar pelanggan. Endpoint Sandbox sedia ada menolak acara akaun bersambung.

## 4I.5 — Simulasi pengesahan domain

1 Januari 2027 · Gunakan versi terkini migrasi 121, 122 dan 123 bersama pada pangkalan data sementara kosong yang sudah mempunyai skema asas ujian. Definisi 121 dan 122 yang belum dipasang telah dikemas kini untuk menyimpan dan menyemak tempoh sah. Tiada perubahan Supabase, DNS, TLS atau Hostinger. Semua nama hos dan jawapan rangkaian ialah rekaan.

[Pemeriksa simulasi](../tests/database/vault-check-fixture.mjs) hanya menggunakan hos `.test`. Ia memadankan sasaran rekaan `hosting.shop.test` serta nama hos, tanda kepercayaan dan tarikh luput sijil rekaan. Ia tidak membuat pertanyaan rangkaian atau mengesahkan sijil sebenar. Jangan gunakan nama sasaran ujian dalam DNS.

[Fungsi dalaman 123](../supabase/migrations/20270101000123_vault_domain_checks.sql) menerima ID domain, nama hos tepat, revisi, masa pemerhatian, hash bukti, keputusan sasaran dan tempoh sijil daripada pemeriksa yang dipercayai. Tiada peranan API boleh menghantar keputusan. Fungsi mengunci kedai dahulu, membaca semula keadaan dan menolak keputusan lama atau bercanggah. Pemeriksa mesti mengulang semakan dari awal selepas konflik.

| Keadaan | Kesan |
|---|---|
| Kod TXT lama, salah atau luput sebelum tuntutan pertama | Tiada pengaktifan. Kod luput boleh diganti selagi tuntutan belum dilepaskan. |
| Pemilikan sah, sasaran salah atau sijil belum sah | Tab Domain membezakan masalah DNS daripada sijil. Laluan awam disekat. |
| Semakan lengkap | Tempoh laluan ialah yang lebih pendek antara baki hayat sijil dan 24 jam dari pemerhatian. Kedai mesti aktif. |
| Semakan tergendala | Tiada lanjutan. Selepas tempoh sah, hos masuk dan alamat utama masing-masing perlu disahkan semula sebelum digunakan. |
| Sijil atau sasaran gagal semasa semakan semula | Domain kembali ke keadaan disahkan tanpa akses awam. Pilihan utama tersuai dibatalkan. Pulih selepas semakan berjaya tanpa mengambil semula pilihan utama. |
| Bukti TXT yang pernah disahkan hilang atau berubah secara muktamad | Domain dikuarantin dan kekal ditempah. Penjual tidak boleh mengaktifkan atau menuntutnya semula. Alamat platform hanya berfungsi jika masih sah. |

Kod tuntutan pertama sah 24 jam. Selepas digunakan, hash yang sama digunakan untuk memeriksa kewujudan berterusan rekod TXT. Kegagalan rangkaian tidak boleh dilaporkan sebagai kehilangan bukti. Dalam simulasi, hash kosong bermaksud ketiadaan yang disahkan dan NULL pada domain tersuai bermaksud keputusan tidak lengkap. Alamat platform tidak menggunakan TXT penjual.

**Had sebelum hosting.** Tempoh pemerhatian lima minit dan tempoh sah maksimum 24 jam ialah tetapan ujian. Sediakan pemeriksa DNS dan sijil sebenar dengan kawalan akses, had permintaan, jadual semakan awal, pemantauan kegagalan, prosedur kuarantin dan semakan pemilik secara manual sebelum 4J. Jangan berikan akses fungsi dalaman kepada pelayar. Integrasi pembeli dan pembayaran berbilang kedai kekal dalam 4I.6.

**Ujian tempatan.** PGlite meliputi 45 senario sesi dan data termasuk tuntutan, luput dan kuarantin. PostgreSQL 18 menguji pembaharuan TXT dan pertukaran alamat utama serentak. Ujian Vault menggunakan RPC alamat dengan sesi penjual simulasi pada dua kedai. Tab Domain turut diuji dengan respons rekaan pada lebar 390 dan 1440 piksel. Laluan pengurusan kekal di bawah kawalan plugin sedia ada.

## 4I.4 — Kawalan penjual

Tab **Domain** dalam **Kedai Online → Pengurusan Kedai** tersedia selepas kedai dicipta. Mengurus alamat tidak membuka kedai Draf atau mengaktifkan semula kedai yang dijeda. Menutup plugin hanya menyekat pengurusan dalaman.

- Migrasi 121 yang belum dipasang kini memulangkan `suffix` untuk pratonton alamat penuh. Tiada domain induk dalam kod pelayar. Jika API belum dipasang, tab menawarkan percubaan semula. Jika suffix belum ditetapkan, tindakan perubahan dilumpuhkan.
- Semak nama pendek sebelum mengesahkan tempahan sekali sahaja. Domain sendiri memerlukan alamat platform terlebih dahulu. Salin kod TXT apabila dipaparkan. Kod tidak disimpan dalam cache pertanyaan. Menjana kod baharu membatalkan kod lama. Pengesahan pemilikan dan sijil akan disimulasikan dalam 4I.5.
- Hanya alamat aktif boleh dipilih sebagai utama. Alamat platform dilindungi. Penanggalan domain utama mengembalikan pilihan kepada alamat platform. Jika alamat itu belum aktif, tiada laluan awam. Versi dalam dialog digunakan ketika menyimpan. Konflik memuatkan semula senarai untuk semakan penjual.
- Ujian komponen dalam Edge pada lebar 390 dan 1440 piksel menggunakan respons rekaan. Ujian sesi dan kontrak SQL menggunakan PGlite sementara. Tiada pemasangan Supabase atau perubahan DNS.

## 4I.3 — Penghalaan domain tempatan

1 Januari 2027 · [Migrasi 122](../supabase/migrations/20270101000122_vault_host_resolution.sql) menambah `public.vault_resolve_host_v1(p_host text)` untuk pelayan. Hanya `service_role` antara peranan API mendapat akses. Vault tidak menerima kunci pentadbir. Migrasi 121 dan 122 masih tempatan.

- Fungsi menerima hos ASCII huruf kecil tanpa port. Hasil ialah `public_id`, `hostname`, `primary_host` dan `revision`. Satu bacaan menyemak alamat masuk, status kedai, konfigurasi platform dan alamat utama aktif milik kedai yang sama. Alamat platform dipilih apabila pilihan domain sendiri kosong. Tiada pemetaan sah menghasilkan SQL NULL.
- [Pelayan ujian Vault](https://github.com/genesixmy/vault-app/blob/develop/server/domains.mjs) menyemak hos setiap permintaan tanpa cache. Hos yang tidak tersedia memberi 404. Direktori gagal, respons rosak atau carian melebihi tiga saat memberi 503. Hanya GET dan HEAD untuk halaman awam tertentu tanpa query boleh dialihkan sementara. Semua pengalihan mengosongkan fragmen.
- [Ujian pelayar](https://github.com/genesixmy/vault-app/blob/develop/tests/domains.mjs) menggunakan migrasi sebenar dalam PGlite, dua profil dan katalog rekaan serta pembaca Edge simulasi. Ujian mengesahkan harga dan gambar pada lebar 390 dan 1440 piksel, menolak gambar kedai lain, menukar alamat utama dan menjeda satu kedai. Pembaca menolak konteks lama. PostgreSQL 18 sementara turut menguji fungsi selepas tuntutan alamat serentak.
- Pelayan 4H kekal terikat pada satu kedai staging. Sebelum trafik berbilang kedai dibenarkan, sediakan saluran pelayan ke Edge yang disahkan dan ulang semakan konteks dalam Edge sebenar. Sesi, jemputan dan operasi pembelian berbilang kedai kekal dalam skop 4I.6. Tiada DNS, TLS, domain live atau data Supabase diubah.

## 4I.2 — Keputusan pelaksanaan tempatan

1 Januari 2027 · [Migration 121](../supabase/migrations/20270101000121_vault_addresses.sql) diuji dalam PGlite dan PostgreSQL 18 sementara sahaja. Belum dipasang pada Supabase. Bahagian 4I.1 di bawah kekal sebagai rekod reka bentuk.

- Tiada domain induk lalai. Operator menyediakan satu rekod persekitaran dalam `rarebits_internal.vault_address_settings`. Makmal menggunakan `shop.test`. Jika belum dikonfigurasi, senarai tetap boleh dibaca dan perubahan ditolak. Tiada alamat dicipta untuk kedai sedia ada. Jangan tukar suffix dengan mengedit tetapan sahaja selepas alamat ditempah.
- Penjual yang mempunyai kedai memanggil `public.vault_addresses_v1(p_action, p_revision, p_value, p_domain)`. Kedai dipilih melalui sesi penjual. Parameter pilihan yang tidak berkenaan mesti kosong. Semua perubahan memerlukan nombor revisi terkini. Muat semula senarai selepas konflik. Akses terus ke jadual dan fungsi dalaman ditutup.
- Slug 3–40 aksara dinormalkan kepada huruf kecil, disemak terhadap senarai nama sistem dan ditempah sekali. Perubahan slug dan pertukaran pemilik ditangguhkan. Setiap hos tersuai menerima tuntutan berasingan. Nama hos DNS ASCII sahaja diterima dalam versi ini. Alamat yang belum aktif tidak boleh digunakan untuk trafik awam.

| Tindakan | Parameter tambahan | Hasil |
|---|---|---|
| `list` | Tiada | Status konfigurasi, slug, revisi, pilihan domain utama dan senarai alamat kedai. Revisi awal 0. |
| `reserve` | Nama pendek dalam `p_value` | Simpan slug dan hos platform dalam satu transaksi. Status awal pending. Kedai Draf kekal Draf. |
| `add` | Hos dalam `p_value` | Cipta tuntutan domain tersuai dan cabaran 24 jam. |
| `renew` | UUID dalam `p_domain` | Ganti cabaran pending. Hanya hash disimpan. Bukti asal hanya dipulangkan semasa add atau renew. |
| `primary` | UUID dalam `p_domain` | Pilih hos aktif milik kedai. Pilihan platform diwakili oleh `primary_domain_id` kosong. |
| `detach` | UUID dalam `p_domain` | Lepaskan tuntutan yang belum pernah disahkan atau kuarantin domain yang sudah disahkan. Alamat platform dilindungi. |

Keputusan berjaya direkodkan tanpa bukti TXT. Perubahan status domain turut menaikkan revisi. Kehilangan status aktif membatalkan pilihan utama tersebut. Dalam 4I.3, alamat platform hanya boleh menjadi laluan gantian jika aktif dan kedai diterbitkan. Jika tiada laluan sah, hentikan penyajian. Jangan pilih kedai lain.

**Had semasa.** Pengesahan DNS dan TLS masih disimulasikan dalam ujian. Fungsi dalaman `expire_vault_domain_claims()` melepaskan sehingga 100 tuntutan pending yang luput dan belum disahkan bagi setiap panggilan. Tiada penjadual dipasang. Sebelum hosting, sediakan pemeriksa yang mengunci kedai dahulu, had tuntutan, jadual luput, kawalan pertukaran pemilik dan prosedur penutupan kedai. FK alamat menghalang pemadaman kedai yang masih mempunyai rekod alamat. Kuarantin tidak dilepaskan secara automatik.

**Bukti.** [Ujian sesi dan alamat](../tests/database/seller-access.mjs) lulus 39 senario termasuk pembatalan pemasangan dan pemasangan semula, akses penjual, penukaran cabaran, pilihan utama dan kuarantin. [Ujian dua sambungan](../tests/database/vault-address-race.mjs) mengesahkan satu pemenang bagi slug dan domain yang sama, konflik tab lama dan tiada rekod separa. Ujian persaingan menggunakan dua penjual rekaan dengan semakan sesi simulasi. Ujian PGlite menggunakan fungsi sesi sebenar dengan identiti rekaan.

## Pengalaman penjual

Penjual memilih nama pendek seperti `vault` sekali sahaja dalam **Kedai Online → Pengurusan Kedai → Domain**. Paparkan alamat percuma, status domain sendiri, alamat utama dan tindakan yang sesuai. Gunakan nama dan maklumat kedai yang sedia ada. Jangan minta penjual menyalin tetapan stok, harga atau penghantaran.

Contoh di bawah hanya menggunakan data rekaan dalam ujian tempatan. Tiada domain sebenar diperlukan.

| Alamat | Kedai | Hasil apabila kedai aktif |
|---|---|---|
| `vault.test` | A | Alamat percuma dan alamat utama asal |
| `koleksi.test` | A | Domain sendiri yang boleh dijadikan utama selepas disahkan |
| `kedai-ali.test` | B | Katalog, pelanggan dan pesanan B |
| `tiada.test` | Tiada | 404 tanpa data kedai |

Jika A memilih `koleksi.test` sebagai utama, lawatan biasa ke `vault.test/store` beralih ke `koleksi.test/store`. Semua data A kekal. Pembeli mungkin perlu log masuk semula pada alamat baharu. Jangan pindahkan sesi melalui URL. B tidak terjejas.

Kekalkan satu tema Vault. Tangguhkan pemilihan domain induk, DNS sebenar, pembelian, pelan langganan dan pelancaran. Jangan ambil alih alamat sedia ada atau sambungkan kedai Hostinger Ecommerce. Nama domain induk mesti datang daripada konfigurasi persekitaran.

## Apa yang sudah ada

| Bukti | Implikasi |
|---|---|
| [99](../supabase/migrations/20261229000099_vault_catalog.sql), [101](../supabase/migrations/20261229000101_vault_management.sql) | `vault_stores.user_id` unik. Satu penjual boleh mempunyai satu kedai. `id` dalaman dan `public_id` awam ialah UUID berlainan. Status kedai ialah `draft`, `active` atau `paused`. |
| [103](../supabase/migrations/20261229000103_vault_checkout_holds.sql), [104](../supabase/migrations/20261229000104_vault_orders.sql), [105](../supabase/migrations/20261229000105_vault_buyers.sql), [108](../supabase/migrations/20261229000108_vault_website_publication.sql) | Listing dan profil merujuk `store_id → id`. Tempahan dan pesanan menggunakan `(shop, request_id)`, dengan `shop → public_id`. Pembeli unik mengikut `(shop, issuer, subject)`. Kekalkan semua kunci ini. |
| [Pelayan Node](https://github.com/genesixmy/vault-app/blob/45b2850/server/runtime.mjs) dan [HTTP](https://github.com/genesixmy/vault-app/blob/45b2850/server/http.mjs) | Satu konfigurasi dan satu set pengendali semasa proses bermula. Profil `vault-demo`, satu hos loopback, port 3101 atau 4102. Sesi dan had permintaan berada dalam memori. Menambah DNS sahaja belum memilih kedai. |
| [Katalog](../supabase/functions/vault-catalog/handler.ts), [profil dan checkout](../supabase/functions/vault-store-staging/handler.ts), [pembeli](../supabase/functions/vault-buyer/handler.ts) | API katalog menerima ID kedai awam. Perantara dan pembeli masih dipadankan dengan satu `VAULT_BUYER_STORE`. Kekalkan semakan sedia ada sehingga penggantinya mengesahkan pemetaan di pelayan. |
| [Jemputan](../src/plugins/vault/Invitations.jsx), [pautan](../src/plugins/vault/invitations.js), [kelulusan](../supabase/migrations/20261231000120_vault_buyer_approval.sql) | UI semasa menyemak penjual tempatan pada port 3002 dan satu ID kedai. Pautan menggunakan port 3101. Token dan kelulusan di pangkalan data sudah terikat kepada kedai. |
| [Stripe Sandbox](../supabase/functions/vault-checkout-test/handler.ts), [webhook](../supabase/functions/vault-stripe-test/index.ts), [117](../supabase/migrations/20261230000117_vault_stripe_events.sql) | URL kembali masih tempatan. Webhook menghantar satu kedai tetap. Lejar 104 mengandaikan satu akaun Stripe ujian. Binaan Node 4H tidak mengaktifkan bayaran. |

## 4I.2 — Kontrak data yang dicadangkan

Letakkan data baharu dalam `rarebits_internal`. Kekalkan kedai sedia ada walaupun belum mempunyai alamat. Jangan cipta slug automatik daripada nama pelanggan atau nama kedai. Tiada penerbitan tersirat untuk kedai Draf.

| Rekod | Medan penting | Kekangan |
|---|---|---|
| `vault_store_addresses` | `store_id`, `slug`, `primary_domain_id` boleh kosong, `revision` | Satu baris bagi setiap ID dalaman kedai. Slug unik dalam persekitaran. Kosong bagi domain utama bermaksud guna alamat platform. |
| `vault_domains` | `id`, `store_id`, `hostname`, `kind`, `state`, `verified_at`, `tls_ready_at`, `updated_at` | Satu ruang nama unik bagi semua hos platform dan tersuai yang dinormalkan. FK komposit bagi pilihan utama mesti merujuk domain kedai yang sama. Maksimum satu alamat platform semasa bagi setiap kedai. |
| `vault_domain_challenges` | `domain_id`, bukti pengesahan, masa luput, masa digunakan | Pengesahan DNS berasingan untuk setiap hos. Permintaan belum disahkan tamat tempoh. Cabaran diganti apabila dijana semula. |
| Log perubahan | ID kedai dan domain, pelaku, tindakan, masa, keputusan | Tiada rahsia, pautan jemputan, maklumat pelanggan atau token sesi. |

- Cadangan awal slug ialah 3–40 aksara ASCII huruf kecil, angka dan sengkang dalaman. Simpan satu label sahaja. Asingkan nama sistem seperti `www`, `app`, `api`, `admin`, `auth`, `help`, `staging` dan ruang nama persekitaran. Nama kedai yang dipaparkan boleh berubah secara bebas.
- Simpan slug berasingan daripada domain induk. Hasilkan hos platform daripada slug dan konfigurasi semasa dalam transaksi sama. Perubahan domain induk memerlukan semakan konflik, persediaan alamat baharu dan tempoh peralihan untuk alamat lama.
- Normalisasikan hos kepada huruf kecil. Untuk keluaran awal, terima nama DNS ASCII yang sah sahaja. Tolak URL penuh, port, path, wildcard, alamat IP, nama sistem serta subdomain milik platform sebagai tuntutan domain sendiri. Port ujian dipadankan secara berasingan. Hos akar dan `www` masing-masing memerlukan pemetaan.
- Keadaan domain sendiri bergerak daripada `pending` kepada `verified`, kemudian `active` selepas semakan pemilikan, sasaran hos dan TLS. Rekod platform hanya aktif selepas laluan platform tersedia. Ujian tempatan menggunakan simulasi. Hanya pemeriksa pelayan boleh mengesahkan pemilikan dan TLS.
- Jika domain hilang pengesahan, hentikan penyajian pada hos itu. Tukar pilihan utama secara atomik kepada alamat platform yang masih aktif jika tersedia. Kekalkan rekod lama dalam kuarantin dan sahkan semula sebelum guna semula. Jangan lepaskan hos apabila penjual hanya menutup plugin. Pertukaran pemilik mesti membatalkan sesi dan jemputan yang masih boleh digunakan pada alamat lama serta mempertimbangkan pautan lama.
- Kunci rekod kedai semasa menukar alamat, bandingkan `revision`, naikkan versi pada setiap perubahan dan biarkan kekangan unik memutuskan tuntutan serentak. Satu tuntutan berjaya, satu lagi menerima konflik tanpa butiran penjual lain. Simpan slug dan rekod hos secara atomik. Gunakan FK tertunda atau semakan transaksi untuk memastikan domain utama aktif dan dimiliki kedai itu.
- RLS ditutup secara lalai. RPC penjual menggunakan `seller_session_v1()` dan `auth.uid()` untuk mendapatkan kedai sendiri. Cadangan tindakan ialah lihat, tempah slug, tambah domain, semak, jadikan utama dan tanggalkan. Tolak arahan menentukan pemilik, status pengesahan atau alamat tujuan bebas daripada pelayar. Uji pemasangan, migrasi semula jika perlu dan rollback pada pangkalan data sementara dahulu.

## 4I.3 — Cara memilih kedai

1. Pintu masuk hosting memeriksa hos dan port. Gunakan maklumat proksi hanya daripada proksi yang dikawal. Semasa ujian, gunakan padanan hos rekaan secara eksplisit pada loopback. Jangan terima `store` daripada query, body atau header pelayar sebagai pilihan kedai.
2. Pelayan meminta satu pemetaan tepat daripada fungsi khusus pelayan. Input ialah hos normal dan persekitaran ditetapkan oleh pelayan. Hasil dalaman minimum ialah `public_id`, hos diminta, hos utama dan `revision`. Hos tidak dikenali, belum disahkan, digantung atau kedai tidak aktif menghasilkan 404 generik. Jika direktori gagal, pulangkan 503. Tiada kedai lalai.
3. Pilih pengendali mengikut persekitaran, ID kedai, asal yang sah dan versi. Gunakan semula aset tema. Asingkan data setiap permintaan. Jangan menukar pemboleh ubah global untuk menukar kedai. Mulakan tanpa cache pemetaan. Jika cache ditambah, hadkan saiz dan hayatnya serta batalkan selepas pertukaran status. Semak semula pemetaan sebelum operasi yang mengubah data.
4. Pelayan menghantar konteks kepada Edge melalui saluran pelayan yang disahkan. Edge menyemak semula pasangan hos dan ID melalui direktori, status kedai dan versi sebelum RPC. Kekalkan pemisahan staging dan production, semakan sesi pembeli dan hak operasi. Jangan sekadar melonggarkan semakan satu kedai atau meletakkan kunci pentadbir dalam Vault. Kekalkan katalog awam untuk pilihan yang diterbitkan sahaja.
5. Hos alias aktif hanya mengalihkan GET/HEAD halaman biasa ke hos utama yang disimpan, dengan laluan yang dibenarkan. Gunakan pengalihan sementara tanpa cache semasa ujian. Jangan alihkan POST, API, login, callback, jemputan atau checkout aktif secara automatik. Jana pautan sensitif menggunakan asal utama sejak awal. Jika asal berubah, minta sesi atau pautan baharu dan semak pesanan sedia ada sebelum cuba semula.

## 4I.4–4I.6 — Operasi dan sempadan

- **RareBits** — kekalkan tab Domain dalam `src/plugins/vault/` dan laluan plugin. Gunakan manifest serta kawalan akses sedia ada. Menyahaktifkan plugin menutup pengurusan dalaman. Menjeda penerbitan kedai ialah tindakan berasingan. Jemputan mengambil asal sah daripada pelayan. Tiada domain aktif bermakna tiada pautan awam. Akses pratonton Draf kekal peribadi.
- **Domain sendiri** — paparkan rekod DNS yang perlu disediakan hanya selepas hos dipilih. Periksa bukti TXT unik, rekod sasaran dan status sijil secara berasingan. Jangan sambung secara automatik berdasarkan alamat IP atau nama sahaja. Semak semula pemilikan, hadkan kekerapan semakan dan lindungi tuntutan tertangguh daripada dibiarkan selama-lamanya. Mulakan dengan simulasi tanpa menyentuh DNS.
- **Sesi** — ikat permintaan login, cabaran PKCE, jemputan, sesi dan tempahan kepada kedai serta asal. Kekalkan cookie khusus hos tanpa atribut Domain. Gunakan Secure dan HttpOnly pada HTTPS. Semak Origin tepat bagi permintaan yang mengubah keadaan. Tambah ID kedai dan versi pemetaan pada kunci storan frontend `vault:buyer:v1` dan `vault-demo:hold:v1`. Buang keadaan lama jika pemetaan berubah. Hadkan permintaan setiap kedai dan pengguna di samping had keseluruhan. [OWASP Multi-Tenant Security](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html) dan [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) menjadi rujukan semakan.
- **Login Google dan e-mel** — untuk percubaan terhad, daftarkan alamat callback tepat bagi setiap hos utama yang diluluskan mengikut [panduan Supabase](https://supabase.com/docs/guides/auth/redirect-urls). Uji padanan callback sebelum menawarkan login. Jangan hantar token jemputan kepada Google. Jika jumlah domain meningkat, nilai perantara login berpusat secara berasingan. Pengesahan identiti yang sama boleh mempunyai dua pautan pelanggan berbeza. Kelulusan telefon di A tidak memberi akses ke B.
- **Checkout dan Stripe** — alamat kembali datang daripada konfigurasi sah ketika checkout dicipta. Sahkan webhook bertandatangan, kemudian tentukan kedai daripada pemetaan sesi atau bayaran yang tersimpan. Jangan bergantung pada domain semasa atau halaman kejayaan. Kekalkan semakan jumlah, mata wang, pemilik dan pemprosesan sekali bagi acara berulang. Kedai dijeda atau berubah domain tetap perlu menyelesaikan bayaran dan refund terdahulu. Jika rujukan tidak sepadan, hentikan pemprosesan dan tandakan untuk semakan. Sebelum bayaran berbilang penjual, tentukan akaun penerima, sempadan akaun Stripe dan kunci unik acara bagi setiap akaun serta mod. Jangan lalukan wang semua penjual ke satu akaun secara tersirat.
- **Pemulihan** — pulihkan konfigurasi domain dalam keadaan belum aktif. Sahkan pemilikan semula sebelum menghidupkannya. Jika pelancaran gagal, kembalikan konfigurasi satu kedai 4H pada loopback sahaja dan hentikan laluan baharu. Simpan pesanan, tempahan, pembayaran dan audit untuk semakan. Jangan gunakan kedai contoh sebagai laluan gantian bagi hos lain.

## 4I.7 — Bukti dan ujian penerimaan

| Senario | Hasil yang diperlukan | Bukti setakat 4I.1 |
|---|---|---|
| Dua kedai dengan pembeli, SKU dan ID permintaan yang sama | Pesanan A dibatalkan, tempahan dua unit B kekal. Setiap pihak hanya melihat pesanannya. | Lulus dalam [PGlite](../tests/database/seller-access.mjs) dengan transaksi dibatalkan selepas ujian |
| Dua pengendali 4H berasingan | Cabaran, sesi dan token tempahan A tidak diterima B. Permintaan salah dihentikan sebelum panggilan luar. | Lulus dengan respons rekaan di Vault, tanpa DNS |
| Dua tuntutan serentak, nama terpelihara, nama bertindih dan versi lapuk | Tepat satu pemilik, tiada perubahan separa atau pendedahan identiti | 4I.2 |
| Hos A, B, alias, Draf, jeda, hos tidak dikenali, direktori tergendala | Produk, gambar, profil dan harga tepat. Tiada fallback kepada A. | 4I.3 |
| Penjual kedua, plugin dimatikan, domain dibuang dan dipulihkan | Tiada kuasa silang. Suis pengurusan tidak mengubah penerbitan. Pemulihan tidak mengaktifkan domain. | 4I.4–4I.5 |
| Domain berganti semasa login atau pembayaran, token lama, webhook pendua dan refund lewat | Tiada sesi berpindah, invois atau kredit berganda. Semak stok, pelanggan dan wallet kedua-dua kedai. | 4I.6–4I.7 |
| Google, pautan e-mel, WhatsApp, sijil dan Stripe melalui HTTPS | Lulus dalam pelayar telefon dan desktop dengan kedai ujian pada hosting terasing | 4J selepas pilihan domain dan hos |

Jalankan `seller-access.mjs` mengikut [panduan makmal](../tests/database/README.md) dan `node --test tests/hosting.test.js` di repo Vault. Ujian 4I.1 menggunakan rekod rekaan tanpa memilih domain atau mengakses Supabase. Ia belum membuktikan penghalaan berbilang domain pada pelayan yang sama.
