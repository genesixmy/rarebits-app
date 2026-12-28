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
