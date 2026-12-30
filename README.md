# SIMGOS Lab Label - Chrome Extension

Ekstensi Chrome (Manifest V3) untuk **SIMGOS RS / SIMpel** yang memberi **label berwarna** pada daftar **Kunjungan Pasien** sesuai status hasil laboratorium kunjungan tersebut, menyediakan filter **Hasil Lab Lengkap**, serta **auto-isi CATATAN** hasil lab saat klik **Lihat** pada pasien berlabel hijau.

## Cara Memasang di Chrome (dari ZIP Release)

1. Buka halaman **Releases** repo GitHub ini, lalu pilih rilis terbaru (mis. `v1.8.10`).
2. Di bagian **Assets**, unduh file **`simgos-lab-label-vX.Y.Z.zip`**.
3. Ekstrak ZIP ke folder permanen (mis. `D:\simgos-lab-label`). Pastikan file `manifest.json` ada langsung di dalam folder tersebut.
4. Buka `chrome://extensions` di Chrome.
5. Aktifkan **Mode pengembang / Developer mode** (saklar di kanan atas).
6. Klik **Muat yang belum dikemas / Load unpacked**, lalu pilih folder hasil ekstrak.
7. Buka/refresh halaman SIMRS di alamat `http://<IP-SIMRS>/apps/SIMpel/` (ganti `<IP-SIMRS>` dengan alamat server SIMRS Anda), lalu login.
8. Klik **ikon ekstensi SIMGOS Lab Label** di toolbar Chrome -> buka **Dashboard** -> cari & tambahkan dokter, pilih 1 dokter aktif, klik **Simpan Dokter**; atur aturan parameter di tabel bila perlu.
9. Klik menu **Kunjungan Pasien** - label akan muncul otomatis.

> **Update versi:** unduh ZIP rilis terbaru, ganti isi folder ekstensi dengan hasil ekstraknya, lalu buka `chrome://extensions` -> klik **Reload (⟳)** pada kartu **SIMGOS Lab Label** -> refresh tab SIMRS. Ekstensi yang dipasang via *Load unpacked* tidak punya update otomatis dari Chrome.

## Tampilan Label

| Label | Warna | Arti |
|---|---|---|
| `✔ Hasil Lab Ada` | Hijau | **Semua** hasil lab untuk kunjungan ini sudah ada |
| `✔ Hasil Lab Final` | Hijau tua | Kunjungan laboratorium sudah final (`FINAL_HASIL = 1`) |
| `SEBAGIAN HASIL LAB ADA` | Kuning | Pasien punya beberapa pemeriksaan lab, tapi **baru sebagian** yang hasilnya ada (contoh: 4 pemeriksaan/27 parameter, baru 22 parameter terisi) |
| `Belum Ada Hasil Lab` | Abu-abu | Belum ada hasil laboratorium |
| `Memeriksa hasil lab…` | Biru muda | Sedang dicek via AJAX |
| `Gagal cek hasil lab` | Merah | Request AJAX gagal (mis. sesi login berakhir) |

Selain label pada tiap baris:

- Baris dengan hasil lab lengkap (hijau) / sebagian (kuning) diberi **garis aksen di sisi kiri** dan latar berwarna senada.
- Menu sidebar **Kunjungan Pasien** menampilkan pill:
  - hijau **`N hasil`** bila ada kunjungan dengan hasil lab lengkap;
  - kuning **`N sebagian`** bila tidak ada yang lengkap tetapi ada yang sebagian.
  - Tooltip pill mencantumkan jumlah kunjungan lengkap, sebagian, dan total di halaman aktif.
- Arahkan kursor ke label untuk melihat tooltip detail (jumlah parameter/hasil, jumlah pemeriksaan, dll.).

### Filter cepat: dropdown status → **Hasil Lab Lengkap**

Di toolbar grid, dropdown status (bawaan: *Batal Kunjungan / Pasien Berada di ruangan ini / Sedang dilayani / Selesai*) kini mendapat satu opsi tambahan: **Hasil Lab Lengkap**.

