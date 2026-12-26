# Kebijakan Privasi SIMGOS Lab Label

Berlaku sejak 26 Desember 2026.

Ekstensi ini bekerja pada halaman SIMGOS RS / SIMpel (`/apps/SIMpel/`) yang dibuka pengguna.

**Data yang diproses:** data kunjungan dan hasil laboratorium pada halaman tersebut, nama akun yang sedang login (untuk memilih dokter otomatis), serta nama, ID, dan NIP dokter.

**Penggunaan:** hanya untuk menampilkan label dan filter, mengisi CATATAN dan DOKTER, serta menjalankan proses SUBMIT saat pengguna mengkliknya.

**Pengiriman:** permintaan hanya dikirim ke server SIMGOS yang sedang dibuka pengguna, memakai sesi login pengguna. Koneksi mengikuti alamat server tersebut, yaitu HTTP. Tidak ada data yang dikirim ke pengembang atau pihak ketiga, dan tidak ada analitik atau iklan.

**Penyimpanan:** daftar dokter, dokter aktif, dan aturan catatan disimpan lokal di browser. Hasil laboratorium dan data pasien tidak disimpan permanen oleh ekstensi. Data lokal terhapus saat ekstensi dihapus; ID dokter terakhir di penyimpanan situs SIMGOS dapat dihapus dengan membersihkan data situs.

Data tidak dijual, tidak dipakai untuk iklan atau penilaian kredit, dan tidak digunakan di luar tujuan di atas.

**Kontak:** https://github.com/aansubarkah/simgos-lab-dr-automate/issues
