# Best Invitation

**Bikin Event Spesial Terindah**

Template undangan digital yang bisa diedit-edit sesuai kreativitas pembuatnya,
untuk semua undangan pesta: **Pernikahan, Ulang Tahun, Khitanan, Aqiqah,
Lamaran, Syukuran, dan Pesta & Acara Lain** (reuni, gathering, wisuda, arisan, dll).

Satu berkas `index.html` (CSS + JS inline), siap tayang di GitHub Pages,
ramah HP dan komputer, bahasa Indonesia.

## Cara pakai

1. Buka halaman, tekan **Edit Template**. Panel **Akun, Kuota & Donasi**
   berada paling atas (panel **Administrator** tepat sesudahnya untuk admin),
   lalu **Jenis Pesta & Tampilan**.
2. Pilih jenis pesta — contoh nama, teks, acara, doa, dan tema menyesuaikan,
   lalu tetap bebas diedit: tema warna, gaya huruf, tampil/sembunyi bagian,
   musik (URL audio https), semua teks/nama/orang tua, tanggal/jam/tempat/
   alamat/tautan Google Maps, unggah foto utama & galeri, rekening/kado,
   dan nomor WhatsApp RSVP. Pratinjau langsung berubah.
3. Hasil edit tersimpan otomatis di browser pembuat. Gunakan **Unduh Simpanan
   JSON** untuk menyimpan hasil edit dan **Buka lagi simpanan JSON** untuk
   melanjutkannya.
4. Bagikan tautan undangan; nama tamu per penerima lewat akhiran
   `?to=Nama+Tamu`. Teks undangan WhatsApp siap salin tersedia di panel edit.

## Fitur tamu

Sampul nama tamu + tombol Buka Undangan, salam pembuka, kutipan/doa sesuai
jenis pesta, profil, hitung mundur, detail acara 1 & 2 dengan tombol Google
Maps, galeri foto, RSVP (diteruskan ke WhatsApp penyelenggara), Doa & Ucapan,
amplop digital + kirim kado, dan penutup keluarga.

## Kuota & donasi

**15 undangan pertama gratis per akun.** Tambahan **Rp100.000 per 1–30
undangan, berlaku kelipatan**, melalui kanal Support Bank Best
(QRIS/E-Wallet ShopeePay dan BSI). Bukti donasi dikirim lewat WhatsApp ke
Bang Best; kuota bertambah sesudah Bang Best mengubah
`status_persetujuan` pada tab **Donasi** spreadsheet menjadi **Disetujui**.

## Login & kuota server (Apps Script)

Backend ada di `apps-script-best-invitation.gs` dan memakai Google
Spreadsheet **Database Best Invitation**. Fiturnya: daftar/masuk nama +
WhatsApp + kata sandi (hash + salt, bukan plaintext), token sesi ter-hash
dengan masa berlaku, kuota server, pencatatan undangan atomik dengan
`LockService`, RSVP, ucapan, dan permintaan donasi.

Cara deploy:

1. Buka spreadsheet Database Best Invitation, menu **Extensions → Apps
   Script** (atau buat proyek Apps Script baru dari akun pemilik spreadsheet).
2. Hapus isi editor, tempel seluruh isi `apps-script-best-invitation.gs`,
   lalu simpan.
3. Jalankan fungsi `setupBestInvitation` sekali dan setujui izin akses
   spreadsheet. Fungsi ini idempoten: membuat tab/kolom yang belum ada
   tanpa menghapus data lama.
4. **Deploy → New deployment → Web app**. Pilih **Execute as: Me** dan
   **Who has access: Anyone**, lalu deploy dan salin URL `/exec`.
5. Di `index.html`, isi konstanta `BEST_INVITATION_API_URL` dengan URL
   `/exec` tersebut, lalu unggah ulang frontend.
6. Uji daftar akun baru, catat undangan, dan persetujuan donasi. Untuk
   perubahan backend berikutnya gunakan **Deploy → Manage deployments →
   Edit → New version** agar URL tetap sama.

Selama `BEST_INVITATION_API_URL` kosong, frontend jujur menampilkan bahwa
login server belum tersambung dan kuota masih hitungan browser lokal.

## Administrator Bang Best (full tanpa batas)

Akun dengan `status` **Administrator** di tab **Pengguna** adalah
Administrator Best Invitation:

- Kuota undangan **tanpa batas** — tidak pernah ditolak kuota habis dan
  tidak perlu donasi; undangan tetap tercatat seperti biasa.
- Di web muncul panel **Administrator** (hanya untuk admin): ringkasan
  pengguna/undangan/RSVP/donasi, donasi menunggu dengan tombol
  **Setujui/Tolak** (setuju menambah kuota pembuat 30 per Rp100.000),
  daftar pengguna (bisa Aktifkan/Nonaktifkan) dan undangan terbaru.
- Pengguna biasa tidak berubah: 15 gratis, lalu donasi Rp100.000 per
  1–30 undangan berlaku kelipatan.

Cara mengaktifkan akun Bang Best:

1. Bang Best **daftar dulu di web** Best Invitation memakai nomor
   WhatsApp-nya dan kata sandi pilihannya sendiri (kata sandi tidak
   ditanam di kode dan tidak perlu diberitahukan ke siapa pun).
2. Pemilik spreadsheet membuka editor Apps Script proyek Best Invitation,
   lalu menjalankan fungsi berikut dengan nomor WhatsApp yang sama:

   ```javascript
   setupAdminBestInvitation('08xxxxxxxxxx')
   ```

   Aliasnya `jadikanAdministratorBangBest('08xxxxxxxxxx')`. Alternatif
   manual: ubah kolom `status` akun itu di tab Pengguna menjadi
   `Administrator`.
3. Bang Best keluar lalu masuk lagi di web — panel Administrator muncul
   dan sisa kuota tampil **Tanpa batas**.

Sesudah mengubah `apps-script-best-invitation.gs`, deploy versi baru
(**Deploy → Manage deployments → Edit → New version**, Execute as Me,
Anyone) agar URL API tetap sama, lalu unggah `index.html` terbaru.
