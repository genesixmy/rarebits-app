# 4F — Pelanggan dan jemputan Vault

> **Keputusan 4G.5C** — [Akses penjual melalui jemputan](seller-access.md) dan Auth bersama dalam satu projek bagi setiap persekitaran. Arahan lama untuk menyediakan projek pembeli berasingan di bawah ialah rekod sejarah. Untuk konfigurasi semasa, rujuk 4G.5E di bawah.

29 Disember 2026 · [Migration 105](../supabase/migrations/20261229000105_vault_buyers.sql) dipasang pada rarebits-staging selepas [4E](vault-orders.md). Identiti pembeli dalam ujian ialah rekaan. [Adapter Auth](../supabase/functions/vault-buyer/handler.ts) hanya diuji secara tempatan. Tiada projek Auth pembeli dicipta, Edge Function baharu diterbitkan, jemputan dihantar atau perubahan pada Hostinger dan production.

## Hubungan akaun

- Akaun RareBits kekal untuk penjual. Pelanggan biasa boleh terus membeli tanpa mendaftar di Vault. Penciptaan pelanggan dalam RareBits tidak membuka akaun Vault.
- Identiti pembeli ditentukan oleh kedai, penerbit identiti Auth dan ID pengguna yang disahkan server. Pendaftaran baharu boleh mencipta rekod dalam senarai pelanggan kedai sahaja. Tiada profil penjual, akaun Auth RareBits, wallet atau salinan alamat baharu dicipta oleh fungsi ini.
- Padanan mengabaikan ruang di hujung e-mel serta perbezaan huruf besar dan kecil. Format telefon mudah alih Malaysia seperti 012-345 6789 dan +60123456789 dipadankan. Gunakan format antarabangsa dengan tanda tambah untuk negara lain. Nama tidak menentukan identiti.
- Jika ada rekod dengan telefon atau e-mel yang sama, hentikan penciptaan dan minta pengesahan. Untuk rekod sedia ada, gunakan jemputan penjual serta bukti pemilikan destinasi yang sama. Jika beberapa pelanggan sepadan, semak secara manual. Sistem tidak menggabung atau menulis ganti butiran pelanggan secara senyap. Dua orang dengan maklumat hubungan berbeza tidak dapat dikenal pasti sebagai orang yang sama melalui kaedah ini.
- Apabila 30 hari tamat, jemputan luput. Rekod pelanggan, transaksi dan invois kekal. Database menyemak masa luput setiap kali token digunakan. Digest tamat boleh digantikan atau dibatalkan. Tiada akaun pembeli sementara atau kata laluan rawak.

## Kontrak integrasi

