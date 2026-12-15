import React from 'react';

const Bone = ({ className = '' }) => (
  <div className={`animate-pulse bg-slate-200/80 rounded-lg ${className}`} />
);

export function DashboardSkeleton() {
  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto bg-slate-50/50 min-h-screen">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
        <div className="space-y-2">
          <Bone className="h-7 w-40" />
          <Bone className="h-3.5 w-80 max-w-full" />
        </div>
        <div className="flex items-center gap-2.5">
          <Bone className="h-9 w-32" />
          <Bone className="h-9 w-32" />
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs min-h-[168px] flex flex-col justify-between"
          >
            <div className="flex items-center justify-between">
              <Bone className="h-3.5 w-28" />
              <Bone className="h-9 w-9 rounded-xl" />
            </div>
            <div className="flex items-baseline gap-2.5">
              <Bone className="h-8 w-16" />
              <Bone className="h-5 w-16 rounded-full" />
            </div>
            <div className="pt-2 border-t border-slate-100">
              <Bone className="h-3 w-36" />
            </div>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-xs p-6 space-y-6">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="space-y-1.5">
              <Bone className="h-4 w-56" />
              <Bone className="h-3 w-40" />
            </div>
            <div className="flex gap-3">
              <Bone className="h-3 w-20" />
              <Bone className="h-3 w-20" />
            </div>
          </div>
          <div className="h-52 flex items-end justify-between gap-4 px-4 pt-6">
            {[45, 70, 55, 85, 65, 92].map((h, idx) => (
              <div key={idx} className="flex-1 flex items-end justify-center gap-2 h-full">
                <Bone className="w-4 rounded-t-md" style={{ height: `${h}%` }} />
                <Bone className="w-4 rounded-t-md" style={{ height: `${Math.max(25, h - 25)}%` }} />
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-6 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="pb-3 border-b border-slate-100 space-y-1.5">
              <Bone className="h-4 w-44" />
              <Bone className="h-3 w-36" />
            </div>
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="space-y-2">
                <div className="flex justify-between">
                  <Bone className="h-3 w-28" />
                  <Bone className="h-3 w-12" />
                </div>
                <Bone className="h-2 w-full rounded-full" />
              </div>
            ))}
          </div>
          <Bone className="h-9 w-full" />
        </div>
      </div>
    </div>
  );
}

export function ModuleTableSkeleton({ showCards = true, rows = 6 }) {
  return (
    <div className="p-4 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <Bone className="h-7 w-48" />
            <Bone className="h-5 w-24 rounded-full" />
          </div>
          <Bone className="h-3.5 w-96 max-w-full" />
        </div>
        <div className="flex items-center gap-2">
          <Bone className="h-9 w-24" />
          <Bone className="h-9 w-24" />
          <Bone className="h-9 w-28" />
        </div>
      </div>

      {/* Summary Cards */}
      {showCards && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-start justify-between">
                <Bone className="h-10 w-10 rounded-xl" />
                <Bone className="h-7 w-10" />
              </div>
              <div className="space-y-1.5">
                <Bone className="h-3.5 w-32" />
                <Bone className="h-3 w-40" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Search & Filters Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <Bone className="h-9 w-full max-w-md" />
        <div className="flex items-center gap-2">
          <Bone className="h-9 w-28" />
          <Bone className="h-9 w-28" />
        </div>
      </div>

      {/* Table Rows */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 grid grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, idx) => (
            <Bone key={idx} className="h-3 w-20" />
          ))}
        </div>
        <div className="divide-y divide-slate-100">
          {Array.from({ length: rows }).map((_, idx) => (
            <div key={idx} className="px-4 py-3.5 grid grid-cols-5 gap-4 items-center">
              <div className="flex items-center gap-3">
                <Bone className="w-9 h-9 rounded-full shrink-0" />
                <div className="space-y-1.5 flex-1">
                  <Bone className="h-3.5 w-24" />
                  <Bone className="h-3 w-16" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Bone className="h-3.5 w-28" />
                <Bone className="h-3 w-32" />
              </div>
              <Bone className="h-6 w-24 rounded-md" />
              <Bone className="h-6 w-20 rounded-md" />
              <div className="flex justify-end gap-2">
                <Bone className="h-7 w-16 rounded-lg" />
                <Bone className="h-7 w-7 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ModuleGridSkeleton({ cards = 6 }) {
  return (
    <div className="p-4 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <Bone className="h-7 w-48" />
            <Bone className="h-5 w-24 rounded-full" />
          </div>
          <Bone className="h-3.5 w-80 max-w-full" />
        </div>
        <Bone className="h-9 w-32" />
      </div>

      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <Bone className="h-9 w-full max-w-md" />
        <div className="flex gap-2">
          <Bone className="h-8 w-16" />
          <Bone className="h-8 w-20" />
          <Bone className="h-8 w-20" />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {Array.from({ length: cards }).map((_, idx) => (
          <div key={idx} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <Bone className="w-10 h-10 rounded-xl shrink-0" />
                <div className="space-y-1.5">
                  <Bone className="h-4 w-32" />
                  <Bone className="h-3 w-20" />
                </div>
              </div>
              <Bone className="h-5 w-16 rounded-full" />
            </div>
            <Bone className="h-3 w-full" />
            <Bone className="h-3 w-3/4" />
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <Bone className="h-4 w-20" />
              <Bone className="h-8 w-24 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AppShellSkeleton() {
  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 overflow-hidden">
      {/* Sidebar Skeleton */}
      <aside className="hidden md:flex w-64 bg-white border-r border-slate-200 flex-col p-4 space-y-6 shrink-0">
        <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
          <Bone className="w-9 h-9 rounded-xl shrink-0" />
          <div className="space-y-1.5 flex-1">
            <Bone className="h-4 w-28" />
            <Bone className="h-2.5 w-20" />
          </div>
        </div>
        <div className="space-y-5 flex-1">
          {[3, 4, 1].map((count, gIdx) => (
            <div key={gIdx} className="space-y-2">
              <Bone className="h-2.5 w-28" />
              {Array.from({ length: count }).map((_, iIdx) => (
                <Bone key={iIdx} className="h-9 w-full" />
              ))}
            </div>
          ))}
        </div>
        <div className="pt-3 border-t border-slate-100">
          <Bone className="h-12 w-full rounded-xl" />
        </div>
      </aside>

      {/* Main Skeleton */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <div className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between shrink-0">
          <Bone className="h-9 w-80 max-w-full" />
          <div className="flex items-center gap-2.5">
            <Bone className="h-8 w-28" />
            <Bone className="h-8 w-8 rounded-lg" />
            <Bone className="h-8 w-8 rounded-lg" />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          <DashboardSkeleton />
        </div>
      </div>
    </div>
  );
}
