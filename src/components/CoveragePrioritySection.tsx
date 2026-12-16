import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  MapPin,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { CHUMPHON_DISTRICTS } from '../data/chumphonDistricts';
import { RISK_FACTOR_LABELS } from '../data/chumphonSubdistricts';
import type { AedDevice, DistrictId } from '../types/aed';
import {
  analyzeProvincialAedCoverage,
  type CoverageUrgencyTier,
  type SubdistrictCoverageReport,
  URGENCY_TIER_META,
} from '../utils/aedCoverageAnalysis';
import { exportCoveragePriorityToExcel } from '../utils/excelExport';

interface CoveragePrioritySectionProps {
  devices: AedDevice[];
  selectedDistrictFilter: DistrictId | 'all';
  onDistrictFilterChange: (district: DistrictId | 'all') => void;
  onViewDeviceOnMap: (device: AedDevice) => void;
  onViewSubdistrictOnMap?: (report: SubdistrictCoverageReport) => void;
  canExportExcel?: boolean;
  onShowToast?: (message: string, type?: 'success' | 'info') => void;
}

const TIER_BADGE_CLASSES: Record<CoverageUrgencyTier, string> = {
  critical: 'bg-rose-50 text-rose-800 border-rose-200',
  high: 'bg-amber-50 text-amber-900 border-amber-200',
  moderate: 'bg-sky-50 text-sky-900 border-sky-200',
  adequate: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

export function CoveragePrioritySection({
  devices,
  selectedDistrictFilter,
  onDistrictFilterChange,
  onViewDeviceOnMap,
  onViewSubdistrictOnMap,
  canExportExcel = false,
  onShowToast,
}: CoveragePrioritySectionProps) {
  const [viewMode, setViewMode] = useState<'subdistricts' | 'districts'>('subdistricts');
  const [tierFilter, setTierFilter] = useState<CoverageUrgencyTier | 'underserved' | 'all'>('all');
  const [searchText, setSearchText] = useState('');
  const [fullTableHeight, setFullTableHeight] = useState(false);

  const analysis = useMemo(() => analyzeProvincialAedCoverage(devices), [devices]);

  const underservedCount = analysis.tierCounts.critical + analysis.tierCounts.high;

  const filteredSubdistricts = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return analysis.subdistricts.filter((item) => {
      if (
        selectedDistrictFilter !== 'all' &&
        item.subdistrict.districtId !== selectedDistrictFilter
      ) {
        return false;
      }
      if (tierFilter === 'underserved') {
        if (item.urgencyTier !== 'critical' && item.urgencyTier !== 'high') return false;
      } else if (tierFilter !== 'all' && item.urgencyTier !== tierFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.subdistrict.nameTh.toLowerCase().includes(q) ||
        item.districtNameTh.toLowerCase().includes(q) ||
        item.reasonSummary.toLowerCase().includes(q) ||
        item.recommendation.toLowerCase().includes(q)
      );
    });
  }, [analysis.subdistricts, selectedDistrictFilter, tierFilter, searchText]);

  const handleExportExcel = () => {
    exportCoveragePriorityToExcel(devices);
    onShowToast?.('ส่งออกตารางประเมินความครอบคลุม 8 อำเภอ 70 ตำบล (.xlsx) เรียบร้อยแล้ว');
  };

  return (
    <section
      id="coverage-priority-section"
      aria-label="ตารางวิเคราะห์ความครอบคลุมและพื้นที่ขาดแคลน AED 70 ตำบล"
      className="bg-white border border-sky-200/90 rounded-2xl overflow-hidden shadow-xs"
    >
      <div className="h-1 w-full bg-gradient-to-r from-rose-500 via-amber-500 to-emerald-500" />

      {/* Header */}
      <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-gradient-to-r from-slate-50 via-white to-amber-50/50">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-600 to-rose-600 text-white shadow-xs flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              ตารางวิเคราะห์ความครอบคลุม AED รายตำบล (8 อำเภอ · {analysis.totalSubdistricts} ตำบล)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              จัดอันดับจากพื้นที่ขาดแคลนเร่งด่วนมากที่สุดไปหาน้อยที่สุด คำนวณจากพิกัดเครื่อง AED จริงและจุดเปิดบริการ 24 ชม.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/80">
            <button
              type="button"
              onClick={() => setViewMode('subdistricts')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'subdistricts'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ตาราง 70 ตำบล ({filteredSubdistricts.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('districts')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'districts'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              สรุปรายอำเภอ (8)
            </button>
          </div>

          {canExportExcel && (
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap min-h-[36px]"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>ส่งออก Excel</span>
            </button>
          )}
        </div>
      </div>

      {/* Interactive 4-Tier Urgency Summary Filter Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200">
        {(['critical', 'high', 'moderate', 'adequate'] as const).map((tier) => {
          const meta = URGENCY_TIER_META[tier];
          const count = analysis.tierCounts[tier];
          const isActive = tierFilter === tier;

          return (
            <button
              key={tier}
              type="button"
              onClick={() => {
                setViewMode('subdistricts');
                setTierFilter((prev) => (prev === tier ? 'all' : tier));
              }}
              className={`p-3.5 sm:p-4 text-left transition-colors ${
                isActive ? meta.surfaceClass : 'bg-white hover:bg-slate-50/90'
              }`}
              aria-pressed={isActive}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`text-xs font-bold ${meta.textClass}`}>{meta.label}</span>
                <span className="font-mono text-base font-extrabold text-slate-900 tabular-nums">
                  {count}
                  <span className="text-[11px] font-normal text-slate-500 ml-1">ตำบล</span>
                </span>
              </div>
              <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                {meta.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Filter Toolbar (Subdistrict Mode) */}
      {viewMode === 'subdistricts' && (
        <div className="px-4 sm:px-5 py-3 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center gap-2.5 no-print">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="ค้นหาชื่อตำบล อำเภอ หรือปัญหาพื้นที่..."
              aria-label="ค้นหาตำบลที่ประเมิน"
              className="w-full pl-8 pr-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={selectedDistrictFilter}
            onChange={(e) => onDistrictFilterChange(e.target.value as DistrictId | 'all')}
            aria-label="กรองตามอำเภอ"
            className="px-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white text-slate-800"
          >
            <option value="all">ทุกอำเภอ (8 อำเภอ)</option>
            {CHUMPHON_DISTRICTS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.nameTh}
              </option>
            ))}
          </select>

          <select
            value={tierFilter}
            onChange={(e) =>
              setTierFilter(e.target.value as CoverageUrgencyTier | 'underserved' | 'all')
            }
            aria-label="กรองตามระดับความขาดแคลน"
            className="px-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white text-slate-800"
          >
            <option value="all">ทุกตำบล ({analysis.totalSubdistricts} ตำบล)</option>
            <option value="underserved">
              เฉพาะพื้นที่ขาดแคลน ระดับ 1–2 ({underservedCount} ตำบล)
            </option>
            <option value="critical">ระดับ 1 · เร่งด่วนสูงสุด</option>
            <option value="high">ระดับ 2 · เร่งด่วนสูง</option>
            <option value="moderate">ระดับ 3 · ควรเสริมเพิ่ม</option>
            <option value="adequate">ระดับ 4 · ครอบคลุมเหมาะสม</option>
          </select>

          <button
            type="button"
            onClick={() => setTierFilter((prev) => (prev === 'underserved' ? 'all' : 'underserved'))}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
              tierFilter === 'underserved'
                ? 'bg-rose-600 text-white border-rose-600'
                : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>เฉพาะขาดแคลน ({underservedCount})</span>
          </button>

          {(tierFilter !== 'all' || selectedDistrictFilter !== 'all' || searchText.trim() !== '') && (
            <button
              type="button"
              onClick={() => {
                setTierFilter('all');
                onDistrictFilterChange('all');
                setSearchText('');
              }}
              className="px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900"
            >
              ล้างตัวกรอง
            </button>
          )}
        </div>
      )}

      {/* District Summary View */}
      {viewMode === 'districts' ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-100/90 border-b border-slate-200 text-slate-700 text-xs font-bold">
                <th className="py-3 px-4">ลำดับ</th>
                <th className="py-3 px-4">อำเภอ</th>
                <th className="py-3 px-4 text-right">ตำบลทั้งหมด</th>
                <th className="py-3 px-4 text-right text-rose-700">ระดับ 1 วิกฤต</th>
                <th className="py-3 px-4 text-right text-amber-700">ระดับ 2 สูง</th>
                <th className="py-3 px-4 text-right text-sky-700">ระดับ 3 เสริม</th>
                <th className="py-3 px-4 text-right text-emerald-700">ระดับ 4 ดี</th>
                <th className="py-3 px-4 text-right">พร้อมใช้ 24 ชม.</th>
                <th className="py-3 px-4 text-right">ห่างเฉลี่ย / ไกลสุด</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {analysis.districts.map((row, idx) => (
                <tr
                  key={row.district.id}
                  onClick={() => {
                    onDistrictFilterChange(row.district.id);
                    setViewMode('subdistricts');
                  }}
                  className="hover:bg-sky-50/60 cursor-pointer transition-colors"
                >
                  <td className="py-3 px-4 font-mono text-slate-500">#{idx + 1}</td>
                  <td className="py-3 px-4 font-semibold text-slate-900">{row.district.nameTh}</td>
                  <td className="py-3 px-4 text-right text-slate-700">{row.subdistrictCount}</td>
                  <td className="py-3 px-4 text-right font-bold text-rose-700">
                    {row.criticalCount}
                  </td>
                  <td className="py-3 px-4 text-right font-semibold text-amber-700">
                    {row.highCount}
                  </td>
                  <td className="py-3 px-4 text-right font-medium text-sky-700">
                    {row.moderateCount}
                  </td>
                  <td className="py-3 px-4 text-right font-medium text-emerald-700">
                    {row.adequateCount}
                  </td>
                  <td className="py-3 px-4 text-right font-medium text-slate-800">
                    {row.ready24hDevices} / {row.totalDevices}
                  </td>
                  <td className="py-3 px-4 text-right text-slate-600 font-mono text-xs">
                    {row.avgNearestReadyKm.toFixed(1)} / {row.maxNearestReadyKm.toFixed(1)} กม.
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        /* Organized 70-Subdistrict Data Table */
        <>
          {filteredSubdistricts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              ไม่พบข้อมูลตำบลตามเงื่อนไขที่กรอง
            </div>
          ) : (
            <div
              className={`overflow-x-auto ${
                fullTableHeight ? '' : 'max-h-[580px] overflow-y-auto'
              }`}
            >
              <table className="w-full min-w-[920px] text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700 font-bold shadow-2xs">
                  <tr>
                    <th className="py-3 px-3.5 w-14 text-center">อันดับ</th>
                    <th className="py-3 px-3.5 w-48">ตำบล / อำเภอ</th>
                    <th className="py-3 px-3.5 w-44">ระดับความขาดแคลน</th>
                    <th className="py-3 px-3.5 w-32 text-right">AED ในตำบล</th>
                    <th className="py-3 px-3.5 w-32 text-right">ห่างเครื่องใกล้สุด</th>
                    <th className="py-3 px-3.5 w-28 text-right">คะแนนช่องว่าง</th>
                    <th className="py-3 px-3.5">สถานการณ์และแนวทางเสริม</th>
                    <th className="py-3 px-3.5 w-44 text-right no-print">ตรวจสอบ / แผนที่</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSubdistricts.map((item, idx) => {
                    const meta = URGENCY_TIER_META[item.urgencyTier];
                    const riskText = item.subdistrict.riskFactors
                      .map((r) => RISK_FACTOR_LABELS[r])
                      .join(' · ');

                    return (
                      <tr
                        key={item.subdistrict.id}
                        className="hover:bg-sky-50/50 transition-colors align-top"
                      >
                        <td className="py-3 px-3.5 text-center font-mono font-bold text-slate-500 tabular-nums">
                          {idx + 1}
                        </td>

                        <td className="py-3 px-3.5">
                          <p className="text-sm font-bold text-slate-900 leading-snug">
                            ต.{item.subdistrict.nameTh}
                          </p>
                          <p className="text-xs font-medium text-blue-800 mt-0.5">
                            {item.districtNameTh}
                          </p>
                          {riskText && (
                            <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                              {riskText}
                            </p>
                          )}
                        </td>

                        <td className="py-3 px-3.5">
                          <span
                            className={`inline-flex items-center px-2 py-1 rounded-md border text-[11px] font-bold whitespace-nowrap ${
                              TIER_BADGE_CLASSES[item.urgencyTier]
                            }`}
                          >
                            {meta.label}
                          </span>
                        </td>

                        <td className="py-3 px-3.5 text-right tabular-nums">
                          <p className="font-bold text-slate-900">
                            พร้อม {item.readyDevices}/{item.totalDevices}
                          </p>
                          <p
                            className={`text-[11px] mt-0.5 font-medium ${
                              item.ready24hDevices > 0 ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {item.ready24hDevices > 0 ? (
                              <span className="inline-flex items-center gap-0.5">
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                <span>24 ชม. {item.ready24hDevices}</span>
                              </span>
                            ) : (
                              'ไม่มีจุด 24 ชม.'
                            )}
                          </p>
                        </td>

                        <td className="py-3 px-3.5 text-right font-mono tabular-nums">
                          {item.nearestReadyKm !== null ? (
                            <>
                              <p className="font-bold text-slate-900">
                                {item.nearestReadyKm.toFixed(1)} กม.
                              </p>
                              <p className="text-[11px] text-slate-500">
                                ~{item.estimatedDriveMin ?? '-'} นาที
                              </p>
                            </>
                          ) : (
                            <span className="text-rose-700 font-semibold">ไม่พบเครื่อง</span>
                          )}
                        </td>

                        <td className="py-3 px-3.5 text-right tabular-nums">
                          <p className={`font-mono font-extrabold ${meta.textClass}`}>
                            {item.gapScore}/100
                          </p>
                          <div className="mt-1.5 ml-auto w-20 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${meta.barClass}`}
                              style={{ width: `${item.gapScore}%` }}
                            />
                          </div>
                        </td>

                        <td className="py-3 px-3.5 space-y-1">
                          <p className="text-slate-800 font-medium leading-snug">
                            {item.reasonSummary}
                          </p>
                          <p className="text-[11px] text-slate-600 leading-snug">
                            แนวทาง: {item.recommendation}
                          </p>
                        </td>

                        <td className="py-3 px-3.5 text-right no-print">
                          <div className="inline-flex flex-col items-end gap-1.5">
                            {onViewSubdistrictOnMap && (
                              <button
                                type="button"
                                onClick={() => onViewSubdistrictOnMap(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-amber-950 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap"
                                title={`ติ๊กหมุด 70 ตำบลและชี้ตำแหน่ง ต.${item.subdistrict.nameTh} บนแผนที่`}
                              >
                                <MapPin className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                                <span>ชี้ตำบลบนแผนที่</span>
                              </button>
                            )}
                            {item.nearestReadyDevice && (
                              <button
                                type="button"
                                onClick={() => onViewDeviceOnMap(item.nearestReadyDevice!)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-blue-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg transition-colors whitespace-nowrap"
                                title={`ดูเครื่อง AED ที่ใกล้สุด: ${item.nearestReadyDevice.locationName}`}
                              >
                                <span>AED ใกล้สุด</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 no-print">
            <span className="text-xs text-slate-600 tabular-nums">
              แสดงครบทั้ง <strong className="text-slate-900">{filteredSubdistricts.length}</strong> ตำบล
              (เรียงตามลำดับความขาดแคลนจากมากไปน้อย)
            </span>
            {filteredSubdistricts.length > 10 && (
              <button
                type="button"
                onClick={() => setFullTableHeight((prev) => !prev)}
                className="text-xs font-semibold text-blue-700 hover:text-blue-900"
              >
                {fullTableHeight ? 'ย่อความสูงตาราง (เลื่อนภายใน)' : 'ขยายตารางเต็มความสูง'}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
