# Vault 4C.6 — Pengurusan penjual

## Penerbitan website 4G.4D

### Pratonton peribadi

Buka RareBits staging di `http://127.0.0.1:3002/plugins/vault?tab=website`. Mulakan `npm run dev:draft` dari repo Vault-App pada port 3102. Pilih **Pratonton Vault** dalam RareBits. Tab baharu memaparkan halaman utama dengan sehingga lapan produk yang diluluskan, termasuk pilihan banner. Tab menerima salinan semasa melalui mesej pelayar antara dua alamat tempatan yang khusus. Tiada token, ID penjual, URL Storage atau kos belian dihantar. Tiada simpanan automatik, tempahan, penerbitan atau pengaktifan kedai. Selepas menyunting, buka semula pratonton dari RareBits.

### Versi untuk pengunjung staging

1. Gunakan akaun penjual yang sepadan dengan ID kedai dalam konfigurasi Vault staging. Semak **Tetapan sambungan** dalam plugin. Setiap pelayan Vault membaca satu kedai sahaja.
2. Simpan draf, kemudian pilih **Semak & terbitkan**. Semak nama, logo, saluran hubungan, produk, FAQ dan polisi sebelum memilih **Terbitkan ke staging**. Kandungan tertutup semasa kedai Draf atau Dijeda.
3. Muat semula Vault staging. Simpan satu suntingan lain tanpa menerbitkan. Versi yang dilihat pembeli sepatutnya kekal.
4. Nama dan slogan mengikut versi yang diterbitkan. Logo serta maklumat hubungan yang berubah dalam profil disembunyikan sehingga diterbitkan semula. Kadar dan promosi penghantaran mengambil nilai semasa daripada Tetapan. Produk pilihan yang hilang kelulusan dikeluarkan daripada banner.
5. **Tarik balik paparan** mengembalikan tema asas tanpa memadamkan draf. **Jeda kedai** menyekat akses kepada paparan dan katalog. Mematikan plugin menyembunyikan pengurusan dalaman sahaja.

[Migration 108](../supabase/migrations/20261229000108_vault_website_publication.sql) memerlukan 106 dan 107. Penerbitan menyimpan salinan berasingan yang disahkan penjual. RPC pemilik menyemak versi penerbitan dan draf sebelum menulis. Hanya pelayan staging boleh memanggil pembaca paparan menggunakan peranan servis. Kekalkan maklumat sambungan dan laluan Storage dalam proses pelayan. Jalankan `tests/database/vault-publication.mjs` dalam makmal PostgreSQL bersama ujian draf dan katalog. Sandaran tetapan invois tidak merangkumi penerbitan ini.

## Draf website 4G.4C

Buka **Vault → Katalog & Website → Website** di `/plugins/vault?tab=website`. Jika kedai belum disediakan, pilih **Sediakan kedai** terlebih dahulu. Kedai boleh kekal Draf atau Dijeda semasa menyunting.

1. Semak nama dan logo dalam **Tetapan → Profil Perniagaan**. Kosongkan nama paparan khas supaya draf mengikut nama perniagaan. Logo menggunakan fail milik penjual. Pilihan telefon, e-mel dan alamat dimatikan pada awalnya. Semak semula pilihan ini apabila profil berubah.
2. Tambah slogan, tajuk, penerangan dan teks butang ke katalog. Pilih sehingga tiga produk untuk banner dan gunakan anak panah untuk mengubah susunan. Setiap kumpulan variasi menggunakan satu tempat. Hanya gambar yang diluluskan digunakan.
3. Semak ringkasan [kadar penghantaran](shipping-policy.md). Pintasan ke profil dan penghantaran membuka tab baharu. Kembali ke tab website untuk memuatkan nilai terkini. Kadar penghantaran dan butiran hubungan tidak disalin ke draf.
4. Sediakan sehingga sepuluh pasangan soalan dan jawapan serta polisi kedai mengikut keperluan. Semak pratonton, klik **Simpan draf** dan buka semula halaman. Simpan sebelum beralih ke menu lain. Tab Katalog dan Website mengekalkan suntingan sepanjang halaman Vault masih dibuka.
5. Jika kelulusan terakhir untuk sesuatu produk dibatalkan, buang pilihan itu atau luluskan semula produk sebelum menyimpan. Jika tab lain telah menyimpan versi baharu, salin dahulu suntingan yang ingin dikekalkan sebelum memilih **Buang suntingan**.