- Saat opsi ini dipilih, daftar memuat kunjungan aktif (`STATUS = 1`, pasien berada di ruangan) lalu **hanya menampilkan baris berlabel hijau** (`✔ Hasil Lab Ada` / `✔ Hasil Lab Final`).
- Baris kuning (`SEBAGIAN HASIL LAB ADA`), abu-abu (`Belum Ada Hasil Lab`), dan baris yang masih dicek disembunyikan. Baris error tetap ditampilkan agar kegagalan pengecekan terlihat.
- Memilih opsi status lain (mis. *Selesai*) otomatis menonaktifkan filter ini dan mengembalikan perilaku normal.
- Saat filter aktif, ekstensi menaikkan limit pengambilan data menjadi **500 baris** (`CONFIG.labFilterAllLimit`) sehingga semua kunjungan aktif dari semua halaman ikut dicek dan disaring; baris hijau dari halaman lain ikut tampil tanpa harus pindah halaman.
- Saat memilih status lain, limit/paging dikembalikan ke ukuran normal (25 baris per halaman).
- Opsi disisipkan otomatis oleh ekstensi; saat halaman/workspace dibuka ulang, opsi disisipkan lagi.

### Auto-isi CATATAN saat klik **Lihat** (pasien hijau)

Jika pada daftar **Kunjungan Pasien** Anda mengklik tombol biru **Lihat** pada baris berlabel **hijau** (`✔ Hasil Lab Ada` / `✔ Hasil Lab Final`), ekstensi akan:

1. Mengambil hasil laboratorium kunjungan tersebut.
2. Mencocokkannya dengan aturan di file **`rules/lab-notes.csv`**.
3. Mengisi otomatis textarea bernama **`CATATAN`** pada panel **Hasil Laboratorium** (form Catatan/Saran) di jendela detail kunjungan.

Contoh: aturan `Glukosa Darah Sewaktu (GDS)|Glukosa Darah Sewaktu|>|200|Hiperglikemia` - bila hasil **Glukosa Darah Sewaktu > 200**, maka `CATATAN` terisi **`Hiperglikemia`**. Jika hasil tidak memenuhi aturan mana pun, `CATATAN` dibiarkan apa adanya.

Catatan perilaku:

- Auto-isi **hanya** berjalan untuk baris hijau (hasil lab lengkap). Klik **Lihat** pada baris kuning/abu-abu tidak mengisi apa pun.
- **Default `-`**: jika tidak ada aturan parameter yang cocok/terpenuhi dan `CATATAN` masih kosong, ekstensi mengisi `CATATAN` dengan `-` (bisa diubah lewat `CONFIG.autoFillDefaultNote`). Jika ada aturan yang cocok (mis. GDS > 200 -> `Hiperglikemia`), catatan aturan itulah yang dipakai (meng-override default). Jika `CATATAN` sudah berisi teks, teks lama tidak ditimpa.
- Setiap catatan diakhiri **dua baris baru (`\n\n`)** sehingga catatan lain tertulis di **paragraf baru**. Contoh: satu aturan → `Hiperglikemia\n\n`; tiga aturan → `A\n\nB\n\nC\n\n`.
- Bila `CATATAN` sudah berisi teks, catatan hasil aturan **ditambahkan setelah dua baris baru** (tidak menimpa teks lama) dan tidak diduplikasi jika catatan yang sama sudah ada.
- Nilai juga disinkronkan ke record form, sehingga tinggal klik **Simpan** seperti biasa (ekstensi tidak menyimpan otomatis ke database).

### Tombol **SUBMIT** di atas textarea CATATAN

Pada form **Catatan / Saran** (`layanan.laboratorium.hasil.Form`) disisipkan tombol hijau **SUBMIT** di dua tempat: (1) tepat di atas textarea `CATATAN` (`.simgos-lab-submit-btn`, lebar penuh, tinggi 36px), dan (2) di toolbar bawah form **di sebelah kanan tombol Simpan** (`.simgos-lab-submit-btn--footer`). Keduanya memicu otomasi SUBMIT yang sama (`onSubmitClick()`). Saat diklik, ekstensi menjalankan otomasi submit berurutan:

1. Menerapkan dokter yang dipilih di **Dashboard** (panel Dokter di sidebar menampilkan dokter aktif) ke field **DOKTER** (jika `CATATAN` masih kosong, diisi `-` karena field wajib - bisa diubah via `CONFIG.submitEmptyCatatan`).
2. Klik **Simpan** catatan (kanan bawah) → `PUT /webservice/layanan/catatanhasillab/<KUNJUNGAN>` body `{"CATATAN": "...", "DOKTER": <id>, "KUNJUNGAN": "<nomor>"}`.
3. Klik **Perbarui Data** (ikon 2 panah, kanan atas); tunggu mask loading muncul lalu hilang, data form (`CATATAN` & `DOKTER`) terisi kembali sesuai yang tersimpan, lalu beri jeda ±2,5 detik agar panel Hasil Laboratorium selesai dirender ulang sebelum lanjut.
4. Klik **Preview → Format II** (kiri bawah) → `POST /webservice/plugins/request-report` (`PFORMAT: 2`) membuka jendela **Preview Dokumen**.
5. Di jendela itu klik **Tanda Tangan**.
6. Pada pop-up **Tanda Tangan Dokumen** klik **Ya**; tunggu tombol Tanda Tangan hilang **dan** verifikasi ke server bahwa laporan bertanda tangan baru sudah tercatat (`GET /webservice/plugins/request-report?...REF_ID=<nomor>`, record baru dengan `TTD_TANGGAL` terisi), lalu beri jeda ±2,5 detik agar dokumen bertanda tangan selesai dirender sebelum ditutup (mencegah preview ditutup terlalu cepat sehingga tanda tangan tidak tersimpan).
7. Klik **Tutup** pada jendela Preview Dokumen.
8. Klik tombol **Final** di panel **Hasil Laboratorium** (warna teal dengan ikon centang, sebelah tombol biru/expand di kanan atas panel) -> muncul pop-up **Final Hasil Laboratorium**.
9. Klik **Ya** pada pop-up **Final Hasil Laboratorium**; tunggu sampai muncul toast `Hasil Laboratorium telah difinalkan` / tombol Final panel hilang (`FINAL_HASIL = 1`).
10. Klik tombol **Final Kunjungan** di kanan atas jendela detail (sebelah tombol merah) -> muncul pop-up **Final Kunjungan**.
11. Klik **Ya** pada pop-up **Final Kunjungan**; tunggu sampai muncul toast `Kunjungan telah difinalkan` / tombol Batalkan Final muncul (`STATUS = 2`), lalu reload diselesaikan.

Selama proses berjalan, tombol berubah menjadi **MEMPROSES...**, muncul **overlay animasi braille di tengah layar** (`⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏`) yang menampilkan nama prosedur yang sedang dijalankan tanpa angka langkah (mis. `Memproses SUBMIT...` + `Preview Format II`), dan tombol tidak bisa diklik ulang. Jika ada langkah gagal, overlay hilang dan muncul toast `SUBMIT gagal: <Langkah X: ...> - <alasan>` (mis. `Langkah 4: Preview Format II - Waktu tunggu habis`) dan detail error di Console; tombol kembali aktif. Setiap langkah juga dicatat di Console dengan prefix `[SIMGOS Lab Label] SUBMIT: ...` untuk memudahkan diagnosa.

**Catatan:** field `CATATAN` bersifat wajib di SIMGOS (`allowBlank: false`). Jika aturan CSV tidak menghasilkan catatan (mis. hasil normal), otomasi otomatis mengisinya dengan `-` agar validasi Simpan lolos.

### Panel Dokter di sidebar & auto-isi DOKTER

Di bawah menu sidebar **Kunjungan Pasien** ekstensi menampilkan panel kecil berisi dropdown **Dokter** (mengambang tepat di bawah baris menu tersebut) beserta tombol **Dashboard**.

- Dokter **tidak disimpan di repo**; daftar dokter diambil dari API SIMRS `/webservice/general/dokter?RUANGAN=107060201&STATUS=1&start=0&limit=200&JENIS=5&PELAYANAN=1&page=1` melalui halaman **Dashboard**.
- Dashboard menyimpan **beberapa dokter** sekaligus (daftar dokter tersimpan); panel dropdown di sidebar menampilkan semua dokter tersimpan dan dipakai untuk memilih **1 dokter aktif** (dokter aktif disimpan di `simgosLabLabel.selectedDoctor`).
- **Auto-pilih dokter dari akun login**: saat halaman dimuat, ekstensi mengambil nama akun login dari `GET /webservice/authentication/isAuthenticate` (`data.NAME`) lalu memilih otomatis dokter di dropdown dengan **skor text similarity tertinggi** terhadap nama akun tersebut (selalu memilih skor tertinggi selama daftar dokter tidak kosong). Jika pengguna mengganti dropdown secara manual, pilihan manual dipakai untuk sesi halaman itu. Bisa dimatikan lewat `CONFIG.autoSelectDoctorByAccount`.
- Daftar dokter tersimpan juga ditulis sebagai CSV lokal (`simgosLabLabel.doctorsCsv`, format `id|nama` + komentar dokter aktif) di `chrome.storage.local`.
- Saat klik **Lihat** pada baris hijau, selain mengisi `CATATAN`, ekstensi juga mengisi **field DOKTER** (combo dokter di bawah textarea CATATAN pada form `layanan.laboratorium.hasil.Form`) dengan dokter aktif, dan menyinkronkan record `DOKTER`-nya. Tinggal klik **Simpan** seperti biasa.
- Klik **Lihat** pada baris kuning/abu-abu tidak mengisi `CATATAN` maupun `DOKTER`.

