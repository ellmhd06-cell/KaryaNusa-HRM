import React from 'react';
import { Printer, X } from 'lucide-react';
import { formatRupiah } from '../../shared/hrmLogic';
import type { Payslip } from '../../shared/types';

interface PayslipModalProps {
  payslip: Payslip | null;
  onClose: () => void;
}

export const PayslipModal: React.FC<PayslipModalProps> = ({ payslip, onClose }) => {
  if (!payslip) return null;

  const gross =
    payslip.baseSalary +
    payslip.fixedAllowance +
    payslip.attendanceAllowance +
    payslip.overtimePay;
  const totalDeductions = payslip.lateDeduction + payslip.bpjsDeduction + payslip.taxPph21;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-6 shadow-xl sm:rounded-2xl sm:p-8">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <p className="text-xs font-medium text-blue-700">KaryaNusa HRM · Slip Gaji Resmi</p>
            <h3 className="mt-1 text-xl font-bold text-slate-900">
              Periode {payslip.periodLabel}
            </h3>
          </div>
          <div className="flex items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              <span>Cetak PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup slip gaji"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-3">
          <div>
            <p className="text-xs text-slate-500">Nama Karyawan</p>
            <p className="mt-0.5 font-semibold text-slate-900">{payslip.employeeName}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">NIP / Jabatan</p>
            <p className="mt-0.5 font-medium text-slate-800">
              <span className="font-mono">{payslip.nip}</span> · {payslip.jobTitle}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Departemen</p>
            <p className="mt-0.5 font-medium text-slate-800">{payslip.departmentName}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Kehadiran</p>
            <p className="mt-0.5 font-mono tabular-nums text-slate-800">
              {payslip.presentDays} hari hadir
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Keterlambatan / Cuti</p>
            <p className="mt-0.5 font-mono tabular-nums text-slate-800">
              {payslip.lateCount}x telat · {payslip.leaveDays} hari cuti
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Status Pembayaran</p>
            <p className="mt-0.5 font-semibold text-emerald-700">
              {payslip.status === 'paid'
                ? 'Sudah Ditransfer'
                : payslip.status === 'published'
                  ? 'Diterbitkan'
                  : 'Draf'}
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
          <div>
            <h4 className="border-b border-slate-200 pb-2 text-xs font-semibold tracking-wide text-slate-500">
              Komponen Pendapatan
            </h4>
            <dl className="mt-3 space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-slate-600">Gaji Pokok</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatRupiah(payslip.baseSalary)}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-600">Tunjangan Tetap</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatRupiah(payslip.fixedAllowance)}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-600">Tunjangan Hadir & Makan</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatRupiah(payslip.attendanceAllowance)}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-600">Upah Lembur</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {formatRupiah(payslip.overtimePay)}
                </dd>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 font-semibold">
                <dt className="text-slate-900">Total Pendapatan Bruto</dt>
                <dd className="font-mono tabular-nums text-slate-900">{formatRupiah(gross)}</dd>
              </div>
            </dl>
          </div>

          <div>
            <h4 className="border-b border-slate-200 pb-2 text-xs font-semibold tracking-wide text-slate-500">
              Komponen Potongan
            </h4>
            <dl className="mt-3 space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-slate-600">Potongan Keterlambatan</dt>
                <dd className="font-mono tabular-nums text-red-700">
                  -{formatRupiah(payslip.lateDeduction)}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-600">BPJS Kesehatan & JHT (3%)</dt>
                <dd className="font-mono tabular-nums text-red-700">
                  -{formatRupiah(payslip.bpjsDeduction)}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-600">PPh 21 (TER)</dt>
                <dd className="font-mono tabular-nums text-red-700">
                  -{formatRupiah(payslip.taxPph21)}
                </dd>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 font-semibold">
                <dt className="text-slate-900">Total Potongan</dt>
                <dd className="font-mono tabular-nums text-red-700">
                  -{formatRupiah(totalDeductions)}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50/70 px-5 py-4">
          <div>
            <p className="text-xs font-medium text-blue-800">Take-Home Pay (Gaji Bersih)</p>
            <p className="text-xs text-slate-600">Ditransfer ke rekening gaji terdaftar</p>
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums text-blue-900">
            {formatRupiah(payslip.netSalary)}
          </p>
        </div>
      </div>
    </div>
  );
};