### Sempadan dan ujian

[Migration 107](../supabase/migrations/20261229000107_vault_website_drafts.sql) memerlukan struktur Vault 99–102. Pasang selepas 106 untuk ringkasan penghantaran. Gunakan projek staging yang disahkan. `vault_website_v1` mengikat permintaan kepada `auth.uid()`, mengunci kedai semasa menyimpan dan memeriksa versi draf serta kelulusan produk. Kunci produk dalaman, laluan gambar dan respons RPC penjual dilarang pada API awam. Versi draf berasingan daripada versi katalog.

Pratonton draf ini hanya untuk penjual. Tindakan **Aktifkan kedai** dan **Jeda kedai** mengawal akses katalog. Tiada penerbitan draf, penyambungan tema Vault atau perubahan checkout dalam 4G.4C. Mematikan plugin mengekalkan draf. Sandaran tetapan invois tidak merangkumi jadual draf dalaman.

- Uji logik dengan `node --test tests/vault-website.test.js tests/vault-inventory.test.js tests/vault-offers.test.js`.
- Gunakan [makmal PostgreSQL](../tests/database/README.md) untuk menjalankan `tests/database/vault-website.mjs` dan `tests/database/vault-catalog.mjs`. Semak pemisahan pemilik, input tidak sah, perubahan kelulusan dan konflik versi.

## Ujian pengguna

Gunakan build staging dengan VITE_VAULT_PLUGIN=true dan URL serta kunci anon rarebits-staging. Build biasa tidak menyenaraikan plugin ini. Kekalkan CLI staging dalam direktori berasingan kerana pautan utama repo menghala ke production. Jangan simpan service role dalam aplikasi.

1. Log masuk sebagai penjual ujian. Buka Plugin Center, hidupkan Vault Integration dan pilih Buka Plugin.
2. Pilih Sediakan kedai. Semak status Draf. Tiada penerbitan automatik. Urus katalog melalui menu Vault atau /plugins/vault.
3. Cari nama, SKU atau atribut. Pilih variasi atau tandakan kotak kumpulan untuk memilih semua variasi yang sepadan. Tab **Berkumpulan** memaparkan sehingga 40 kumpulan sahaja setiap halaman. Kumpulan bermula tertutup. Tekan nama kumpulan untuk melihat variasinya. Tab **Setiap item** memaparkan sehingga 40 item termasuk variasi secara berasingan. Bagi pilihan melebihi 40 variasi, semak dan sahkan 40 pertama kemudian ulang untuk baki pilihan. Menukar paparan, halaman, carian atau penapis membatalkan pilihan. Jana SKU dalam Inventori jika perlu.
4. Buka Pratonton. Semak penerangan dan atribut supaya tiada maklumat peribadi. Harga kosong mengikuti harga inventori termasuk perubahan akan datang. Harga khas disimpan dalam sen MYR bagi variasi itu sahaja. Ikut [panduan galeri 4D.1](vault-gallery.md) untuk meluluskan gambar.
5. Sahkan penerbitan. Semasa draf atau jeda, variasi yang diluluskan masih tertutup. Aktifkan kedai untuk membuka akses melalui API staging. Aktivasi ini tidak menerbitkan laman Hostinger.
6. Tukar penerangan di inventori dan muat semula. Variasi terjejas disembunyikan sehingga diluluskan semula. Status stok dikira berasingan daripada kelulusan. Item yang ditempah sepenuhnya masih boleh dipaparkan dengan baki sifar. Tiada checkout dalam fasa ini.
7. Untuk menyembunyikan pilihan tertentu, pilih hanya variasi yang sudah diluluskan atau perlu semakan dan tekan Tarik balik. Untuk menyekat semua bacaan katalog, pilih Jeda kedai. Mematikan plugin di Plugin Center hanya menutup pengurusan dalaman. Aktifkan semula untuk mengurus kedai.

