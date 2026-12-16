import { asc, count, eq } from 'drizzle-orm';
import type { AdminUserSummary, DistrictId } from '../types/aed.ts';
import { db, withDbRetry } from './index.ts';
import { users } from './schema.ts';
import { ensureDatabaseSchemaReady } from './schemaBootstrap.ts';

function maskEmail(email: string): string {
  const trimmed = (email || '').trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) return 'บัญชีเครือข่ายที่ยืนยันแล้ว';
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export async function getOrCreateUser(uid: string, email: string) {
  try {
    await ensureDatabaseSchemaReady();
    const existing = await withDbRetry(() =>
      db.select().from(users).where(eq(users.uid, uid))
    );
    if (existing.length > 0) {
      return existing[0];
    }

    const totalUsers = await withDbRetry(() =>
      db.select({ value: count() }).from(users)
    );
    const isFirstUser = Number(totalUsers[0]?.value ?? 0) === 0;
    const assignedRole = isFirstUser ? 'admin' : 'viewer';
    const assignedDisplay = isFirstUser
      ? 'ผู้ดูแลระบบระดับจังหวัด'
      : 'ผู้ใช้ทั่วไป (รออนุมัติสิทธิ์)';
    const assignedAgency = isFirstUser
      ? 'ศูนย์บริหารจัดการ CHUMPHON SMART AED'
      : 'ผู้ใช้งานทั่วไป (ไม่มีสิทธิ์แก้ไขข้อมูล)';

    const inserted = await withDbRetry(() =>
      db
        .insert(users)
        .values({
          uid,
          email,
          role: assignedRole,
          displayName: assignedDisplay,
          agencyName: assignedAgency,
          districtScope: 'all',
          isActive: true,
          isDispatcher: isFirstUser,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: { email },
        })
        .returning()
    );

    return inserted[0];
  } catch (error) {
    console.error('Failed to sync user in database:', error);
    throw new Error('ไม่สามารถตรวจสอบข้อมูลผู้ใช้งานได้ กรุณาลองใหม่อีกครั้ง', { cause: error });
  }
}

export async function updateUserAgencyProfile(
  uid: string,
  displayName: string,
  agencyName: string
) {
  try {
    const updated = await withDbRetry(() =>
      db
        .update(users)
        .set({ displayName, agencyName })
        .where(eq(users.uid, uid))
        .returning()
    );
    return updated[0];
  } catch (error) {
    console.error('Failed to update user profile:', error);
    throw new Error('ไม่สามารถบันทึกข้อมูลหน่วยงานได้ กรุณาลองใหม่อีกครั้ง', { cause: error });
  }
}

function normalizeUserRole(raw: string): 'admin' | 'agency' | 'viewer' {
  if (raw === 'admin') return 'admin';
  if (raw === 'agency') return 'agency';
  return 'viewer';
}

export async function listUsersForAdmin(): Promise<AdminUserSummary[]> {
  try {
    await ensureDatabaseSchemaReady();
    const rows = await withDbRetry(() =>
      db
        .select()
        .from(users)
        .orderBy(asc(users.createdAt), asc(users.id))
    );

    return rows.map((u) => ({
      uid: u.uid,
      emailMasked: maskEmail(u.email),
      role: normalizeUserRole(u.role),
      displayName: u.displayName,
      agencyName: u.agencyName,
      districtScope: (u.districtScope || 'all') as DistrictId | 'all',
      isActive: u.isActive,
      isDispatcher: Boolean(u.isDispatcher),
      createdAt: u.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list users for admin:', error);
    throw new Error('ไม่สามารถดึงรายชื่อผู้ใช้งานในระบบได้', { cause: error });
  }
}

export async function updateUserPermissions(
  uid: string,
  patch: {
    role?: 'admin' | 'agency' | 'viewer';
    districtScope?: DistrictId | 'all';
    isActive?: boolean;
    isDispatcher?: boolean;
    displayName?: string;
    agencyName?: string;
  }
): Promise<AdminUserSummary | null> {
  try {
    const existing = await withDbRetry(() =>
      db.select().from(users).where(eq(users.uid, uid))
    );
    if (existing.length === 0) return null;

    const current = existing[0];
    const nextRole = patch.role ?? normalizeUserRole(current.role);
    let nextDisplayName =
      typeof patch.displayName === 'string' && patch.displayName.trim()
        ? patch.displayName.trim()
        : current.displayName;
    let nextAgencyName =
      typeof patch.agencyName === 'string' && patch.agencyName.trim()
        ? patch.agencyName.trim()
        : current.agencyName;

    // Update default placeholder label when promoting a pending viewer to agency/admin
    if (
      patch.role === 'agency' &&
      current.role === 'viewer' &&
      current.displayName.includes('รออนุมัติสิทธิ์')
    ) {
      nextDisplayName = 'เจ้าหน้าที่หน่วยงานที่ได้รับอนุญาต';
      if (current.agencyName.includes('ไม่มีสิทธิ์แก้ไขข้อมูล')) {
        nextAgencyName = 'หน่วยงานเครือข่าย AED จังหวัดชุมพร';
      }
    } else if (
      patch.role === 'viewer' &&
      current.role !== 'viewer' &&
      !patch.displayName &&
      current.displayName.includes('เจ้าหน้าที่')
    ) {
      nextDisplayName = 'ผู้ใช้ทั่วไป (จำกัดสิทธิ์ดูข้อมูล)';
    }

    const updated = await withDbRetry(() =>
      db
        .update(users)
        .set({
          role: nextRole,
          districtScope: patch.districtScope ?? current.districtScope,
          isActive: typeof patch.isActive === 'boolean' ? patch.isActive : current.isActive,
          isDispatcher:
            typeof patch.isDispatcher === 'boolean'
              ? patch.isDispatcher
              : Boolean(current.isDispatcher),
          displayName: nextDisplayName,
          agencyName: nextAgencyName,
        })
        .where(eq(users.uid, uid))
        .returning()
    );

    const u = updated[0];
    return {
      uid: u.uid,
      emailMasked: maskEmail(u.email),
      role: normalizeUserRole(u.role),
      displayName: u.displayName,
      agencyName: u.agencyName,
      districtScope: (u.districtScope || 'all') as DistrictId | 'all',
      isActive: u.isActive,
      isDispatcher: Boolean(u.isDispatcher),
      createdAt: u.createdAt.toISOString(),
    };
  } catch (error) {
    console.error('Failed to update user permissions:', error);
    throw new Error('ไม่สามารถอัปเดตสิทธิ์ผู้ใช้งานได้', { cause: error });
  }
}
