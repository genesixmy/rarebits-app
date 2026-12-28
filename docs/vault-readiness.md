# Fasa 3G.3 — Persediaan RareBits untuk Vault

Semakan 28 Disember 2026 pada branch `feature/3g1-reservations` selepas 3G.2. Cadangan ini belum mengaktifkan penyegerakan. Bukti Vault datang daripada laporan teknikal yang dibekalkan pemilik. Keupayaan checkout, API dan acara perlu dibuktikan dengan kedai ujian.

## Keputusan audit yang boleh diulang

Jalankan [pertanyaan agregat](../tools/inventory-readiness.sql) dalam sesi baca sahaja pada projek yang disahkan. Akses RLS menentukan skop kiraan. Simpan hasil operasi secara peribadi. Semakan indeks dan nama kolum ialah petunjuk sahaja. Semak definisi sebenar sebelum menambah constraint.

- Migration 19 menambah `items.sku` sebagai teks pilihan. `src/App.jsx` membuang ruang tepi ketika menyimpan dan mencari tanpa membezakan huruf besar. Semasa audit 3G.3, tiada indeks unik SKU atau kod terisi dalam sampel staging. Migration 95 kini melindungi keunikan SKU pada staging.
- Stok dan harga berada pada item. Baris invois dan tempahan merujuk item. Tiada pemetaan variasi Vault dalam aliran ini. Fungsi Edge semasa mengurus eksport dan pemulihan.
- `src/App.jsx` dan `src/components/ItemList.jsx` mendahulukan baris tempahan dan menggunakan kaunter lama sebagai sandaran. `src/lib/inventoryStatus.js` boleh memaparkan satu unit jika kuantiti tidak dapat dibaca. Migration 13 menggunakan nilai lebih besar antara kaunter dan jumlah baris untuk katalog.
- `InvoiceFormPage.jsx` dan migration 93 membenarkan pelanggan dikenal pasti menggunakan tempahannya. Migration 93 sudah diuji pada staging. Pengiraan bayaran berdasarkan kuantiti sahaja tidak memadai untuk menolak item berstatus terjual yang masih mempunyai baki positif. Fasa 3G.4 menambah semakan untuk kes ini pada borang, kad, katalog, draf dan bayaran. Migration 94 telah diuji pada staging sahaja.

Untuk menguji pertanyaan, gunakan makmal persendirian dalam [panduan database](../tests/database/README.md). Jalankan `node --test <laluan-mutlak-ke-inventory-readiness.mjs>` dari folder makmal. Ujian menggunakan data rekaan dan menjalankan pertanyaan dalam mod baca sahaja.

## Langkah 1 — Sahkan stok sebelum menjana SKU

1. Bandingkan item terjual yang kuantitinya positif dengan invois, jualan manual dan rekod wallet. Sahkan sama ada kuantiti itu rekod sejarah atau stok sebenar. Elakkan menukar kuantiti secara pukal atau merekod jualan kali kedua.
2. Untuk status reserved tanpa tempahan, semak medan pelanggan lama, nota dan bukti deposit. Pulihkan tempahan jika sah atau lepaskan selepas pengesahan. Sekat penerbitan sehingga selesai.
3. Gunakan satu definisi stok awam pada server. Jika status terjual, kuantiti kosong atau tidak sah, tempahan melebihi stok, kaunter bercanggah atau status tidak sepadan, hantar sifar dan tandakan untuk semakan. Bagi data sah, stok bebas ialah maksimum antara sifar dan kuantiti fizikal ditolak jumlah tempahan aktif. Jangan tolak kaunter dua kali.
4. Contoh lima unit dan empat ditempah memberikan satu unit kepada Vault. Pelanggan dengan tiga unit ditempah boleh membeli sehingga empat melalui invois dalaman.

## Fasa 3G.5 — SKU pada staging

Untuk item baharu, kosongkan ruangan SKU bagi mendapatkan kod automatik atau masukkan kod sendiri. Setiap pemilik mempunyai turutan sendiri bermula dengan `RB-000001`. Huruf diseragamkan kepada huruf besar dan ruang di kedua-dua hujung dibuang. Kod yang sudah digunakan oleh item lain, termasuk item terjual, tidak boleh didaftarkan dalam akaun yang sama.

