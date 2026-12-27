# Plugin Runtime

Keputusan akses bermula dengan manifest. Hanya plugin yang tersedia untuk pengurusan boleh diaktifkan oleh pengguna. Status global, akses pembelian dan plugin tersembunyi tetap dikawal oleh runtime.

Gunakan `usePluginPreferences().canManage(slug)` untuk menu dan laluan pengurusan dalaman. Simpan pilihan sebagai boolean `rarebit_plugin_<slug>` dalam metadata Supabase Auth bagi akaun semasa. Jika tiada pilihan, ikut tetapan manifest. Kekalkan slug apabila menaik taraf plugin. Muat semula halaman atau kembali ke tab untuk menyemak pilihan terkini daripada peranti lain.

Suis ini mengawal paparan aplikasi sahaja. Metadata pengguna boleh disunting sendiri dan tidak boleh digunakan untuk memberi kebenaran pangkalan data. Kekalkan RLS, semakan pemilikan dan peraturan penerbitan awam. Laluan spectator `/tournament/:publicCode` tidak bergantung pada suis dalaman. Untuk menghentikan perkongsian, urus penerbitan pautan berkenaan secara berasingan.

Ujian `tests/database/pilot-flow.mjs` menggunakan Auth dan RPC simulasi. Semak juga tetapan dengan dua akaun dan dua peranti pada projek ujian sebelum pelepasan.
