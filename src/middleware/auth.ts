import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { getOrCreateUser } from '../db/users.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { serverReadCache } from '../lib/serverCache.ts';
import type { DistrictId } from '../types/aed.ts';

export interface DbUserProfile {
  id: number;
  uid: string;
  role: string;
  displayName: string;
  agencyName: string;
  districtScope: DistrictId | 'all';
  isActive: boolean;
  isDispatcher: boolean;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: DbUserProfile;
}

const USER_PROFILE_CACHE_TTL_MS = 60000;

export function invalidateCachedUserProfile(uid: string): void {
  serverReadCache.invalidate(`user:${uid}`);
}

export const optionalAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }
  await requireAuth(req, res, next);
};

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนดำเนินการ' });
    return;
  }

  const token = authHeader.split('Bearer ')[1];
  let decodedToken: DecodedIdToken;
  try {
    decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'เซสชันการเข้าสู่ระบบไม่ถูกต้องหรือหมดอายุ กรุณาเข้าสู่ระบบใหม่' });
    return;
  }

  try {
    const profile = await serverReadCache.getOrLoad(
      `user:${decodedToken.uid}`,
      USER_PROFILE_CACHE_TTL_MS,
      async (): Promise<DbUserProfile> => {
        const dbUser = await getOrCreateUser(
          decodedToken.uid,
          decodedToken.email || ''
        );
        return {
          id: dbUser.id,
          uid: dbUser.uid,
          role: dbUser.role,
          displayName: dbUser.displayName,
          agencyName: dbUser.agencyName,
          districtScope: (dbUser.districtScope || 'all') as DistrictId | 'all',
          isActive: dbUser.isActive,
          isDispatcher: Boolean(dbUser.isDispatcher),
        };
      }
    );

    if (!profile.isActive) {
      res.status(403).json({
        error: 'บัญชีผู้ใช้งานนี้ถูกระงับสิทธิ์ชั่วคราว กรุณาติดต่อผู้ดูแลระบบระดับจังหวัด',
      });
      return;
    }

    req.dbUser = profile;
    next();
  } catch (error) {
    console.error('Error loading user profile from database:', error);
    res.status(503).json({
      error: 'ระบบฐานข้อมูลกำลังเชื่อมต่อ กรุณาลองใหม่อีกครั้งในอีกสักครู่',
    });
  }
};

export const requireAuthorizedStaff = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนแก้ไขข้อมูล' });
    return;
  }
  if (req.dbUser.role !== 'admin' && req.dbUser.role !== 'agency') {
    res.status(403).json({
      error:
        'บัญชีผู้ใช้งานทั่วไปไม่ได้รับอนุญาตให้แก้ไขข้อมูล พิกัด หรือสถานะอุปกรณ์ กรุณาติดต่อผู้ดูแลระบบเพื่ออนุมัติสิทธิ์เจ้าหน้าที่',
    });
    return;
  }
  next();
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'กรุณาเข้าสู่ระบบผู้ดูแลระบบก่อนดำเนินการ' });
    return;
  }
  if (req.dbUser.role !== 'admin') {
    res.status(403).json({
      error: 'เฉพาะผู้ดูแลระบบระดับจังหวัดเท่านั้นที่ดำเนินการส่วนนี้ได้',
    });
    return;
  }
  next();
};

export const requireDispatcher = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ศูนย์สั่งการ 1669 ก่อนดำเนินการ' });
    return;
  }
  if (req.dbUser.role !== 'admin' && !req.dbUser.isDispatcher) {
    res.status(403).json({
      error: 'บัญชีนี้ยังไม่ได้รับอนุญาตให้ใช้งานระบบ AED Dispatcher สำหรับศูนย์ 1669 กรุณาติดต่อผู้ดูแลระบบระดับจังหวัด',
    });
    return;
  }
  next();
};

export const requireStaffOrDispatcher = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่หรือศูนย์สั่งการ 1669 ก่อนเข้าถึงข้อมูล' });
    return;
  }
  if (
    req.dbUser.role !== 'admin' &&
    req.dbUser.role !== 'agency' &&
    !req.dbUser.isDispatcher
  ) {
    res.status(403).json({
      error: 'ข้อมูลจุดจอดรถพยาบาลและเครือข่าย EMS สงวนสิทธิ์เฉพาะเจ้าหน้าที่หน่วยงานหรือศูนย์สั่งการ 1669 เท่านั้น',
    });
    return;
  }
  next();
};