Untuk item lama, buka **Inventori → Jana SKU**, pilih sehingga 100 item dan tekan **Pratonton SKU**. Gunakan **Ubah pilihan** untuk kembali. Hanya **Sahkan** menyimpan kod. Pratonton mengikut tarikh rekod dicipta dan ID item. Jika pilihan atau kod sudah berubah, semak pratonton baharu. Proses ini tidak mengubah harga, stok atau tempahan. Mengedit item lama tanpa mengisi SKU masih dibenarkan. Kod sedia ada boleh diganti dengan kod unik tetapi tidak boleh dikosongkan.

Gunakan UUID item sebagai identiti kekal. Selepas integrasi dibina, simpan pemetaan mengikut pemilik, kedai, ID variasi Vault dan UUID item. Gunakan SKU untuk mencadangkan padanan awal sahaja. Jangan menukar pautan apabila SKU disunting. Pemulihan ke akaun berbeza menghasilkan ID baharu. Sahkan semula pemetaan sebelum membenarkan penyegerakan. Tiada panggilan Vault atau pendaftaran variasi dalam 3G.5.

## Langkah 2 — Daftar produk dan variasi sekali

- Jadikan RareBits sumber stok. Tambah kumpulan produk pilihan dan grid variasi. Isi nama, kategori dan gambar bersama sekali. Setiap baris menyimpan pilihan variasi, keadaan, kos, harga, kuantiti, gambar khusus dan SKU. Sediakan tampal senarai, salin nilai bersama, pratonton ralat setiap baris dan simpan dalam satu transaksi.
- Satu produk dengan 20 pilihan menghasilkan satu kumpulan dan 20 item. Hanya gabungkan unit yang benar-benar boleh saling menggantikan. Barang terpakai unik dengan keadaan atau aksesori berbeza mendapat SKU sendiri dan kuantiti satu. Item sedia ada kekal boleh digunakan tanpa kumpulan.
- Kekalkan UUID item sebagai identiti dalaman. Cadangan SKU automatik ialah `RB-000001` daripada nombor unik per pemilik yang diperuntukkan server. Benarkan SKU sedia ada yang sah. Buang ruang tepi dan seragamkan huruf besar. Tetapkan keunikan per pemilik merentas item aktif dan arkib. Elakkan guna semula kod terjual.
- Wajibkan SKU sebelum dipautkan. Mulakan dengan pratonton item yang dipilih sahaja. Padankan SKU tepat yang unik selepas normalisasi dan sahkan pemetaan secara manual. Nama dan susunan variasi tidak menentukan identiti. Rekod pemilik, kedai, ID produk, ID variasi dan ID item. Kuatkuasakan satu padanan bagi setiap variasi dan satu variasi bagi setiap item dalam kedai. Perubahan SKU tidak boleh menukar pautan secara senyap.
- Uji 20 variasi, SKU kosong, pendua dalam borang dan antara dua sesi, SKU sama antara pemilik, edit satu variasi dan pemulihan backup. Selepas pemulihan ke akaun baharu, kekalkan pautan luar tidak aktif sehingga dipadankan semula.

### Fasa 3G.6A — Struktur kumpulan di staging

`product_groups` menyimpan nama, kategori, penerangan, gambar bersama dan senarai atribut mengikut turutan paparan. `product_variants` menghubungkan satu item kepada maksimum satu kumpulan pemilik yang sama. Stok, SKU, harga, gambar khusus, tempahan dan jualan masih merujuk kepada item. Item lama kekal berdiri sendiri. Memadam kumpulan hanya membuang pautan variasi. Ia tidak memadam item atau fail gambar.

Panggil `create_product_group(p_group, p_variants)` dengan sesi pengguna. Contoh dua variasi untuk watak yang sama ialah