## Dashboard (Dokter & Aturan Parameter)

Buka Dashboard dengan salah satu cara:
- klik **ikon ekstensi SIMGOS Lab Label** di toolbar Chrome;
- buka `chrome://extensions` → kartu ekstensi → **Extension options / Opsi ekstensi**;
- klik tombol **Dashboard** pada panel Dokter di sidebar SIMRS.

Dashboard berisi dua bagian:

### 1. Dokter (bisa >1 dokter + 1 aktif)
- Menekan **Cari Dokter** (atau membuka halaman) memanggil API dokter SIMRS. Pencarian memakai kata kunci (mis. `sura`) dan bisa diulang untuk dokter lain.
- Data diambil dari sesi SIMRS yang sudah login: dashboard meminta data lewat content script di tab SIMRS, sehingga **tab SIMRS harus terbuka dan sudah login**.
- Klik dokter pada hasil pencarian untuk **menambahkan** ke **Daftar Dokter Tersimpan** (bisa banyak dokter). Radio button pada daftar tersimpan menentukan **1 dokter aktif**; tombol **Hapus** membuang dokter dari daftar.
- **Simpan Dokter** menyimpan daftar dokter (`simgosLabLabel.doctors`), dokter aktif (`simgosLabLabel.selectedDoctor`), dan CSV dokter (`simgosLabLabel.doctorsCsv`) ke `chrome.storage.local`; tab SIMRS yang terbuka langsung memakai konfigurasi ini tanpa reload.
- Dropdown dokter di sidebar SIMRS juga bisa mengganti dokter aktif; pilihan itu memperbarui `selectedDoctor` dan baris komentar `Dokter aktif` pada `doctorsCsv`.
- Tombol **Kosongkan Daftar** menghapus semua dokter dari daftar (SUBMIT akan mengingatkan untuk memilih dokter).

### 2. Aturan Parameter (`lab-notes.csv`) - tabel editable
- Aturan ditampilkan sebagai **tabel yang bisa diedit** (bukan editor teks): kolom **Pemeriksaan**, **Parameter**, **Notasi** (dropdown `>`, `>=`, `<`, `<=`, `=`, `!=`, `di luar`), **Nilai Normal**, **Catatan**, dan tombol **Hapus** per baris.
- Tombol **+ Tambah Baris** menambah aturan baru; checkbox **Tampilkan baris template (catatan kosong)** menampilkan baris template dari CSV default; kotak **Filter** menyaring baris yang ditampilkan.
- **Simpan Aturan** mengubah tabel menjadi teks CSV `lab-notes.csv` dan menyimpannya di `chrome.storage.local` (`simgosLabLabel.labNotesCsv`); tab SIMRS yang terbuka langsung menerima aturan baru.
- Jika belum ada aturan tersimpan, ekstensi memakai **aturan default** dari paket `rules/lab-notes.csv` (template publik tanpa data sensitif).
- Tombol **Reset ke Default** memuat ulang template default ke tabel; **Impor CSV** memuat file CSV ke tabel; **Unduh CSV** mengunduh CSV dari isi tabel saat ini; jumlah baris aktif ditampilkan di kanan judul.

Aturan penulisan CSV (delimiter `|`):

```
pemeriksaan|parameter|notasi|nilai normal|catatan
Glukosa Darah Sewaktu (GDS)|Glukosa Darah Sewaktu|>=|200|Hiperglikemia
```

- Baris diawali `#` = komentar (diabaikan).
- Baris dengan kolom `catatan` **kosong** diabaikan (belum aktif) - isi kolom terakhir untuk mengaktifkan baris template.
- `pemeriksaan` dan `parameter` dicocokkan fleksibel (tidak peka huruf besar/kecil/tanda baca; prefix seperti `PK - KM - ` boleh tidak ditulis). Contoh: `Glukosa Darah Sewaktu (GDS)` cocok dengan `PK - KM - Glukosa Darah Sewaktu (GDS)`.
- `notasi` yang didukung: `>` `>=` `<` `<=` `=` `!=` `di luar`.
- `nilai normal`:
  - **angka** (mis. `200`) → ambang mutlak, dibandingkan langsung dengan `HASIL`.
  - **`0`** → memakai **rentang normal dari data hasil lab** (kolom `NILAI_NORMAL`, mis. `<140`, `4.5 - 6.5`):
    - notasi `>` / `>=` → di atas batas atas rentang data
    - notasi `<` / `<=` → di bawah batas bawah rentang data
    - notasi `di luar` / `!=` → di luar rentang (bawah atau atas)
  - **rentang** (mis. `4.5 - 6.5`) → rentang acuan langsung.
