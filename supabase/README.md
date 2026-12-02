# Migrasi PostgreSQL / Supabase — KaryaNusa HRM

Direktori ini berisi skrip DDL, kebijakan Row Level Security (RLS), indeks performa, dan data awal (*seed*) untuk arsitektur 21 tabel relasional **KaryaNusa HRM** di PostgreSQL 15+ / Supabase.

## Urutan Eksekusi

Jalankan berkas SQL secara berurutan menggunakan `psql` atau SQL Editor Supabase:

1. `001_hrm_schema.sql` — Membuat ekstensi `pgcrypto`, tipe `ENUM`, seluruh 21 tabel dengan `UUID` primary key, foreign key, constraint unik, kolom `created_at`/`updated_at`, `deleted_at` (*soft delete*), serta fungsi transaksi ACID `approve_leave_request_tx`.
2. `002_rls_policies.sql` — Mengaktifkan Row Level Security (RLS) pada seluruh 21 tabel beserta fungsi pembantu `hrm_current_role()` dan `hrm_is_elevated()` untuk isolasi ketat antara karyawan, supervisor, HRD, manajemen, dan super admin.
3. `003_indexes_and_triggers.sql` — Menambahkan trigger otomatis `updated_at`, indeks parsial untuk baris aktif (`WHERE deleted_at IS NULL`), indeks komposit absensi/cuti/payroll, serta indeks GIN untuk riwayat kerja & dokumen karyawan.
4. `004_seed_data.sql` — Mengisi data awal departemen, jabatan, peran RBAC, izin granular, 5 pekerja utama, lokasi geofence, shift, pengumuman, dan pengaturan perusahaan default.

## Ringkasan Keamanan RLS

- **Super Admin, HRD, dan Manajemen Eksekutif** memiliki kewenangan penuh (*read & write*) sesuai matriks otorisasi pada data operasional, direktori, absensi, cuti, payroll, KPI, dan konfigurasi perusahaan.
- **Supervisor** dapat memantau kehadiran, pengajuan cuti, dan evaluasi KPI bawahan langsungnya serta melakukan persetujuan tahap 1.
- **Karyawan** hanya dapat membaca profil tim dasar serta membaca/memperbarui data pribadi, log absensi, pengajuan cuti, notifikasi, dan slip gaji miliknya sendiri tanpa akses ke kompensasi pekerja lain.
