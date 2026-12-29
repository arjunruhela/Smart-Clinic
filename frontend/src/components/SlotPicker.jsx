import { useEffect, useMemo, useState } from 'react';
import {
  CalendarX2, Moon, Sun, Sunset,
} from 'lucide-react';
import { useResource } from '../hooks/useResource';
import {
  addDays, dayOfWeek, formatDate, formatTime, istParts, MONTHS, todayStr, WEEKDAYS,
} from '../lib/format';
import {
  cx, ErrorState, Skeleton,
} from './ui';

export function DateStrip({
  value, onChange, days = 14, start = todayStr(), disabled = false,
}) {
  const dates = useMemo(
    () => Array.from({ length: days }, (_, index) => addDays(start, index)),
    [start, days],
  );
  return (
    <div className="date-strip" role="tablist" aria-label="Choose a date">
      {dates.map((date, index) => {
        const d = new Date(`${date}T00:00:00Z`);
        const active = date === value;
        const dow = d.getUTCDay();
        return (
          <button
            key={date}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={disabled}
            className={cx('date-chip', active && 'is-active', dow === 0 && 'is-sunday')}
            onClick={() => onChange(date)}
          >
            <span className="date-chip-day">
              {index === 0 ? 'Today' : index === 1 ? 'Tomorrow' : WEEKDAYS[dow]}
            </span>
            <strong>{d.getUTCDate()}</strong>
            <span className="date-chip-month">{MONTHS[d.getUTCMonth()]}</span>
          </button>
        );
      })}
    </div>
  );
}

export function SlotPicker({
  doctorId, date, onDateChange, value, onSelect, days = 14, minDate = todayStr(),
  tick = 0, emptyAction = null,
}) {
  const [internalDate, setInternalDate] = useState(date || minDate);
  const activeDate = date || internalDate;
  const path = doctorId && activeDate ? `/doctors/${doctorId}/slots?date=${activeDate}` : null;
  const {
    data: slots, loading, error, refreshing, reload,
  } = useResource(path, { tick });

  useEffect(() => {
    if (Array.isArray(slots) && value && !slots.some((slot) => slot.startAt === value)) {
      onSelect?.(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, value]);

  const changeDate = (next) => {
    if (next === activeDate) return;
    onSelect?.(null);
    if (onDateChange) onDateChange(next);
    else setInternalDate(next);
  };

  const groups = useMemo(() => {
    const bucket = [
      { key: 'morning', label: 'Morning', icon: Sun, items: [] },
      { key: 'afternoon', label: 'Afternoon', icon: Sunset, items: [] },
      { key: 'evening', label: 'Evening', icon: Moon, items: [] },
    ];
    for (const slot of slots || []) {
      const hour = istParts(slot.startAt).hh;
      bucket[hour < 12 ? 0 : hour < 17 ? 1 : 2].items.push(slot);
    }
    return bucket.filter((group) => group.items.length);
  }, [slots]);

  return (
    <div className="slot-picker">
      <DateStrip value={activeDate} onChange={changeDate} days={days} start={minDate} />
      <div className={cx('slot-panel', refreshing && 'is-refreshing')}>
        {!doctorId ? (
          <div className="slot-hint">Pick a doctor to see available times.</div>
        ) : loading ? (
          <div className="slot-skeleton" aria-hidden="true">
            <Skeleton style={{ width: 180, height: 16, marginBottom: 16 }} />
            <div className="slot-grid">
              {Array.from({ length: 12 }).map((_, index) => (
                <Skeleton key={index} style={{ width: 94, height: 42, borderRadius: 12 }} />
              ))}
            </div>
          </div>
        ) : error ? (
          <ErrorState message={error} onRetry={reload} compact />
        ) : !slots?.length ? (
          <div className="slot-empty">
            <span className="slot-empty-icon"><CalendarX2 size={20} aria-hidden="true" /></span>
            <div className="slot-empty-copy">
              <strong>No open slots on {formatDate(activeDate)}</strong>
              <p>Try another day{emptyAction ? ' or join the waitlist below.' : '.'}</p>
            </div>
            {emptyAction}
          </div>
        ) : (
          <>
            <div className="slot-day-head">
              <strong>{formatDate(activeDate, { weekday: true, year: true })}</strong>
              <span className="muted">{slots.length} open {slots.length === 1 ? 'slot' : 'slots'}</span>
            </div>
            {groups.map((group) => (
              <div className="slot-group" key={group.key}>
                <span className="slot-group-label">
                  <group.icon size={14} aria-hidden="true" />
                  {group.label}
                </span>
                <div className="slot-grid">
                  {group.items.map((slot) => {
                    const selected = value === slot.startAt;
                    return (
                      <button
                        key={slot.startAt}
                        type="button"
                        className={cx('slot-btn', selected && 'is-selected')}
                        aria-pressed={selected}
                        onClick={() => onSelect?.(selected ? null : slot.startAt)}
                      >
                        {formatTime(slot.startAt)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