- Perbandingan teks (`=` / `!=`) didukung untuk hasil kualitatif, mis. `HBsAg|HBsAg|=|Reaktif|Catatan Anda`.

File default di repo (`rules/lab-notes.csv`) berisi contoh aktif GDS/GDP dan template siap-isi untuk GDS, HbA1c, Darah Rutin (20 parameter), Apusan Darah Tepi (ADT), PT/INR/APTT, FT4, TSH, HBsAg, Anti HCV.

## Distribusi & Template CSV

- **Download ZIP siap pasang:** buat tag rilis `vX.Y.Z` lalu push (`git tag v1.8.10 && git push origin v1.8.10`). Workflow `.github/workflows/release.yml` akan membuat `simgos-lab-label-vX.Y.Z.zip`, menaruhnya di **GitHub Releases**, dan zip itu bisa diunduh siapa pun yang punya akses ke repo (atau publik bila repo publik). Workflow juga bisa dijalankan manual dari tab **Actions → Build extension ZIP** (hasilnya berupa artifact).
- **Tanpa Releases:** di GitHub klik **Code → Download ZIP** (isi repo sumber), ekstrak foldernya, lalu **Load unpacked** ke folder hasil ekstrak (pastikan `manifest.json` ada di root folder).
- **Distribusi internal rumah sakit:** bagikan file ZIP dari Releases lewat drive/SharePoint/WhatsApp; penerima ekstrak lalu **Load unpacked**. Untuk update, ganti isi folder dengan ZIP versi baru lalu klik **Reload (⟳)** di `chrome://extensions`.
- **Chrome Web Store:** untuk distribusi luas dengan update otomatis, unggah ZIP yang sama ke Chrome Web Store Developer Dashboard (bisa diatur *unlisted* bila hanya untuk internal).
- **Template CSV parameter:** `rules/lab-notes.csv` di repo adalah template/default publik (tanpa data dokter/pasien) dan ikut masuk ke dalam ZIP. Pengguna bisa mengubahnya lewat tabel **Dashboard → Aturan Parameter**, lalu **Simpan Aturan** (tersimpan lokal di `chrome.storage.local` sebagai CSV), **Reset ke Default**, **Impor CSV**, atau **Unduh CSV**. Jadi template tetap bisa didistribusikan bersama ekstensi, sementara kustomisasi tiap pengguna tidak menimpa repo.
- **Dokter (CSV lokal):** tidak ada nama dokter di repo/ZIP. Daftar dokter diambil dari API SIMRS melalui Dashboard dan disimpan lokal di browser pengguna sebagai `simgosLabLabel.doctors` + CSV `simgosLabLabel.doctorsCsv`; dokter aktif disimpan di `simgosLabLabel.selectedDoctor`.

> Catatan: ekstensi yang dipasang via *Load unpacked* tidak punya update otomatis dari Chrome. Setelah mengganti file, pengguna perlu klik **Reload** di `chrome://extensions` lalu refresh tab SIMRS.

## Cara Kerja

Ekstensi memakai `content_scripts` dengan `"world": "MAIN"` agar bisa membaca komponen **ExtJS 6.2** milik SIMGOS, lalu memakai **AJAX (`fetch`)** ke webservice yang sama (cookie sesi login otomatis terikut):

