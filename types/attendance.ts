export type AttendanceStatus = 'HADIR' | 'TERLAMBAT' | 'SAKIT' | 'IZIN' | 'ALFA';
export type AttendanceDisplayStatus = AttendanceStatus | 'BELUM_TAP';
export type AttendanceMethod = 'RFID' | 'QR' | 'MANUAL';
export type AttendanceType = 'IN' | 'OUT';

export interface AttendanceRecord {
  date: string;
  nisn: string;
  name: string;
  kelas: string;
  status: AttendanceStatus;
  checkIn: string;
  checkOut: string;
  lateMinutes: number;
  method: AttendanceMethod;
  notes: string;
}

export interface AttendanceRecapRow {
  nisn: string;
  name: string;
  kelas: string;
  status: AttendanceDisplayStatus;
  checkIn: string;
  checkOut: string;
  lateMinutes: number;
  notes: string;
}

// =========================================================
// KONTRAK RESPONS ESP32 POST /api/attendance (FROZEN)
// =========================================================
export interface TapOkInResponse {
  status: 'OK';
  type: 'IN';
  name: string;
  time: string;
  late: boolean;
  lateMinutes: number;
}

export interface TapOkOutResponse {
  status: 'OK';
  type: 'OUT';
  name: string;
  time: string;
}

export interface TapDupResponse {
  status: 'DUP';
  name?: string;
  message: string;
}

export interface TapUnknownResponse {
  status: 'UNKNOWN';
  uid: string;
}

export interface TapRegCaptureResponse {
  status: 'REG_CAPTURE';
  uid: string;
}

export type TapResponse =
  | TapOkInResponse
  | TapOkOutResponse
  | TapDupResponse
  | TapUnknownResponse
  | TapRegCaptureResponse;
