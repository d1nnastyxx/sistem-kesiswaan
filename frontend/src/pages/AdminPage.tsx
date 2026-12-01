import * as React from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarCheck2,
  Database,
  FileWarning,
  Link2
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AppShell } from '@/layouts/AppShell';
import { useAuth } from '@/contexts/AuthContext';
import { AttendanceTab } from '@/features/attendance/AttendanceTab';
import { ViolationsTab } from '@/features/violations/ViolationsTab';
import { ReportsTab } from '@/features/reports/ReportsTab';
import { RegistrationTab } from '@/features/registration/RegistrationTab';
import { MasterStudentSection } from '@/features/students/MasterStudentSection';
import { StaffManagementSection } from '@/features/staff/StaffManagementSection';
import { Esp32DeviceSection } from '@/features/devices/Esp32DeviceSection';
import { SystemConfigSection } from '@/features/settings/SystemConfigSection';
import { BackupRestoreSection } from '@/features/backup/BackupRestoreSection';
import {
  useAdminReportsQuery,
  useHealthQuery,
  useStaffUsersQuery,
  useStaffViolationsQuery
} from '@/hooks/use-api-queries';
import { ROLE_LABELS } from '@/lib/constants';
import { getWibDate } from '@/lib/utils';

export function AdminPage() {
  const { user, isRoot, isAdmin } = useAuth();
  const [activeTab, setActiveTab] = React.useState('attendance');
  const [selectedDate, setSelectedDate] = React.useState(() => getWibDate());
  const [externalUidRequest, setExternalUidRequest] = React.useState<{
    uid: string;
    seq: number;
  } | null>(null);

  const healthQuery = useHealthQuery(true);
  const violationsQuery = useStaffViolationsQuery(true);
  const reportsQuery = useAdminReportsQuery(isAdmin);
  const usersQuery = useStaffUsersQuery(isAdmin);

  const pendingViolationsCount = React.useMemo(
    () => (violationsQuery.data?.violations ?? []).filter((v) => v.status === 'pending').length,
    [violationsQuery.data?.violations]
  );

  const pendingReportsCount = React.useMemo(
    () => (reportsQuery.data?.reports ?? []).filter((r) => r.status === 'pending').length,
    [reportsQuery.data?.reports]
  );

  const pendingRegCount = usersQuery.data?.pending?.length ?? 0;

  const handleUseUid = React.useCallback((uid: string) => {
    setExternalUidRequest((prev) => ({ uid, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  return (
    <AppShell
      title="Dashboard Kesiswaan"
      subtitle={user ? `${user.fullName} • ${ROLE_LABELS[user.role]}` : undefined}
    >
      <div className="min-w-0 space-y-5">
        {healthQuery.data && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5 text-xs sm:px-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Activity
                className={
                  healthQuery.data.status === 'ok'
                    ? 'h-4 w-4 shrink-0 text-emerald-500'
                    : 'h-4 w-4 shrink-0 text-amber-500'
                }
              />
              <span className="font-medium">
                Status Sistem:{' '}
                <strong className="uppercase">{healthQuery.data.status}</strong>
              </span>
              {healthQuery.data.dbLatencyMs !== null && (
                <span className="text-muted-foreground">
                  • DB {healthQuery.data.dbLatencyMs} ms
                </span>
              )}
              <span className="text-muted-foreground">
                • ESP32 aktif: {healthQuery.data.activeDevices}
              </span>
            </div>
            <span className="font-mono text-muted-foreground">v{healthQuery.data.version}</span>
          </div>
        )}

        <Tabs value={activeTab} onValueChange={setActiveTab} className="min-w-0">
          <TabsList className="flex w-full max-w-full justify-start overflow-x-auto overscroll-x-contain">
            <TabsTrigger value="attendance" className="shrink-0">
              <CalendarCheck2 className="h-4 w-4" />
              <span>1. Rekap Absensi</span>
            </TabsTrigger>

            <TabsTrigger value="violations" className="shrink-0">
              <AlertTriangle className="h-4 w-4" />
              <span>2. Pelanggaran &amp; Penghargaan</span>
              {isAdmin && pendingViolationsCount > 0 && (
                <Badge variant="warning" className="ml-1 px-1.5 py-0 text-[10px]">
                  {pendingViolationsCount}
                </Badge>
              )}
            </TabsTrigger>

            {isAdmin && (
              <TabsTrigger value="reports" className="shrink-0">
                <FileWarning className="h-4 w-4" />
                <span>3. Laporan Rahasia</span>
                {pendingReportsCount > 0 && (
                  <Badge variant="warning" className="ml-1 px-1.5 py-0 text-[10px]">
                    {pendingReportsCount}
                  </Badge>
                )}
              </TabsTrigger>
            )}

            {isAdmin && (
              <TabsTrigger value="registration" className="shrink-0">
                <Link2 className="h-4 w-4" />
                <span>4. Link Register &amp; ACC</span>
                {pendingRegCount > 0 && (
                  <Badge variant="info" className="ml-1 px-1.5 py-0 text-[10px]">
                    {pendingRegCount}
                  </Badge>
                )}
              </TabsTrigger>
            )}

            {isAdmin && (
              <TabsTrigger value="master" className="shrink-0">
                <Database className="h-4 w-4" />
                <span>5. Master, Staff &amp; ESP32</span>
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="attendance" className="min-w-0">
            <AttendanceTab selectedDate={selectedDate} onDateChange={setSelectedDate} />
          </TabsContent>

          <TabsContent value="violations" className="min-w-0">
            <ViolationsTab isAdmin={isAdmin} />
          </TabsContent>

          {isAdmin && (
            <TabsContent value="reports" className="min-w-0">
              <ReportsTab />
            </TabsContent>
          )}

          {isAdmin && (
            <TabsContent value="registration" className="min-w-0">
              <RegistrationTab />
            </TabsContent>
          )}

          {isAdmin && (
            <TabsContent value="master" className="min-w-0 space-y-6">
              <MasterStudentSection externalUidRequest={externalUidRequest} />
              <StaffManagementSection isRoot={isRoot} />
              <Esp32DeviceSection isRoot={isRoot} onUseUid={handleUseUid} />
              <SystemConfigSection isRoot={isRoot} attendanceDate={selectedDate} />
              {isRoot && <BackupRestoreSection />}
            </TabsContent>
          )}
        </Tabs>
      </div>
    </AppShell>
  );
}