## Fasa 4D.2 — Kumpulan dan harga pukal

- Gambar kumpulan diutamakan pada tajuk kumpulan. Setiap baris menggunakan gambar variasi dahulu. Tekan tajuk untuk melipat atau membuka kumpulan tanpa mengubah pilihan.
- Pilih sekurang-kurangnya dua variasi dan buka Pratonton. Masukkan harga pukal lalu tekan Guna untuk semua. Ubah mana-mana harga secara individu atau tekan Ikut inventori untuk semua. Semak harga dan pilihan gambar sebelum mengesahkan penerbitan. Setiap pengesahan ialah transaksi berasingan.
- Inventori menunjukkan status Vault pada item yang diluluskan atau memerlukan semakan apabila pengurusan plugin aktif. Kiraan diterbitkan pada kumpulan merangkumi variasi yang dipaparkan. Jeda dan draf dilabel pada item. Jika bacaan Vault gagal, Inventori kekal boleh digunakan tanpa penanda.
- [Modul bacaan](../src/lib/vaultInventory.js) menyatukan halaman API sebelum mengumpulkan variasi mengikut ID. Kos bacaan berkadar dengan bilangan padanan. Uji prestasi katalog besar sebelum production. Tiada perubahan skema. Uji dengan `node --test tests/vault-inventory.test.js tests/vault-offers.test.js`.

## Seni bina

[Migration 101](../supabase/migrations/20261229000101_vault_management.sql) berkongsi unjuran kandungan dengan pembaca 99/100. Paparan menggunakan vault_inventory_v1 untuk kiraan, carian dan pratonton. vault_manage_v1 menyediakan create, activate, pause, publish dan unpublish. Kedua-dua RPC memerlukan authenticated dan memadankan p_owner dengan auth.uid(). ID penjual daripada aplikasi berfungsi sebagai semakan akaun semasa. Metadata plugin tidak memberi kuasa database.

Semua tindakan selain create mengunci baris kedai dan memeriksa versi updated_at yang dihantar semula sebagai rentetan asal. Semasa publish, pangkalan data mengesahkan semula kandungan, pemilikan dan harga. Jika satu baris gagal, seluruh pilihan dibatalkan. Tiada mutasi inventori, invois, pelanggan atau wallet oleh kedua-dua RPC. Katalog awam hanya menggunakan laluan baca sedia ada. Untuk mengundur UI, matikan flag build. Jeda kedai secara berasingan jika bacaan awam perlu dihentikan.

## Ujian

- Dari akar projek jalankan `node --test tests/vault-offers.test.js`, `npm test`, `npm run lint:security` dan `npm run build` dengan konfigurasi staging. Jalankan semakan keselamatan pada direktori hasil build sebenar.
- Dari [makmal PostgreSQL](../tests/database/README.md) jalankan `node --test <laluan-mutlak-ke-vault-catalog.mjs>`. Runner memuatkan 99 hingga 101. [Probe 101](../tests/database/vault-management.sql) memerlukan dua identiti rekaan dalam transaksi yang dibatalkan. Jangan jalankan terhadap akaun sebenar.
- Staging menerima migration 101 melalui transaksi SQL terus selepas backup logik, ujian pemulihan jadual items ke kluster sementara dan simulasi rollback. Tiada migration production atau perubahan Hostinger. 4C.3B masih diperlukan sebelum menyambungkan Preview Vault.
- Edge desktop dan paparan 390 × 844 lulus dengan dua variasi rekaan. Ujian menyemak harga khas RM90.40, stok ditempah, ID produk yang dikongsi, nyahaktif pengurusan dengan API masih tersedia, jeda dengan respons 404 dan penarikan satu variasi mengikut SKU. Akaun ujian sementara dibuang. Selepas ujian, 12 akaun, 106 item, 13 tempahan, 17 invois, 13 wallet dan kosong kedai serta listing Vault.