1. **Penjual** menggunakan sesi RareBits miliknya dan fungsi `vault_invite_v1(p_client, p_action, p_channel, p_contact)`. Tindakan `issue` memerlukan kedai aktif dan satu destinasi unik di rekod pelanggan itu. Gunakan `phone` atau `email`. Token hanya dipulangkan semasa dijana. Database menyimpan hash. Tindakan `status` tidak memaparkan token. Menjana semula menggantikan token lama. Tindakan `revoke` membatalkan jemputan yang belum diterima.
2. **Laman Vault akan datang** perlu menggunakan URL HTTPS tetap dengan fragment `#invite=<token>` dalam konteks kedai yang betul. Baca sekali, bersihkan fragment dengan history.replaceState dan elakkan log, analitik atau simpanan kekal. Jangan aktifkan akaun melalui GET atau pratayang WhatsApp. Selepas pengguna bersetuju dan log masuk, hantar token melalui badan POST. Tiada penghantaran WhatsApp automatik dalam 4F.
3. **Identiti pembeli** perlu projek Supabase Auth berasingan dengan pengesahan e-mel atau telefon. Tetapkan VAULT_BUYER_TEST_AUTH_REF dan VAULT_BUYER_TEST_PUBLIC_KEY dalam persekitaran server staging selepas projek tersedia. Adapter memanggil [Supabase Auth untuk mendapatkan pengguna sah](https://supabase.com/docs/reference/javascript/auth-getuser) dan menyemak [pengesahan setiap saluran](https://supabase.com/docs/guides/auth/users). Ia menolak projek penjual yang sama, sesi anonim dan medan identiti yang dibekalkan dalam borang. Jangan terima ID daripada user_metadata.
4. **Permintaan pembeli** menggunakan POST JSON dengan Authorization Bearer sesi projek pembeli. Medan `store` ialah UUID kedai awam. Hantar `action=register` bersama `name`, `action=accept` bersama `token`, atau `action=orders` tanpa medan tambahan. Adapter hanya menerima origin localhost dan 127.0.0.1 pada port 3000 untuk ujian pelayar. Jika mendapat status 409, semak rekod tersebut dan elakkan penciptaan rekod kedua.
5. **Server checkout** mesti memastikan sesi pembeli memiliki troli sebelum memanggil `vault_buyer_orders_v1(p_store,p_issuer,p_subject,p_request)` melalui service role. Gunakan ID permintaan yang disimpan di server selepas create dan sebelum bind sesi Stripe. Pesanan yang telah dipautkan tidak boleh ditukar kepada pembeli lain. Tanpa p_request, fungsi hanya memulangkan sehingga 50 ringkasan pesanan Vault terkini pembeli itu. Invois walk-in terdahulu tidak dikongsi.
6. **Pembayaran** memautkan client_id pada invois selepas operasi jualan dalam transaksi yang sama. Langkah ini memastikan tempahan manual pembeli yang sama tidak terambil. Pesanan tetamu kekal disokong. Tiada perubahan pada manifest, suis pengurusan atau struktur navigasi plugin.

## Sebelum sambungan sebenar

Sahkan pengasingan Network Preview 4C.3B, projek Auth pembeli berasingan, keperluan OTP dan URL pulang. Sahkan JWT projek luar melalui server pembeli walaupun gateway RareBits tidak mengenali penerbit itu. Uji sesi sah, luput, ditarik balik dan projek salah. Tetapkan had permintaan, perlindungan log dan senarai origin sebelum membuka laluan. Sahkan aliran jemputan dengan OTP sebenar dan lengkapkan pengesahan identiti bagi checkout. Jangan hidupkan sambungan production sehingga pemulihan pautan akaun dan sejarah pesanan merentas projek disahkan.

## Bukti ujian

- Backup logik pra-4F disahkan dan tujuh jadual dipulihkan dalam kluster sementara. Kiraan ialah 106 item, 13 tempahan, 17 invois, 13 wallet, 10 pelanggan, satu telefon dan satu alamat.
- Migration 105 diuji dalam transaksi ROLLBACK dahulu. SHA-256 semasa pemasangan ialah `ffa0affd11916c780dbacdc3ca01ed73261e875c5726a62571b5816fe4ce82ce`.
- Dalam [makmal skema](../tests/database/README.md), jalankan vault-buyers.mjs dan vault-orders.mjs bersama suite stok, katalog, produk dan invois. Semua 74 ujian lulus. Runner reservation-race.mjs mengesahkan pemprosesan serentak dengan sesi PostgreSQL yang bertindih. Satu token hanya meluluskan satu tuntutan. Ujian Deno menggunakan respons Auth rekaan.
- HTTPS staging menggunakan satu penjual rekaan dan dua subjek ujian. Jemputan dibatalkan, bukti salah, penggunaan berulang dan akses pelayar terus ke RPC server ditolak. Pembeli A melihat satu pesanan berbayar, pembeli B tiada pesanan. Invois dipautkan dengan tempahan manual kekal. Selepas pembersihan, kiraan asal pulih dan tiada identiti pembeli, jemputan, pesanan atau acara tertinggal.

## 4G.5 — Jemputan dan akaun pembeli tempatan

Pada 30 Disember 2026, tab **Plugin Vault → Jemputan** menyediakan carian nama untuk pelanggan milik penjual dan status jemputan. Jemputan sedia ada boleh dibatalkan. Kedai Draf kekal Draf. Pautan ujian boleh dijana hanya untuk kedai aktif yang dipadankan secara khusus pada pelayan pembangunan RareBits di port 3002. Menjana semula jemputan membatalkan pautan terdahulu. Salin pautan pada masa ia dipaparkan. Selepas 30 hari jemputan luput dan rekod pelanggan kekal.

**Makmal tempatan** menggunakan `npm run dev:buyers` dalam Vault-App. Buka [log masuk rekaan](http://127.0.0.1:3103/login). Masukkan `pembeli@example.invalid` untuk melihat satu pesanan rekaan atau gunakan **Cuba jemputan pelanggan** dengan `jemputan@example.invalid`. Kod dipaparkan dalam pelayar. Tiada e-mel atau WhatsApp dihantar. Data makmal tidak disimpan apabila pelayan dihentikan.

**Pelan terdahulu yang diganti oleh 4G.5C** memerlukan projek Supabase Auth pembeli ujian yang berasingan. Tetapkan templat [OTP e-mel](https://supabase.com/docs/guides/auth/auth-email-passwordless) untuk memaparkan kod. Konfigurasi `VAULT_BUYER_TEST_AUTH_REF` dan `VAULT_BUYER_TEST_PUBLIC_KEY` pada fungsi staging sahaja. Sahkan fungsi `vault-buyer` menerima token projek pembeli dan mengesahkannya melalui Auth sebelum sebarang RPC. Permintaan daripada Vault dihantar oleh pelayan tempatan. Uji penolakan token salah, luput atau ditarik balik sebelum membenarkan jemputan. Selepas sambungan disahkan, padankan `VITE_VAULT_BUYER_STORE` dengan ID awam kedai contoh yang digunakan oleh Vault. Pautan menunjuk ke port 3101 pada komputer yang sama. Jangan kongsi dengan pelanggan sebenar.

Ujian tempatan meliputi `node --test tests/vault-invitations.test.js tests/vault-website.test.js` dan suite makmal `tests/database/vault-buyers.mjs`. Pada peringkat ini makmal menggunakan akaun rekaan sahaja.

## 4G.5E — Akses pembeli staging

Pada 30 Disember 2026, [migration 112](../supabase/migrations/20261230000112_vault_buyer_identity.sql) dan `vault-buyer` dipasang pada rarebits-staging selepas semakan 110–111. Hanya kedai contoh aktif dipadankan. Kedai Draf dan production kekal tanpa perubahan.

- Gunakan `npm run dev:staging:buyers` dalam Vault-App. Buka [Cipta akaun](http://127.0.0.1:3101/signup) atau pautan jemputan untuk pelanggan sedia ada. Selepas pendaftaran pertama gunakan [Log masuk](http://127.0.0.1:3101/login). Penghantar lalai hanya untuk e-mel ahli pasukan. Buka pautan terbaharu dalam profil pelayar yang sama dalam lima minit. Permintaan baharu menggantikan permintaan lama.
- Tetapkan URL pulang tepat `http://127.0.0.1:3101/auth/callback` dalam Auth staging. Pelayan Vault menyimpan pengesah PKCE, mengikat permintaan kepada kuki HttpOnly dan menukar kod sebelum meminta akses. Token Supabase tidak diberikan kepada frontend. Sesi pembeli terhad kepada 30 minit.
- Padankan ID awam kedai contoh dalam `VITE_VAULT_BUYER_STORE` untuk RareBits, `RB_STAGING_STORE` dan `RB_BUYER_STORE` untuk Vault, serta `VAULT_BUYER_STORE` untuk fungsi. Kekalkan semakan JWT gateway. Pelayan Vault membaca rahsia `VAULT_BUYER_GATE` melalui fail tempatan yang ditunjuk oleh `RB_BUYER_GATE_FILE`. Jangan simpan rahsia dalam Git atau build.
- Fungsi menolak permintaan pelayar terus dan memerlukan bukti pelayan Vault serta JWT pemanggil. RPC `vault_buyer_identity_v1` hanya memulangkan subjek dan e-mel pemanggil yang disahkan bagi sesi e-mel aktif dan kedai layak. Ia menolak sesi kata laluan, sesi bercampur dan sesi yang dibatalkan. Hanya fungsi pelayan boleh menggunakan RPC pemautan dan sejarah 105.
- Ujian Auth staging menggunakan identiti rekaan tanpa penghantaran e-mel. Pendaftaran, jemputan sekali guna, penolakan alamat salah, pembatalan sesi dan pengasingan akses diuji. Rekod sementara dibersihkan. Ujian pelayar memintas penghantaran dan pertukaran kod. Ujian pengguna mengesahkan login e-mel berjaya selepas pembetulan 113. Pemautan checkout diterangkan dalam 4G.5F.

### Pembetulan pautan e-mel 4G.5E

[Migration 113](../supabase/migrations/20261230000113_vault_buyer_email_methods.sql) menggantikan semakan kaedah pengesahan dalam 112. Supabase Auth v2.201.0 mengekalkan [kaedah asal semasa pertukaran PKCE](https://github.com/supabase/auth/blob/v2.201.0/internal/api/token.go). Terima tepat satu [kaedah](https://github.com/supabase/auth/blob/v2.201.0/internal/models/factor.go) daripada `email/signup`, `magiclink` atau `otp`. Sesi campuran, kata laluan, pemulihan eksplisit dan kaedah lain ditolak. Semakan sesi aktif, e-mel, kedai, penjual, gateway dan jemputan kekal berkuat kuasa.

Uji kedua-dua jenis pautan melalui `tests/database/seller-access.mjs`. Jika pengesahan e-mel berjaya tetapi pemautan pertama gagal, ulangi **Cipta akaun** menggunakan alamat sama dan pautan baharu. Pendaftaran semula bagi identiti yang sudah dipautkan adalah idempoten. Rekod pelanggan sedia ada yang belum dipautkan masih memerlukan jemputan. Pengesahan e-mel sahaja tidak memberi akses kepada pesanan.

## 4G.5F — Pengesahan checkout pembeli dan tetamu

[Migration 114](../supabase/migrations/20261230000114_vault_checkout_order.sql) dipasang hanya di rarebits-staging. Ia menambah RPC `vault_checkout_order_v1` untuk `service_role`. Penerbit Auth ditetapkan kepada projek staging. Sebelum pelancaran, semak semula konfigurasi persekitaran dan pemulihan metadata Vault. Tiada perubahan manifest plugin, peranan penjual atau pemproses bayaran.

1. Pelayan Vault menjana UUID permintaan stok dan mengikatnya kepada sesi pembeli yang aktif atau tetamu semasa tempahan bermula. Pertukaran akaun tidak boleh mengambil alih tempahan. Log keluar menyebabkan tempahan lama menunggu luput jika belum dibatalkan.
2. **Semak pesanan** membaca kadar terkini. **Sahkan pesanan ujian** menghantar zon dan jumlah yang pembeli lihat. Pelayan mendapatkan subjek daripada sesi Auth melalui RPC 112–113. Identiti pembeli tidak diambil daripada nama, alamat atau e-mel penerima.
3. RPC 114 mengunci tempahan, menyemak semula kadar 109, mencipta pesanan 104 dan memautkannya melalui 105 dalam satu transaksi. Jika jumlah berubah, pembeli perlu menyemak semula. Pengulangan tidak melanjutkan masa, mengubah pemilik atau menambah pesanan. Status dan pembatalan selepas cubaan pertama melalui RPC yang sama supaya respons yang hilang boleh dipulihkan. Pesanan dengan sesi penyedia terikat tertakluk kepada sekatan pembatalan 104.
4. Rekod pelanggan RareBits dikongsi melalui pautan pembeli sedia ada. Tetamu tidak mencipta pelanggan atau menerima sejarah akaun. Pada versi 114, butiran penerima kekal dalam borang tempatan. Tempahan belum dibayar luput selepas baki masa asal. Hanya aliran pembayaran yang disahkan boleh menukar jualan, invois dan wallet.

Ujian PostgreSQL dalam `tests/database/vault-quotes.mjs` meliputi pemilikan, kebenaran, harga berubah, ulangan, pembatalan dan luput. Ujian staging menggunakan identiti rekaan tanpa e-mel, satu pesanan RM93.50 dan pengesahan berulang. Selepas pembatalan dan pembersihan, kiraan pelanggan, akaun pembeli, pesanan, tempahan, transaksi dan invois serta jumlah baki wallet kembali ke garis dasar.

## 4G.6A — Rekod penerima untuk penjual

[Migration 115](../supabase/migrations/20261230000115_vault_order_details.sql) menyambung 114 di rarebits-staging sahaja. Pelayan Vault menggunakan `vault_checkout_order_v2` untuk pengesahan, semakan dan pembatalan. Semasa pengesahan, pelayan menyemak identiti dan menggunakan e-mel sesi bagi pembeli berdaftar. Tetamu boleh mengosongkan e-mel. Nama dan telefon diperlukan. Alamat, bandar, poskod dan negeri diperlukan untuk penghantaran sahaja.

Dalam satu transaksi, RPC menyemak zon berdasarkan negeri, memanggil 114 dan menyimpan butiran penerima serta baris daripada troli terkunci dan katalog kedai. Jika tawaran berubah atau gagal direkodkan, transaksi dibatalkan. Ulangan dengan butiran berbeza ditolak. Tiada perubahan profil pelanggan atau pengisian semula pesanan lama.

Dalam **Vault → Pesanan**, penjual boleh membuka **Lihat butiran** untuk satu pesanan kedainya. RPC `vault_seller_orders_v1` memerlukan sesi penjual dan menentukan pemilik melalui Auth. Senarai 20 rekod setiap halaman dan sejarah pembeli hanya memaparkan ringkasan. Maklumat penerima dikekalkan bersama pesanan termasuk selepas pembatalan. Gunakan data rekaan untuk ujian. Sebelum produksi, tetapkan tempoh penyimpanan, pemadaman dan pemulihan data pesanan.

Ujian `tests/database/seller-access.mjs` menyemak pengasingan kedai, sesi OTP, penghantaran, ambil sendiri, perubahan kadar, butiran tidak sah, pengulangan dan penamaan semula produk. Tiada pemprosesan bayaran ditambah.

## 4G.7A — Jemputan melalui nombor telefon

Di **Pengurusan Kedai → Jemputan**, taip nama pelanggan dan pilih rekod. Jika pelanggan sudah mempunyai e-mel, pilihan asal kekal e-mel. Untuk rekod tanpa e-mel, satu nombor sah dipilih secara automatik. Jika ada beberapa nombor, pilih sendiri sebelum menjana pautan. Semak nombor dengan cermat. Menjana semula pautan menggantikan jemputan lama bagi pelanggan itu walaupun saluran berbeza.

Fungsi sedia ada `vault_invite_v1` menyemak pemilik, kedai aktif dan nombor unik dalam kedai. Pautan tempatan luput selepas 30 hari dan boleh dibatalkan. Gunakan pelanggan rekaan sahaja pada kedai contoh yang dikonfigurasi di port 3002. Jangan hantar pautan localhost kepada pelanggan sebenar.

Fasa ini meliputi penjanaan dan pengurusan jemputan penjual. Log masuk e-mel sahaja tidak boleh menebus jemputan telefon. Perkongsian WhatsApp, Google Login dan kelulusan penjual untuk memautkan identiti belum tersedia. Ujian pangkalan data tempatan memastikan cubaan menggunakan e-mel sahaja gagal dan sejarah pesanan tidak boleh dibaca. Ujian komponen pada lebar 390 dan 1440 piksel menggunakan respons rekaan. Tiada migration diperlukan.

## 4G.7B — Pratonton jemputan WhatsApp

Pada kedai contoh tempatan, pilih pelanggan rekaan dengan nombor ujian yang anda kawal. Di **Jemputan**, pilih **Telefon**, jana pautan dan tekan **Jemput melalui WhatsApp**. RareBits menyemak semula status jemputan sebelum memaparkan penerima, mesej dan tarikh luput waktu Malaysia. Menukar pilihan hubungan, menjana semula atau membatalkan jemputan menutup pratonton.

**Buka WhatsApp** membuka draf untuk nombor yang dipilih. Tindakan ini mendedahkan nombor dan teks draf kepada WhatsApp. Penjual masih perlu menghantar mesej sendiri. Dalam ujian tempatan, teks mengandungi tanda UJIAN dan ruang letak pautan. Token dan alamat localhost tidak disertakan. Pautan yang boleh diaktifkan oleh pelanggan memerlukan laman pembeli yang boleh dicapai, log masuk dan aliran kelulusan penjual.

Ujian pelayar dengan respons rekaan pada lebar 390 dan 1440 piksel menyemak sasaran pautan tanpa membuka WhatsApp. Uji penghantaran hujung ke hujung dengan penerima ujian selepas aliran pengaktifan tersedia.

## 4G.7C — Identiti Google pembeli

Migration [119](../supabase/migrations/20261231000119_vault_google_identity.sql) dipasang pada rarebits-staging pada 31 Disember 2026 selepas salinan fungsi asal dan percubaan ROLLBACK. Fungsi `vault_buyer_identity_v1` mengekalkan semakan kedai, sesi aktif, e-mel disahkan dan tempoh 30 minit. Sesi dengan satu kaedah `oauth` memerlukan identiti Google dengan alamat e-mel disahkan yang sepadan. Sesi OAuth dengan penyedia sosial tambahan ditolak untuk mengelakkan kekeliruan penyedia. Akses penjual masih memerlukan kaedah kata laluan dan kebenaran penjual.

Ujian tempatan dalam `tests/database/seller-access.mjs` menggunakan rekod Auth rekaan. Selepas pemasangan, fungsi masih terhad kepada peranan authenticated. Selepas Google diaktifkan pada 31 Disember 2026, ujian log masuk staging mengesahkan identiti Google pada rekod pembeli asal dan paparan semula pesanan RM93.50 yang dibatalkan. Bilangan penjual aktif kekal dua. Lihat README Vault 4G.7C untuk konfigurasi Google dan ujian sebenar. Jemputan telefon belum boleh ditebus dengan e-mel atau Google sahaja.

## 4G.7D — Kelulusan pemautan pelanggan

Di kedai contoh staging, buka **Pengurusan Kedai → Jemputan**. Daftarkan pelanggan rekaan dengan nama dan telefon unik tanpa e-mel. Pilih telefon, jana pautan dan salin pautan tempatan ke profil pelayar pembeli. Gunakan identiti ujian yang belum dipautkan kepada pelanggan lain. Draf WhatsApp kekal menggunakan ruang letak semasa alamat kedai masih localhost.

1. Pembeli mengesahkan alamat melalui Google atau pautan e-mel. Permintaan telefon menunggu kelulusan tanpa sesi Vault, sejarah atau akses checkout sebagai pembeli itu.
2. Penjual boleh menekan **Muat semula** atau menunggu semakan setiap minit. Sahkan identiti pemohon melalui nombor asal. Semak nama, nombor dan e-mel. Pilih **Luluskan** atau **Tolak** dan sahkan keputusan.
3. Selepas kelulusan, pembeli log masuk semula dengan akaun sama. Hanya pesanan Vault yang dipautkan kepada identiti itu boleh dilihat. Invois luar dan pesanan tetamu tidak diimport. E-mel pelanggan asal tidak ditukar.
4. Penolakan atau pembatalan memansuhkan jemputan. Menjana pautan baharu membatalkan permintaan lama. Had asal 30 hari kekal. Nombor yang berubah atau dikongsi, e-mel yang tidak sepadan dan akaun yang dipautkan di kedai itu memerlukan semakan sebelum jemputan baharu.

Migration 120 dan fungsi vault-buyer versi 7 dipasang di rarebits-staging sahaja selepas salinan fungsi asal dan percubaan ROLLBACK. RPC vault_buyer_v2 terhad kepada peranan pelayan. RPC vault_link_requests_v1 memerlukan sesi penjual dan mengehadkan keputusan kepada kedai pemilik. Pengesahan staging meliputi pemasangan, geran dan bilangan rekod. Ujian peralihan status pangkalan data, pelayan dan paparan pelayar menggunakan data rekaan. Ujian dua pihak dengan identiti sebenar masih diperlukan.

## 4G.7E — Ujian jemputan dua pihak

Pada 31 Disember 2026, ujian dua pembeli rekaan di kedai contoh rarebits-staging menemui ralat semasa semakan sejarah sebelum kelulusan. Apabila tiada padanan, PostgREST memulangkan HTTP 500 dengan kod P0002. Fungsi vault-buyer versi 8 mengembalikan 409 tanpa butiran dalaman untuk kes ini semasa menerima jemputan atau membaca sejarah. Ralat pelayan lain masih menghasilkan 503. Versi 7 disandarkan sebelum pemasangan. Tiada migration baharu.

- Ujian tempatan dengan dua kedai aktif mengesahkan penjual kedua tidak dapat melihat, menolak atau meluluskan permintaan kedai pertama. Checkout atas nama pembeli yang menunggu ditolak. Jemputan e-mel masih sah selepas cubaan dengan akaun salah dan hanya boleh ditebus sekali.
- Di staging, dua akaun Auth sementara menggunakan pengesahan e-mel ujian tanpa penghantaran e-mel. Komponen penjual sebenar menolak permintaan pertama pada lebar 390 piksel dan meluluskan permintaan kedua selepas jemputan baharu pada 1440 piksel. Pautan lama dan cubaan guna semula ditolak. Hanya pembeli kedua mendapat sejarah kosong selepas log masuk semula. E-mel pelanggan kekal kosong.
- Rekod automatik dibersihkan selepas ujian. Bilangan akaun Auth, pelanggan, pemautan dan pesanan kembali kepada angka asal. Tiada mesej WhatsApp dihantar.

Ujian Google kedua pada 31 Disember 2026 menggunakan jemputan telefon tempatan untuk pelanggan rekaan. Selepas pembeli melihat **Menunggu kelulusan penjual**, penjual kedai contoh meluluskan permintaan yang sepadan dengan jemputan itu. Semakan selepas kelulusan mengesahkan dua pembeli berasingan. Fungsi sejarah pesanan memulangkan senarai kosong untuk pembeli baharu. Pesanan asal masih milik pembeli terdahulu. Tiada akses penjual diberikan, e-mel pelanggan kekal kosong dan jemputan sudah digunakan. Pembeli mengesahkan paparan sejarah kosong selepas log masuk semula.

## 4K.3 dan 4K.4

Audit dan ujian semula pada 2 Januari 2027 menggunakan data rekaan pada lebar 390 dan 1440 piksel. Tiada pesanan, perubahan tetapan atau penerbitan kedai diperlukan.

| Aliran | Sebelum pembaikan | Selepas pembaikan |
|---|---|---|
| Penjual di 3002. Sunting nama di Laman Kedai, buka Senarai Produk, cari Orbit, kemudian kembali. | Bertukar tab sahaja berjaya. Semasa carian baharu, paparan memuatkan katalog menggantikan penyunting dan memadam suntingan. | Penyunting kekal dalam halaman untuk pemilik yang sama. Nama yang ditaip kekal dan tujuh pintasan masih berfungsi. Simpan draf hanya berlaku selepas arahan pengguna. |
| Pembeli di 4105. Tambah satu produk ke troli. Buka maklumat penghantaran dari butiran produk dan ulang dari Koleksi. | Kedua-dua pautan memuatkan semula dokumen dan mengosongkan troli. | Pautan dalaman membuka bahagian penghantaran dengan satu item masih di troli. Ujian pesanan rekaan seterusnya lulus. |

Suntingan dan troli masih dalam memori. Simpan draf sebelum meninggalkan Pengurusan Kedai. Ujian ini tidak menjamin pemulihan selepas tab ditutup atau pelayar dimuat semula.

## 4J.6 — Pesanan tanpa bayaran

Gunakan [Vault staging di port 4105](http://127.0.0.1:4105/login). Katalog kekal pada hos 4J.4. Pelayan pada komputer pemilik menggunakan `vault-store-staging` untuk semakan kadar, tempahan, pengesahan pesanan, status dan pembatalan. Tetapan kadar hanya di RareBits. Pesanan tetamu tidak dipautkan kepada akaun. Kekalkan tab asal sehingga selesai.

Ujian pada 2 Januari 2027 mengesahkan pesanan tetamu rekaan RM125 dibatalkan dan satu tempahan dua produk RM172.90 dilepaskan. Baki stok staging dipulihkan untuk kedua-dua ujian. Kadar RM8 dan RM15, promosi Semenanjung dan ambil sendiri RM0 lulus. Ujian automatik menyemak sejarah pesanan dengan identiti simulasi pada dua saiz skrin.

**Ujian pengguna 4J.6 lulus pada 2 Januari 2027.** Pemilik mengesahkan pesanan Robot Mini Merah RM125 muncul dalam sejarah akaun Google asal di port 4105 dan bertukar kepada **Dibatalkan** selepas pembatalan. [Panduan ujian Vault](https://github.com/genesixmy/vault-app/blob/develop/HOSTINGER-UAT.md).

## 4J.5 — Pratonton pembeli dengan katalog Hostinger

Pada 2 Januari 2027, pemilik mengesahkan login Google di [port 4105](http://127.0.0.1:4105/login) memaparkan pesanan lama **RM93.50 · Dibatalkan**. Ujian pelayar pada dua saiz skrin menyemak katalog sebenar kedai contoh. Ujian jemputan dan kelulusan tertunda pada port ini menggunakan data rekaan.

Gunakan `Buka-Pembeli-UAT.cmd` dalam repo Vault selepas restart. Di `rarebits-staging`, URL pulang `http://127.0.0.1:4105/auth/callback` ditambah bersama URL asal `http://127.0.0.1:3101/auth/callback`. Kekalkan kedua-dua alamat tepat untuk ujian. Hanya bacaan katalog melalui hos. Proses tempatan mengurus sesi dan sejarah melalui Supabase staging. Checkout dan bayaran ditutup untuk 4J.5.

Lihat [panduan Vault 4J.5](https://github.com/genesixmy/vault-app/blob/develop/HOSTINGER-UAT.md) untuk ujian, had tempoh dan cara menerima pautan daripada Pengurusan Kedai. Jangan pasang pelayan pembeli tempatan pada hos awam.

## 4H — Pelayan Vault staging

Pada 31 Disember 2026, fungsi [vault-store-staging](../supabase/functions/vault-store-staging/handler.ts) versi 1 dipasang pada rarebits-staging dengan semakan JWT aktif. Fungsi ini menggunakan tetapan kedai dan rahsia pelayan yang sama dengan vault-buyer. Ia mengehadkan operasi kepada profil kedai, tempahan, semakan kadar, pengesahan pesanan, status dan pembatalan. Identiti pembeli bagi pesanan berpaut disemak semula menggunakan sesi Supabase pembeli. Kunci pentadbir kekal dalam fungsi Supabase. Tiada migration baharu atau perubahan pada fungsi terdahulu.

Jalankan `node --test tests/vault-store-staging.test.ts` untuk menyemak kontrak akses dan pengasingan pembeli dengan data rekaan. Ujian Node tempatan terhadap kedai contoh mengesahkan satu tempahan, sebut harga, status, pembatalan dan pemulangan stok. Tiada bayaran diproses. Domain, alamat kembali OAuth dan Stripe bagi hosting luar serta penghantaran WhatsApp masih belum diuji. Lihat README Vault bahagian 4H untuk prosedur ujian.
