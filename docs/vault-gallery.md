# Vault 4D.1 — Galeri produk dan variasi

29 Disember 2026 · RareBits staging sahaja. [Pengurusan penjual](vault-management.md) menggunakan [API Vault](vault-api.md) dengan Edge Function vault-catalog versi 2. Frontend pembeli Hostinger belum disambungkan.

## Semakan penjual

1. Di Inventori staging, pilih produk dengan gambar kumpulan dan variasi. Semasa mendaftar kumpulan, tetapkan gambar pertama sebagai gambar utama. Untuk item tunggal, semak gambar utama di borang item.
2. Buka Vault → Urus Katalog. Pilih variasi, kemudian Pratonton. Semak gambar besar dan tekan setiap imej kecil. Variasi tanpa gambar khusus menggunakan galeri kumpulan. Jika kedua-duanya kosong, produk boleh diterbitkan tanpa gambar.
3. Tandakan **Sertakan gambar ini di Vault** bagi setiap variasi yang dipersetujui. Semua gambar yang layak dalam kedua-dua galeri disertakan bersama. Buang pilihan jika mahu mengeluarkan semua gambar daripada variasi itu. Semak juga kandungan fail dan metadata peribadi kerana API menghantar fail asal.
4. Sahkan penerbitan. Kedai draf atau dijeda kekal tertutup. Apabila kedai aktif, perubahan berkuat kuasa selepas simpanan. Perubahan fail, susunan atau pautan pada galeri yang sudah diluluskan menyebabkan variasi memerlukan semakan semula. Ulang pratonton dan kelulusan.
5. Tarik balik variasi atau jeda kedai untuk menyekat bacaan seterusnya melalui Vault. Suis dalaman Plugin Center tidak menyekat API. Bucket item_images asal kekal awam. URL asal sedia ada dan salinan yang telah dimuat turun masih boleh digunakan. Nilai pemindahan ke bucket persendirian secara berasingan sebelum menjanjikan akses terhad di semua saluran.

## Sumber dan kawalan akses

- [Migration 102](../supabase/migrations/20261229000102_vault_gallery.sql) menambah satu konfigurasi projek persendirian dan cap kelulusan media pilihan. Tanpa konfigurasi, tiada fail layak. Tetapkan satu project_ref yang disahkan dalam rarebits_internal.vault_media_source pada sasaran ujian sahaja. Jangan warisi konfigurasi, pautan atau kelulusan apabila memulihkan ke projek atau akaun lain.
- project_ref memadankan URL HTTPS canonical projek Supabase. Laluan satu folder pemilik mesti sepadan dengan owner_id Storage dan pemilik item. Fail JPEG, PNG dan WebP sehingga 5 MiB dengan versi dan ETag yang disokong sahaja. URL luar, bucket lain, laluan bertingkat, pemilik tidak dapat disahkan atau fail tiada tidak disiarkan.
- Maksimum 10 gambar kumpulan mengikut turutan dan 10 gambar setiap variasi mengikut is_cover kemudian position. Medan items.image_url digunakan bagi item tanpa baris item_media. Gambar pertama kumpulan menjadi cover jika ada. Elakkan pendua dalam galeri.
- RPC penjual menyertakan galeri dalam content. Panggilan publish menghantar media_approval bagi pilihan yang diluluskan. Nilai kosong atau ketiadaan medan itu menghasilkan penerbitan tanpa gambar. Empat kelulusan teks sedia ada kekal tanpa gambar tambahan. Gunakan UI terkini untuk mengelakkan penyingkiran gambar apabila menerbitkan semula.
- Respons katalog dan produk menyertakan cover_id, group_images dan images. ID legap ini hanya boleh digunakan melalui API. Gunakan cover_id untuk kad produk. Gunakan images bagi variasi yang dipilih, termasuk gambar kumpulan sebagai sandaran. Pertanyaan stok sahaja kekal ringkas.
- Untuk mengambil satu fail, gunakan GET `<staging-supabase-url>/functions/v1/vault-catalog?store=<public_id>&variant=<variant_id>&image=<id>` dengan header JWT yang sama seperti bacaan katalog. Gunakan ID gambar dan variasi daripada baris yang sama. Baca respons sebagai Blob dan lepaskan URL objek pelayar apabila tidak digunakan. Gunakan muatan mengikut keperluan kerana setiap fail berkongsi kuota 120 bacaan seminit setiap kedai. Uji kapasiti sebelum production.
- Edge menyemak penerbitan melalui RPC khas service_role, memuatkan hanya objek item_images pada projek yang sama, melarang redirect dan menyemak ETag, jenis serta saiz. Tiada URL Storage atau header asal dikembalikan. Hormati no-store, 404 dan 429. Tolak hasil carian lapuk selepas pengguna menukar variasi.

## Bukti ujian

Jalankan `node --test <laluan-mutlak-ke-vault-catalog.mjs>` mengikut [makmal](../tests/database/README.md). Fail vault-storage-fixture.sql dan vault-gallery.sql hanya untuk makmal tempatan. Jangan jalankan pada Storage sebenar. Jalankan juga `deno test --no-config tests/vault-api.test.ts`.

Simulasi staging membandingkan empat listing sedia ada sebelum dan selepas migration. PostgreSQL tempatan menguji susunan, kelulusan dan penggantian versi. Ujian pelayar Edge menggunakan dua PNG rekaan untuk menyemak pilihan penjual, variasi dengan gambar sendiri, sandaran gambar kumpulan, respons binari, penolakan ID silang variasi, jeda kedai dan penarikan balik. Objek sementara dan akaun ujian dibuang. Selepas ujian, bucket kembali kepada 10 objek dan satu kedai draf kekal dengan empat listing asal.
