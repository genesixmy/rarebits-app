# 4L.4 · Latihan pemulihan Kedai Online

**2 Januari 2027.** Ujian tempatan lulus dengan pengecualian pada data sumber. Pemulihan penuh Auth dan Storage di persekitaran Supabase yang berasingan masih terbuka. Kekalkan sekatan akses pembeli di hos UAT sehingga semakan hos, pemulihan penuh dan penerimaan pemilik selesai.

## Bukti latihan

Sumber ialah `rarebits-staging` selepas migrasi 127. Bacaan pangkalan data dan muat turun Storage tidak mengubah rekod sumber. Semua ujian yang menulis data menggunakan salinan sementara di PostgreSQL 18 pada loopback. Arkib asal kekal utuh. Semasa membaca skema, alat mengabaikan 810 pilihan lajur `pg_attver` yang tidak disokong oleh pelayan tempatan.

| Semakan | Hasil |
| --- | --- |
| Aplikasi | 82 jadual daripada `public` dan `rarebits_internal` dipulihkan bersama kekangan dan geran. Dua kedai, lapan pesanan, tujuh acara dan dua pesanan dengan catatan kewangan. Tiada perbezaan dalam semakan lejar. |
| Identiti | 15 pengguna dan 16 identiti diwakili dengan metadata terhad. Sesi rekaan untuk dua penjual aktif dan dua pembeli mengesahkan pemisahan akses dan sejarah tiga pesanan berpaut. |
| Fail | 5 avatar, 20 gambar item dan 9 resit. Kesemua 34 salinan sepadan dengan SHA-256 dan saiz sumber, berjumlah 1,349,827 bait. Ujian mengesan kerosakan yang disengajakan pada satu salinan sementara dan memulihkannya daripada fail asal. |
| Kandungan | 27 gambar boleh dinyahkod. Dua daripada tujuh PDF mempunyai halaman yang dapat dibaca oleh penghurai. |
| Galeri | Tujuh penyenaraian aktif melepasi semakan kelulusan. Pautan lama untuk satu gambar ujian tidak mengembalikan laluan fail selepas perubahan versi atau kehilangan pemilik. |
| Pautan | Tiada rujukan hilang atau pemilik bercanggah dalam medan yang disemak oleh [audit](../../tools/vault-recovery-audit.sql). Liputan merangkumi avatar, media item, gambar utama, gambar kumpulan dan laluan resit transaksi. |

### Pengecualian sumber

- Lima PDF dalam `wallet_receipts` masing-masing 33 bait dengan SHA-256 yang sama. Empat transaksi merujuk kepadanya. Tiada transaksi tersebut milik penjual aktif. Semak sumber asal jika resit diperlukan. Jangan hasilkan resit gantian daripada andaian.
- Dua belas objek tiada `owner_id`, empat bagi setiap bucket. Sepuluh rujukan dikesan dalam medan yang disemak. Tiada rujukan ini milik penjual aktif. Jangan teka pemilik daripada nama fail atau laluan. Sahkan pemilikan sebelum sebarang pembetulan.
- Kedua-dua kiraan boleh bertindih. Tiada fail dipadam atau ditulis semula. Semak semula setiap pengecualian jika data sumber berubah. Ujian gagal jika resit yang gagal dibaca atau rujukan tanpa pemilik melibatkan penjual aktif dalam medan yang diuji.

## Menyediakan salinan latihan

1. Sahkan projek staging, migrasi akhir dan akses operator. Gunakan tempoh tanpa penulisan atau tempahan aktif. Asingkan direktori peribadi di luar Git dan folder web. Hadkan akses kepada operator sahaja, termasuk fail sementara. Simpan bukti checksum berasingan daripada arkib untuk pengesahan asal.
2. Jalankan [audit agregat](../../tools/vault-recovery-audit.sql) dan semakan lejar pada sumber. Simpan hanya ringkasan untuk perbandingan. Jalankan `pg_dump --format=custom --schema=public --schema=rarebits_internal --lock-wait-timeout=5s --file=app.dump` melalui sambungan yang disahkan. Semak senarai jadual dan kebolehbacaan arkib dengan `pg_restore`.
3. Baca [inventori terhad](../../tools/vault-recovery-inventory.sql) terus ke memori operator. Gunakan nilai JSON dalam lajur `inventory`. Jangan cetak hasil. Nama objek serta data dalam arkib aplikasi boleh mengandungi maklumat peribadi.
4. Muat turun setiap fail melalui API Storage menggunakan bucket dan nama daripada inventori. Gunakan akses pentadbir staging di pihak pelayan sahaja. Simpan salinan di `objects/<UUID>` mengikut ID objek. Semak saiz, tambah medan `sha256` dalam format heksadesimal pada setiap entri `objects` dan baca semula fail untuk perbandingan. Ulang bacaan inventori sumber sebelum menerima salinan. Ulang pengambilan jika metadata berubah. Bacaan pangkalan data dan Storage ini berasingan dan tidak menjamin satu titik masa yang sama.
5. Simpan JSON lengkap sebagai `inventory.json` dalam UTF-8. Simpan `app.dump.sha256` dan `inventory.json.sha256` dengan hash SHA-256 dalam heksadesimal, dua ruang dan nama fail. Jangan masukkan token, kata laluan Auth atau sesi ke dalam inventori. Jangan letakkan arkib, inventori atau fail Storage dalam repo.
6. Ikut [arahan ujian tempatan](../../tests/database/README.md#staging-recovery-after-migration-127-4l4). Bandingkan jumlah sumber dan hasil pemulihan. Semak amaran PDF serta pemilik walaupun proses keluar dengan kod sifar. Jika proses terganggu, pastikan kluster latihan berhenti dan semak folder sementara sebelum membersihkan sebarang salinan.

## Sebelum mengesahkan pemulihan penuh

Gunakan projek Supabase terpencil yang diluluskan. Uji pemulihan identiti sebenar termasuk pautan UUID, log masuk Google, sesi penjual dan sejarah pembeli. Uji dasar Storage dengan memuat naik salinan melalui API, termasuk bacaan resit oleh pemilik dan penolakan akses pengguna lain. Sahkan versi, ETag dan kelulusan media selepas muat naik. Jika metadata berubah, semak semula gambar dan dapatkan kelulusan penjual sebelum penerbitan. Jangan menyalin jadual tiruan Auth atau Storage ke projek sebenar.

Rekod tempoh pemulihan, kehilangan data jika ada, dan keputusan untuk setiap pengecualian. Latihan tempatan ini tidak mengukur tempoh pemulihan penuh atau mengesahkan sandaran luar peranti.
