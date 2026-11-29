export interface DeviceInfo {
  deviceId: string;
  lastSeen: string;
  ip: string;
  bufferCount: number;
  lastUid?: string;
}

export interface WifiConfig {
  p1_ssid: string;
  p1_pass: string;
  p2_ssid: string;
  p2_pass: string;
  p3_ssid?: string;
  p3_pass?: string;
  b1_ssid: string;
  b1_pass: string;
  b2_ssid: string;
  b2_pass: string;
  b3_ssid: string;
  b3_pass: string;
}

export interface UnknownUidLog {
  uid: string;
  deviceId: string;
  time: string;
}

export interface RegModeState {
  active: boolean;
  by: string;
}

export interface PendingUidCapture {
  uid: string;
  deviceId: string;
  time: string;
}
