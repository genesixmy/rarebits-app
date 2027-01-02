# Kesediaan Kedai Online 4L

Semakan pada 2 Januari 2027 menggunakan RareBits `e8774b7f` bersama perubahan 4L dan Vault `d6b23c2`.

**Keputusan.** Ujian tempatan lulus. Tangguhkan pelancaran 4M sehingga pemulihan perkhidmatan sebenar, pemasangan staging dan penerimaan pengguna selesai. Tiada perubahan dibuat pada staging, production, DNS, Hostinger atau Stripe semasa semakan ini.

## Pemulihan dan padanan rekod

[Ujian PostgreSQL](../../tests/database/README.md#four-shop-recovery-4l) menggunakan empat kedai rekaan, SKU yang sama dan seorang pembeli. Tiga pesanan menghasilkan invois dan satu dibatalkan. Selepas jualan, dua bayaran balik dan pembatalan, tiada tempahan stok aktif.

| Kedai | Jualan | Bayaran balik | Jualan bersih | Baki Wallet | Baki unit |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | RM31 | RM0 | RM31 | RM131 | 0 |
| B | RM62 | RM5 | RM57 | RM257 | 0 |
| C | RM93 | RM93 | RM0 | RM300 | 0 |
| D | RM0 | RM0 | RM0 | RM400 | 4 |

- PostgreSQL 18 memulihkan arkib ke pangkalan data kosong dalam kluster ujian yang sama. Kandungan 86 jadual sepadan. Peranan kluster sedia ada digunakan semula. Auth dan Storage disimulasikan.
- Selepas pemulihan, semakan akses penjual dan sejarah pembeli lulus. Penghantaran semula acara jualan dan bayaran balik tidak menggandakan catatan. Acara untuk kedai yang salah ditolak.
- [Semakan SQL baca sahaja](../../tools/vault-reconciliation.sql) mengesan perbezaan satu sen pada jumlah bayaran balik dan jumlah akhir invois. Perubahan ujian dibatalkan dalam transaksi dan semakan seterusnya bersih.

**Had ZIP akaun RareBits.** Eksport menyertakan invois dan transaksi berkaitan. Ia tidak memulihkan tetapan laman kedai, pautan identiti pembeli atau sejarah pesanan dalaman. Jika menggunakan ZIP, semak tempahan inventori yang mungkin tiada pautan checkout sebelum membuka jualan. Jangan lepaskan stok secara pukal. Lihat [panduan backup](../learning-center/10-data-safety-backup-restore.md).

## Pemerhatian staging

Semakan baca sahaja dibuat pada `rarebits-staging`. Angka ini menggambarkan keadaan ketika semakan.

- Dua pesanan berinvois. Semua pembilang ketidakpadanan dan semakan manual dalam laporan SQL bernilai sifar. Catatan bayaran balik dipadankan melalui `invoice_refunds.wallet_transaction_id`. Laporan ini tidak menyemak penyata Stripe atau semua transaksi di luar kedai.
- Tiada pegangan stok checkout aktif. Penjadual luput berjaya 10 kali dalam 10 minit terakhir.
- Kesemua 14 jadual dalaman Vault mengaktifkan RLS. Peranan `anon` dan `authenticated` tiada akses terus untuk membaca atau menulis pada jadual tersebut dan tiada kebenaran melaksanakan empat fungsi dalaman yang disemak. Semakan ini meliputi akses yang diperiksa sahaja.
- Sejarah migrasi CLI kosong. Struktur kelulusan pembeli 120 ditemui. Penanda skema untuk 121 hingga 127 tidak ditemui. Jangan gunakan sejarah CLI sahaja untuk menentukan migrasi yang patut dijalankan.

## Bukti ujian tambahan

| Ujian | Keputusan |
| --- | --- |
| RareBits | 60 ujian teras, 29 ujian Node berkaitan Vault, 143 ujian pangkalan data dan 15 ujian Deno lulus |
| Binaan RareBits terasing | Binaan, semakan keselamatan frontend, `pilot-flow.mjs` dan `sales-flow.mjs` lulus termasuk paparan skop ZIP |
| PostgreSQL tempatan | Ujian serentak stok, jualan, tempahan, jemputan, domain dan pemulihan empat kedai lulus |
| Vault | 73 ujian unit, binaan dan ujian pelayar berbilang kedai pada telefon simulasi dan desktop lulus |

Pemilik sebelum ini mengesahkan login Google, pembatalan RM125 dan pembaikan kelipan di port 4105. Ujian pembaikan 4K.4 menggunakan data rekaan. [Log penggunaan 10 hari](SMOKE_TEST_10DAY_LOG.md) belum membuktikan penerimaan pengguna bagi keseluruhan aliran.

## Langkah sebelum 4M

1. **4L.1 dicadangkan untuk latihan migrasi staging.** Sahkan sasaran, salinan pemulihan yang boleh digunakan dan pelan kembali ke versi sebelumnya. Bandingkan skema serta versi fungsi yang sedang digunakan. Uji 121 hingga 127 mengikut urutan dalam persekitaran terasing sebelum menukar staging. Semak domain, asal permintaan pembeli dan checkout, serta nombor invois serentak. Migrasi 124 menutup bayaran ujian apabila skop kosong. Kenal pasti kedai contoh dan uji acara lewat sebelum membenarkan bayaran ujian.
2. **Latihan pemulihan perkhidmatan.** Pulihkan pangkalan data, akses peranan, identiti Auth dan fail Storage ke sasaran berasingan. Sahkan fail boleh dibuka, akses setiap kedai, sejarah, stok, invois dan Wallet. Jika hasil berbeza, hentikan penulisan pada sasaran ujian, kekalkan salinan asal dan pulihkan versi serasi sebelum mengulang semakan. Jangan timpa projek aktif.
3. **Ujian hos.** Katalog Hostinger 4J.4 dihadkan kepada peranti. Login dan checkout 4105 melalui pelayan tempatan. Sahkan cara proksi mengendalikan pengepala dan perlindungan log sensitif sebelum membuka login di hos. Semak domain serta pautan kembali Google. Kekalkan bayaran sebenar dimatikan.
4. **Penerimaan pengguna.** Ulang simpanan draf semasa carian produk, troli semasa membaca maklumat penghantaran, pembatalan dan semakan sejarah pada peranti sebenar. Rekod penggunaan dan keputusan pemilik sebelum pelancaran.
