import { useMemo, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type { DailyContribution } from '../types';

export interface HeatmapSeries {
  id: string;
  label: string;
  subtitle: string;
  items: DailyContribution[];
}

interface DayCell {
  date: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  label: string;
  shortText: string;
  weekdayShort: string;
}

function utcIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function levelForCount(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 5) return 3;
  return 4;
}

function formatDayLabel(iso: string, count: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const formatted = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
  if (count === 0) return `No contributions on ${formatted}`;
  return `${count} ${count === 1 ? 'contribution' : 'contributions'} on ${formatted}`;
}

export function buildThirtyDayCells(items: DailyContribution[], today = new Date()) {
  const counts = new Map<string, number>();
  for (const entry of items || []) {
    if (!entry?.date) continue;
    counts.set(entry.date, (counts.get(entry.date) || 0) + Number(entry.count || 0));
  }

  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - 29);

  const cells: DayCell[] = [];
  let total = 0;
  let activeDays = 0;

  const cursor = new Date(start);
  for (let i = 0; i < 30; i += 1) {
    const iso = utcIsoDate(cursor);
    const count = counts.get(iso) || 0;
    total += count;
    if (count > 0) activeDays += 1;

    const monthShort = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(
      cursor,
    );
    const dayNum = cursor.getUTCDate();
    const weekdayShort = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      timeZone: 'UTC',
    }).format(cursor);
    const showMonth = i === 0 || dayNum === 1;

    cells.push({
      date: iso,
      count,
      level: levelForCount(count),
      label: formatDayLabel(iso, count),
      shortText: showMonth ? `${monthShort} ${dayNum}` : String(dayNum),
      weekdayShort,
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return { cells, total, activeDays };
}

export function ContributionHeatmap({
  series,
  title = 'Daily contribution grid (Last 30 days)',
}: {
  series: HeatmapSeries[];
  title?: string;
}) {
  const [selectedId, setSelectedId] = useState(series[0]?.id || 'personal');
  const activeSeries = series.find((s) => s.id === selectedId) || series[0];
  const [hoveredLabel, setHoveredLabel] = useState('');

  const { cells, total, activeDays } = useMemo(
    () => buildThirtyDayCells(activeSeries?.items || []),
    [activeSeries?.items],
  );

  if (!activeSeries) return null;

  return (
    <section className='panel heatmap-panel' aria-label='30-day contribution grid'>
      <div className='panel-title'>
        <div>
          <h2>{title}</h2>
          <p className='sync-note'>{activeSeries.subtitle}</p>
        </div>
        <div className='heatmap-controls'>
          {series.length > 1 && (
            <div className='view-toggle' role='group' aria-label='Contribution grid scope'>
              {series.map((opt) => (
                <button
                  key={opt.id}
                  type='button'
                  className={opt.id === activeSeries.id ? 'active' : ''}
                  aria-pressed={opt.id === activeSeries.id}
                  onClick={() => {
                    setSelectedId(opt.id);
                    setHoveredLabel('');
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
          <CalendarDays size={20} />
        </div>
      </div>

      <div className='heatmap-summary'>
        <strong>
          {total} {total === 1 ? 'contribution' : 'contributions'} in the last 30 days
        </strong>
        <span>{activeDays} active {activeDays === 1 ? 'day' : 'days'}</span>
      </div>

      <div
        className='heatmap-grid'
        role='grid'
        aria-label={`Last 30 days daily contribution activity (${activeSeries.label})`}
      >
        {cells.map((cell) => (
          <button
            key={cell.date}
            type='button'
            className={`heatmap-cell level-${cell.level}`}
            data-date={cell.date}
            data-count={cell.count}
            data-level={cell.level}
            title={cell.label}
            aria-label={cell.label}
            onMouseEnter={() => setHoveredLabel(cell.label)}
            onFocus={() => setHoveredLabel(cell.label)}
            onMouseLeave={() => setHoveredLabel('')}
          >
            <span className='heatmap-cell-day'>{cell.weekdayShort}</span>
            <span className='heatmap-cell-date'>{cell.shortText}</span>
          </button>
        ))}
      </div>

      <div className='heatmap-footer'>
        <span className='sync-note' aria-live='polite'>
          {hoveredLabel || 'Hover or focus a block to inspect daily merged pull requests.'}
        </span>
        <div className='heatmap-legend' aria-label='Contribution intensity legend'>
          <span>Less</span>
          <span className='heatmap-legend-swatch level-0' aria-hidden='true' />
          <span className='heatmap-legend-swatch level-1' aria-hidden='true' />
          <span className='heatmap-legend-swatch level-2' aria-hidden='true' />
          <span className='heatmap-legend-swatch level-3' aria-hidden='true' />
          <span className='heatmap-legend-swatch level-4' aria-hidden='true' />
          <span>More</span>
        </div>
      </div>
    </section>
  );
}