```json
{
  "p_group": {
    "name": "Core ID",
    "category": "Rider",
    "attribute_names": ["Character", "Condition", "Version"],
    "image_urls": []
  },
  "p_variants": [
    {
      "item": {"name": "A • Loose DX", "quantity": 1, "cost_price": 10, "selling_price": 25},
      "attributes": {"Character": "A", "Condition": "Loose", "Version": "DX"}
    },
    {
      "item": {"name": "A • Boxed DX", "quantity": 1, "cost_price": 18, "selling_price": 40},
      "attributes": {"Character": "A", "Condition": "Boxed", "Version": "DX"},
      "image_urls": [],
      "reservations": []
    }
  ]
}
```

Hanya kombinasi yang dihantar akan didaftarkan. Setiap baris mesti melengkapkan semua atribut. Nilai pendua disemak tanpa membezakan huruf besar atau kecil dan ruang berulang. Guna atribut tambahan untuk membezakan unit terpakai yang unik. Jangan ubah set nama atribut selagi kumpulan masih mempunyai variasi. SKU boleh ditetapkan melalui `item.sku` atau dijana oleh pelayan. Hasilnya mengandungi `group_id` dan `variants` mengikut turutan input dengan `item_id` dan `sku` masing-masing.

Semua rekod pangkalan data disimpan dalam satu transaksi. Muat naik Storage berlaku berasingan. Borang perlu mengekalkan fail untuk percubaan semula atau membersihkan hanya fail baharu yang tidak dirujuk jika simpan gagal.

### Fasa 3G.6B — Inventori → Tambah Variasi

1. Pilih kategori dan isi nama produk. Nama atribut boleh diubah, ditambah atau dibuang. Isi satu baris bagi setiap kombinasi sebenar.
2. Salin baris untuk mengekalkan pilihan, kuantiti, kos dan harga. SKU serta gambar khusus tidak disalin. Untuk senarai panjang, tampal lajur atribut daripada spreadsheet tanpa tajuk mengikut susunan pada skrin. Setiap baris baharu mengambil kuantiti dan harga daripada baris pertama.
3. Semak semua baris sebelum simpan. Pratonton mengutamakan gambar khusus, kemudian gambar kumpulan. Gambar bersama kekal pada kumpulan sahaja.
4. Jika status simpan belum pasti, muat semula inventori dan semak item sebelum mendaftar semula. Aplikasi tidak memadam gambar atau mengulangi permintaan secara automatik dalam keadaan ini.

### Fasa 3G.6C — Paparan inventori

- Paparan **Berkumpulan** menyenaraikan kumpulan dan item tunggal. Klik nama kumpulan untuk melihat variasi. **Setiap item** memaparkan semua kad secara berasingan. Pelayar menyimpan pilihan paparan mengikut akaun.
- Carian nama kumpulan, nilai atribut atau SKU membuka kumpulan yang sepadan. Ringkasan stok, tempahan dan baki tersedia mengikut penapis aktif. Stok lama berstatus terjual tidak dikira. Susunan lalai dalam kumpulan mengikut turutan pendaftaran variasi.
- Pilih, jual atau sunting pada kad item. Gambar khusus didahulukan. Gambar kumpulan dipaparkan jika gambar khusus tiada tanpa menyalinnya ke rekod item.

### Fasa 3G.6D — Inventori → Gabung Item

1. Cari dan pilih item tanpa kumpulan. Semak gambar, nama, SKU, rak dan hujung ID untuk membezakan item yang serupa. Item terjual dan bertempah boleh dipilih. SKU kosong kekal kosong.
2. Buat kumpulan baharu dan namakan atribut, atau pilih kumpulan yang sudah mempunyai variasi. Pilihan kedua menggunakan atribut kumpulan tersebut. Masukkan kombinasi berbeza untuk setiap item. Susunan pilihan menentukan susunan variasi baharu.
3. Klik **Pratonton**. Semak setiap padanan sebelum memilih **Sahkan gabungan**. Hanya kumpulan dan pautan variasi baharu ditulis. Stok, tempahan, sejarah invois dan akaun wallet terus menggunakan rekod asal.
4. Jika item berubah, tutup borang dan pilih semula selepas muat semula. Jika sambungan terputus ketika menyimpan, semak kumpulan sebelum mencuba lagi. Fungsi ini tidak memindahkan item yang sudah berada dalam kumpulan lain.