1. Memantau grid `kunjungan-list` (daftar Kunjungan Pasien). Saat daftar dimuat/di-refresh, semua baris diperiksa.
2. Status per kunjungan (`NOMOR`):
   - **`FINAL_HASIL = 1`** → `final` (hijau).
   - **Kunjungan laboratorium** (`JENIS_KUNJUNGAN = 4`):
     1. Ambil pemeriksaan aktif: `GET /webservice/layanan/tindakanmedis?KUNJUNGAN=<NOMOR>&STATUS=1&COLUMNS=["ID","TINDAKAN","STATUS"]&page=1&start=0&limit=100`.
     2. Jumlah parameter yang diharapkan = total `total` dari `GET /webservice/general/parametertindakanlab?TINDAKAN=<kode>&STATUS=1&page=1&start=0&limit=1` untuk tiap pemeriksaan (di-cache per kode tindakan).
     3. Jumlah hasil yang sudah ada = `total` dari `GET /webservice/layanan/hasillab?KUNJUNGAN=<NOMOR>&page=1&start=0&limit=1`.
     4. Kesimpulan:
        - hasil `= 0` → `belum` (abu-abu)
        - hasil `>=` jumlah parameter → `ada` (hijau, **semua** hasil sudah ada)
        - `0 < hasil <` jumlah parameter → `sebagian` (kuning, **SEBAGIAN HASIL LAB ADA**)
   - **Kunjungan non-lab** (RJ/RI/GD/dll.):
     `GET /webservice/layanan/orderlab?KUNJUNGAN=<NOMOR>&COLUMNS=["NOMOR","STATUS","TANGGAL"]&page=1&start=0&limit=100`
     - Order aktif = `STATUS 1` (menunggu hasil) atau `STATUS 2` (hasil sudah ada); `STATUS 0` (dibatalkan) diabaikan.
     - Semua order aktif `STATUS 2` → `ada` (hijau)
     - Sebagian `STATUS 2`, sisanya `STATUS 1` → `sebagian` (kuning)
     - Tidak ada `STATUS 2` → `belum` (abu-abu)
3. Hasil disimpan di cache selama **30 detik** dan direset setiap daftar kunjungan dimuat ulang oleh aplikasi (termasuk auto-refresh). Request dibatasi maksimal 4 bersamaan; jumlah parameter master tiap tindakan disimpan selama sesi.
4. Label ditempel ke sel pasien pada baris grid (di samping label bawaan SIMGOS) dan tetap diperbarui meski tampilan grid di-render ulang oleh ExtJS.
5. **Filter dropdown status**: ekstensi menyisipkan opsi `Hasil Lab Lengkap` (ID internal `999991`) ke store combo status (`reference=statusaktifitas`). `controller.doFilterStatus` di-patch agar saat opsi ini dipilih, server tetap diminta daftar `STATUS = 1` (pasien di ruangan), lalu baris non-hijau disembunyikan dengan class CSS `simgos-lab-row--filtered`. Memilih status lain otomatis menonaktifkan filter.
6. **Konfigurasi lokal & auto-isi CATATAN**: `src/rules-loader.js` (ISOLATED world) membaca `chrome.storage.local` (`simgosLabLabel.labNotesCsv` dengan fallback `rules/lab-notes.csv`, `simgosLabLabel.doctors`, `simgosLabLabel.selectedDoctor`, `simgosLabLabel.doctorsCsv`) lalu mengirimkannya ke `src/content.js` (MAIN world) via `window.postMessage`; perubahan dari Dashboard / dropdown sidebar juga dikirim langsung lewat `chrome.storage.onChanged`. Klik tombol **Lihat** pada baris hijau dicatat lewat listener klik (capture) di document; ekstensi mengambil `GET /webservice/layanan/hasillab?KUNJUNGAN=<NOMOR>&page=1&start=0&limit=500`, mengevaluasi aturan CSV (urutan baris CSV), mengisi textarea `CATATAN` di jendela detail (`layanan.laboratorium.hasil.Form`) dengan setiap catatan diakhiri `\n\n` (2 newline = paragraf baru), dan mengisi combo `DOKTER` + record `DOKTER` dengan dokter aktif.
7. **Dokter dari Dashboard**: Dashboard memanggil `GET /webservice/general/dokter?QUERY=<kata kunci>&RUANGAN=107060201&STATUS=1&start=0&limit=200&JENIS=5&PELAYANAN=1&page=1` (relay lewat content script di tab SIMRS); pengguna menambahkan satu/beberapa dokter ke daftar tersimpan dan memilih 1 dokter aktif. Panel `.simgos-lab-doctor-panel` berisi tombol **Dashboard** + dropdown `.simgos-lab-doctor-select` (daftar dokter tersimpan, 1 aktif) diposisikan `fixed` tepat di bawah baris menu `Kunjungan Pasien` pada sidebar. Mengganti dropdown mengirim pesan `SET_ACTIVE_DOCTOR` ke `rules-loader.js` yang memperbarui `selectedDoctor` + `doctorsCsv`. Saat Lihat baris hijau diklik, `applyDoctorToCatatanForm` mencari record dokter di store combo `DOKTER` form (berdasarkan ID/nama) lalu `setValue` + `record.set('DOKTER', id)`.
8. **Tombol SUBMIT**: `ensureSubmitButton()` memeriksa semua form `form-hasil-lab-catatan`; bila belum ada, menyisipkan komponen Ext (`itemId: simgosLabSubmitBox`, `bind: null` agar tidak mewarisi default `bind.readOnly` milik form) di index 0 (di atas textarea CATATAN) berisi `<button type="button" class="simgos-lab-submit-btn">SUBMIT</button>`. Klik memanggil `onSubmitClick()` → `runSubmitAutomation()` (async) yang menjalankan langkah 1-11 di UI: terapkan dokter + isi `-` bila CATATAN kosong → klik Simpan catatan → klik Perbarui Data → Preview → Format II → Tanda Tangan → Ya → verifikasi laporan bertanda tangan baru di server → jeda render → Tutup preview → Final Hasil Laboratorium → Ya → Final Kunjungan → Ya; menunggu tiap tahap selesai dan menampilkan toast hasil.

