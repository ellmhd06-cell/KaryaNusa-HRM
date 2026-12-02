# Security Specification — KaryaNusa HRM

## 1. Data Invariants
1. **Strict RBAC Source of Truth**: Role (`super_admin`, `hrd`, `management`, `supervisor`, `employee`) hanya dibaca dari dokumen `/users/{uid}` atau email admin bootstrap terverifikasi; user baru dilarang menetapkan role selain `employee` saat pendaftaran mandiri.
2. **PII & Payroll Isolation**: Data gaji pokok, rekening bank, nomor telepon, dan alamat disimpan di `/employees/{employeeId}/private/compensation` dan hanya dapat dibaca oleh pemilik (`uid == request.auth.uid`) atau HRD/Super Admin.
3. **Attendance Ownership & Size Cap**: Karyawan hanya dapat membuat dan memperbarui absensi miliknya sendiri dengan `uid == request.auth.uid` dan `createdAt == request.time`, dengan batas ukuran `photoDataUrl <= 120000` karakter.
4. **Leave Approval State Machine**: Karyawan membuat cuti pada status `pending_supervisor` atau `pending_hrd`; Supervisor hanya menyetujui/menolak pengajuan bawahan (`managerUid == request.auth.uid`) pada tahap `pending_supervisor`; HRD melakukan persetujuan final.
5. **Announcement & Notification Integrity**: Hanya HRD/Super Admin yang boleh menerbitkan atau menyunting pengumuman perusahaan (`announcements`). Notifikasi (`notifications`) hanya boleh dibaca oleh pemilik (`recipientUid == request.auth.uid`) atau HRD/Admin, dan pemilik hanya boleh mengubah status baca (`isRead`).
6. **Terminal State & Audit Immutability**: `auditLogs` bersifat append-only (tidak boleh diubah atau dihapus). Slip gaji yang berstatus `draft` tersembunyi dari karyawan sampai diterbitkan (`published`/`paid`).

## 2. Dirty Dozen Adversarial Payloads (Harus Menghasilkan PERMISSION_DENIED)
1. **Self-Role Escalation on Create**: `POST /users/{uid}` oleh non-admin dengan `role: "super_admin"`.
2. **Shadow Field Injection on Employee Update**: `PATCH /employees/{id}` dengan tambahan field `isVerifiedAdmin: true`.
3. **Unverified Email Write**: Request write dengan `request.auth.token.email_verified == false`.
4. **Cross-User Attendance Spoof**: Karyawan A mencoba membuat `attendanceLogs` dengan `uid: "karyawan-B"`.
5. **PII / Compensation Snooping**: Karyawan A mencoba `get` `/employees/emp-B/private/compensation`.
6. **Draft Payslip Snooping**: Karyawan mencoba membaca `payslips/{id}` miliknya saat `status == "draft"`.
7. **State Shortcutting on Leave**: Karyawan langsung membuat `leaveRequests` dengan `status: "approved"`.
8. **Unauthorized Announcement Publish**: Karyawan biasa mencoba membuat dokumen di `announcements`.
9. **Cross-User Notification Tampering**: Karyawan A mencoba membaca atau mengubah `notifications/{id}` milik Karyawan B.
10. **Oversized Photo Payload Injection**: Mengirim `photoDataUrl` di `attendanceLogs` melebihi 120KB atau tipe bukan string.
11. **ID Poisoning**: Dokumen ID sepanjang 500 karakter atau mengandung karakter invalid (`$`, `/`, spasi).
12. **Audit Log Deletion / Tampering**: Siapa pun mencoba `update` atau `delete` dokumen di `auditLogs`.