### Fasa 3G.6E — Semakan jualan dan pemulihan

Ujian tempatan dan staging pada 28 Disember 2026 meliputi jualan dua variasi bernama sama, tempahan, pembatalan, pemulangan terpilih serta pemulihan ke akaun kosong. Dalam borang dan butiran invois dalaman, semak SKU sebelum menjual atau memulangkan item. Item tanpa SKU memaparkan lapan aksara terakhir ID. Nama asal item dikekalkan.

Pemulihan ke akaun lain menjana ID baharu dan nombor invois bermula dengan `DR-`. Sahkan semula pautan menggunakan baris invois dan SKU sebelum sebarang penyegerakan luar. Lihat [rekod ujian](operations/PRODUCTION_RELEASE_MANIFEST.md#phase-3g6e-staging-evidence-28-december-2026). Pelancaran production dan penerbitan ke Vault kekal berasingan.

## Langkah 3 — Buktikan kemampuan Vault sebelum automasi

Laporan pemilik menyebut variasi tanpa SKU, backorder aktif pada sampel, tiada webhook keluar yang dikonfigurasi dan tiada bukti semakan stok RareBits sebelum bayaran. Sahkan status saluran jualan, kebolehan mematikan backorder per variasi, akses API tulis dan baca semula stok, had panggilan, contoh payload, tandatangan dan polisi penghantaran semula.

| Peristiwa | Kelakuan yang perlu diuji |
| --- | --- |
| Tempahan dalaman dibuat, berubah atau dilepas | Simpan perubahan stok dan tugas penghantaran bersama. Hantar baki mutlak terkini mengikut versi variasi. Semak semula selepas kegagalan atau mesej lewat. |
| Checkout bermula | Jika disokong, dapatkan kunci stok sementara secara atomik sebelum bayaran. Lepaskan apabila gagal atau tamat tempoh. Tetapkan tempoh khas untuk deposit bank. |
| Bayaran disahkan | Semak pesanan, MYR, jumlah, diskaun, penghantaran dan semua variasi. Gunakan satu operasi jualan dengan kawalan pemilik, satu invois dan satu kredit bagi bayaran penuh. Pesanan manual belum dibayar tidak mengkredit wallet. |
| Pembatalan, refund atau pemulangan | Lepaskan tempahan belum dibayar. Bezakan pembatalan bayaran, goodwill dan pemulangan fizikal. Tambah stok hanya apabila barang sah kembali atau jualan dibatalkan sebelum keluar. |
| Penghantaran | Kemas kini pemenuhan pesanan tanpa catatan jualan baharu. |
| Acara berulang, lewat atau stok tak cukup | Semak status pesanan asal. Jangan gandakan jualan atau ambil tempahan pelanggan lain. Asingkan konflik berbayar untuk tindakan pemilik. |

Webhook selepas bayaran tidak menjamin kunci semasa checkout. Tanpa sokongan pra-bayaran, asingkan unit unik kepada satu saluran sahaja atau kekalkan pengesahan manual. Jangan jual unit terakhir serentak di dua saluran berdasarkan kemas kini stok tertunda.

Penerima HTTPS perlu mengesahkan tandatangan badan asal, kedai dan kesegaran acara mengikut spesifikasi penyedia. Simpan rahsia di server. Gunakan kekangan unik per kedai dan ID acara serta ID pesanan, bayaran dan refund untuk mengelakkan catatan berganda walaupun ID acara berubah. Simpan acara secara tahan lama sebelum mengakui penerimaan. Cuba semula kegagalan sementara dan sediakan laporan perbezaan stok serta wallet. Jangan gunakan kunci pentadbir dalam pelayar. RPC pembayaran semasa menyemak `auth.uid()` dan memerlukan reka bentuk autorisasi server yang terhad.

Mulakan dengan satu variasi ujian dan rekonsiliasi baca sahaja. Uji pembayaran serentak, sambungan putus, acara terbalik, penghantaran berulang, refund separa dan jualan tempahan sebelum memperluas kepada 20 variasi. Tetapkan tarikh mula dan padankan pesanan sejarah secara berasingan supaya jualan lama tidak dimasukkan semula.