## Konfigurasi

Semua pengaturan ada di bagian `CONFIG` di `src/content.js`:

```js
var CONFIG = {
  gridXType: 'kunjungan-list',
  menuText: 'Kunjungan Pasien',
  apiHasilLab: '/webservice/layanan/hasillab',
  apiOrderLab: '/webservice/layanan/orderlab',
  apiTindakanMedis: '/webservice/layanan/tindakanmedis',
  apiParamTindakan: '/webservice/general/parametertindakanlab',
  labVisitJenis: '4',
  orderStatusSelesai: '2',
  orderStatusProses: '1',
  cacheTtlMs: 30000,        // umur cache pengecekan (ms)
  errorRetryMs: 5000,       // jeda coba lagi bila gagal
  pollMs: 700,              // interval pemantauan DOM/Ext
  concurrency: 4,           // maksimal request AJAX bersamaan
  showPending: true,        // false = sembunyikan label "Belum Ada Hasil Lab"
  showLoading: true,        // tampilkan label "Memeriksa hasil lab..."
  showMenuBadge: true,      // tampilkan pill jumlah hasil di menu sidebar
  statusComboRef: 'statusaktifitas', // reference dropdown status di toolbar grid
  labFilterOptionId: 999991,         // ID internal opsi filter di dropdown status
  labFilterOptionLabel: 'Hasil Lab Lengkap', // teks opsi filter
  labFilterBaseStatus: 1,            // STATUS dasar saat filter aktif (1 = pasien di ruangan)
  autoFillCatatan: true,             // auto-isi textarea CATATAN saat klik Lihat pasien hijau
  autoFillCatatanLabel: 'CATATAN',   // nama textarea target auto-isi
  autoFillNoteSuffix: '\n\n',        // 2x newline di akhir tiap catatan (paragraf baru)
  doctorStorageKey: 'simgosLabLabel.doctorId', // localStorage (legacy) ID dokter terpilih
  submitButtonLabel: 'SUBMIT',       // label tombol hijau di atas textarea CATATAN
  submitEmptyCatatan: '-'            // isi CATATAN bila kosong saat SUBMIT (field wajib)
};
```

## Troubleshooting

- **Label tidak muncul**
  - Pastikan ekstensi aktif di `chrome://extensions` dan tab SIMRS sudah di-refresh.
  - Bila baru memperbarui file ekstensi: klik **Reload (⟳)** pada kartu ekstensi di `chrome://extensions`, lalu refresh tab SIMRS.
  - Pastikan halaman yang dibuka adalah `http://<IP-SIMRS>/apps/SIMpel/...` dan sudah login.
  - Buka DevTools (F12) → Console → cari pesan `[SIMGOS Lab Label] aktif`. Bila ada error merah dari ekstensi, catat pesannya.
- **Label "Gagal cek hasil lab"**
  - Biasanya sesi login berakhir; refresh halaman lalu login ulang.
- **Ingin hanya menampilkan kunjungan yang sudah ada hasilnya**
  - Pilih opsi **Hasil Lab Lengkap** di dropdown status pada toolbar grid, atau ubah `showPending: false` di `src/content.js` lalu reload ekstensi.
