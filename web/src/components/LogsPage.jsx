import { useCallback, useEffect, useRef, useState } from 'react';
import PageHeader from './PageHeader';
import { apiFetch } from '../lib/secure';

const LEVELS = [
  { key: '', label: '全部' },
  { key: 'INFO', label: '信息' },
  { key: 'WARNING', label: '警告' },
  { key: 'ERROR', label: '错误' },
];

function clock(timestamp) {
  const date = new Date(timestamp * 1000);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
}

export default function LogsPage({ onOpenMenu }) {
  const [logs, setLogs] = useState([]);
  const [level, setLevel] = useState('');
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState('');
  const levelRef = useRef('');
  levelRef.current = level;

  const load = useCallback(async () => {
    try {
      const query = levelRef.current ? `&level=${levelRef.current}` : '';
      const response = await apiFetch(`/api/logs?limit=300${query}`, {
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        setError(data.error || '读取日志失败');
        return;
      }
      setError('');
      setLogs(data.logs || []);
    } catch (err) {
      setError('读取日志失败');
    }
  }, []);

  useEffect(() => {
    load();
    if (paused) return undefined;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [load, paused, level]);

  const rows = [...logs].reverse();

  return (
    <>
      <PageHeader
        title="平台日志"
        onOpenMenu={onOpenMenu}
        right={
          <button
            type="button"
            onClick={() => setPaused((value) => !value)}
            className="h-8 rounded-md bg-[#F0F1F5] px-3 text-[12px] text-[#555] dark:bg-[#2C2C30] dark:text-[#CCC]"
          >
            {paused ? '继续刷新' : '暂停'}
          </button>
        }
      />
      <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-[#E5E5E5] bg-white px-3 py-2 dark:border-[#2C2C30] dark:bg-[#1F1F23] lg:px-5">
        {LEVELS.map((item) => (
          <button
            key={item.key || 'all'}
            type="button"
            onClick={() => setLevel(item.key)}
            className={[
              'h-7 shrink-0 rounded-full px-3 text-[12px]',
              level === item.key
                ? 'bg-[#12B7F5] text-white dark:bg-[#1296DB]'
                : 'bg-[#F0F1F5] text-[#666] dark:bg-[#2C2C30] dark:text-[#AAA]',
            ].join(' ')}
          >
            {item.label}
          </button>
        ))}
        <span className="ml-auto shrink-0 text-[11px] text-[#999] dark:text-[#888]">
          {rows.length} 条{paused ? '（已暂停）' : '（每 3 秒刷新）'}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto bg-[#F2F3F5] p-3 dark:bg-[#1B1B1F] lg:p-4">
        {error ? (
          <div className="rounded-lg bg-[#FFF0F0] px-3 py-2 text-[12px] text-[#E5484D] dark:bg-[#3A2527]">
            {error}
          </div>
        ) : null}
        {rows.length === 0 && !error ? (
          <div className="py-10 text-center text-[13px] text-[#999] dark:text-[#777]">
            暂无日志
          </div>
        ) : (
          <div className="space-y-1.5">
            {rows.map((entry, index) => (
              <div
                key={index}
                className="rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 dark:border-[#2C2C30] dark:bg-[#1F1F23]"
              >
                <div className="flex items-center gap-2">
                  <span className="text-[11px] tabular-nums text-[#999] dark:text-[#888]">
                    {clock(entry.time)}
                  </span>
                  <span
                    className={[
                      'rounded px-1.5 py-0.5 text-[10px] font-medium',
                      entry.level === 'ERROR'
                        ? 'bg-[#FFE8E8] text-[#E5484D] dark:bg-[#3A2527]'
                        : entry.level === 'WARNING'
                          ? 'bg-[#FFF6E5] text-[#B7791F] dark:bg-[#3A3122]'
                          : 'bg-[#EAF6FD] text-[#1296DB] dark:bg-[#1E3A47]',
                    ].join(' ')}
                  >
                    {entry.level}
                  </span>
                  <span className="truncate text-[11px] text-[#B0B0B5] dark:text-[#777]">
                    {entry.name}
                  </span>
                </div>
                <div className="mt-1 break-words text-[12px] leading-5 text-[#333] dark:text-[#DDD]">
                  {entry.message}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