- **CATATAN tidak terisi otomatis**
  - Pastikan baris pasien berlabel **hijau** (`✔ Hasil Lab Ada` / `✔ Hasil Lab Final`) dan tombol **Lihat** memang diklik dari daftar Kunjungan Pasien.
  - Buka **Dashboard → Aturan Parameter**, pastikan aturan aktif (kolom `catatan` terisi) dan nilainya memenuhi notasi; cek Console untuk pesan `[SIMGOS Lab Label] aturan CATATAN dimuat: N baris aktif` dan `CATATAN terisi otomatis: ...`.
  - Cek nama pemeriksaan/parameter di CSV; gunakan nama yang tampil di kolom **Parameter** hasil lab (boleh tanpa prefix `PK - KM - `).
- **Panel Dokter tidak muncul / dokter belum terpilih**
  - Pastikan menu sidebar **Kunjungan Pasien** terlihat (panel dokter menempel tepat di bawah baris menu tersebut).
  - Buka **Dashboard** (ikon ekstensi atau tombol **Dashboard** di panel), cari dan pilih dokter, klik **Simpan Dokter**.
  - Jika daftar dokter gagal diambil, pastikan sudah login di tab SIMRS lalu klik **Cari Dokter** lagi.
  - Cek Console untuk pesan `[SIMGOS Lab Label] dokter terpilih dari Dashboard: ...`.
- **Field DOKTER di bawah CATATAN tidak terisi**
  - Pastikan dokter sudah dipilih di Dashboard, baris pasien berlabel hijau, dan cek Console untuk pesan `[SIMGOS Lab Label] DOKTER terisi otomatis: ...`.
  - Pastikan ID dokter dari API SIMRS valid (tidak diubah manual).

## Struktur File

```
simgos-lab-label/
├── manifest.json       # Manifest V3 (versi 1.8.10)
├── dashboard.html      # Halaman Dashboard (options page): pilih dokter & edit aturan
├── .github/workflows/
│   └── release.yml     # Workflow build ZIP + GitHub Release saat tag v*
├── rules/
│   └── lab-notes.csv   # Template/default aturan auto-isi CATATAN (delimiter |)
├── src/
│   ├── background.js   # Service worker: membuka Dashboard dari ikon/tombol
│   ├── content.js      # Logika pemantauan ExtJS + AJAX + label + filter + auto CATATAN/DOKTER + SUBMIT
│   ├── dashboard.js    # Logika Dashboard: fetch dokter (search) + editor aturan CSV
│   ├── dashboard.css   # Gaya halaman Dashboard
│   ├── rules-loader.js # Pembaca konfigurasi chrome.storage.local (ISOLATED world) + relay fetch dokter
│   └── styles.css      # Gaya badge, aksen baris, pill menu, panel dokter, overlay SUBMIT
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

## Catatan

- Ekstensi berjalan di halaman `http://<host mana pun>/apps/SIMpel/` (alamat server tidak ditulis di repo) dan hanya mengirim request ke server halaman tersebut.
- Semua pengecekan memakai endpoint dan sesi login SIMGOS yang sudah ada; ekstensi tidak menyimpan maupun mengirimkan kredensial.
- Diuji pada halaman SIMGOS RS (ExtJS 6.2.0.981) dengan Chromium: label hijau untuk hasil lengkap, label kuning `SEBAGIAN HASIL LAB ADA` untuk hasil parsial (contoh: 22 dari 27 parameter, 4 pemeriksaan lab), opsi dropdown `Hasil Lab Lengkap` hanya menampilkan baris hijau, auto-isi CATATAN (mode `nilai normal 0` mengikuti rentang data; beberapa aturan dipisah `\n\n`; klik Lihat pada baris non-hijau tidak mengisi CATATAN), Dashboard memilih dokter dari API (search + simpan ke `chrome.storage.local`) + auto-isi field `DOKTER`, editor aturan parameter tersimpan lokal, tombol hijau `SUBMIT` di atas textarea CATATAN dengan overlay animasi braille, dan **otomasi SUBMIT end-to-end**: PUT `catatanhasillab` → Perbarui Data → POST `plugins/request-report` (`PFORMAT: 2`) → Preview Dokumen → Tanda Tangan → Ya → verifikasi laporan bertanda tangan di server (`TTD_TANGGAL`) → Tutup preview → Final Kunjungan → Ya → PUT `pendaftaran/kunjungan/<nomor>` body `{"STATUS":2,"NOMOR":"<nomor>"}`.
- **Privasi repo publik:** tidak ada nama dokter maupun data pasien di file repo. Nama dokter diambil dari API SIMRS saat runtime dan disimpan hanya di `chrome.storage.local` browser pengguna.
