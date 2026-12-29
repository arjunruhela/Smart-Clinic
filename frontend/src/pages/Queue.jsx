import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, CalendarDays, CheckCircle2, Clock3, DoorOpen, Hourglass, Info,
  ListOrdered, Plus, RefreshCw, Stethoscope, Timer, UserPlus, Users, Wifi, WifiOff,
} from 'lucide-react';
import { api } from '../api';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { useNow, useResource } from '../hooks/useResource';
import {
  formatDate, formatTime, formatDuration, pad2, todayStr,
} from '../lib/format';
import {
  Avatar, Badge, Button, EmptyState, ErrorState, Skeleton, SkeletonRows, cx,
} from '../components/ui';
import { ConsultationWorkspace } from '../components/ConsultationWorkspace';

function clock(startedAt, now) {
  if (!startedAt) return '00:00';
  const seconds = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}:${pad2(minutes % 60)}:${pad2(rest)}` : `${pad2(minutes)}:${pad2(rest)}`;
}

export default function Queue() {
  const { user } = useAuth();
  const { tick, connected } = useRealtime();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const isDoctor = user.role === 'doctor';
  const today = todayStr();

  const doctorsRes = useResource('/doctors?limit=100', { tick });
  const doctors = useMemo(
    () => [...(doctorsRes.data || [])].sort((a, b) => (a.user?.name || '').localeCompare(b.user?.name || '')),
    [doctorsRes.data],
  );

  const myDoctor = isDoctor
    ? doctors.find((doctor) => (doctor.user?._id || doctor.user) === (user._id || user.id))
    : null;
  const requestedId = searchParams.get('doctor');
  const activeDoctor = isDoctor
    ? myDoctor
    : (doctors.find((doctor) => doctor._id === requestedId) || doctors[0]);
  const doctorId = activeDoctor?._id;

  const queueRes = useResource(doctorId ? `/doctors/${doctorId}/queue` : null, { tick });
  const queue = queueRes.data;
  const current = queue?.current || null;
  const waiting = queue?.waiting || [];
  const now = useNow(1000, Boolean(current));

  const [startingId, setStartingId] = useState('');
  const [workspace, setWorkspace] = useState(null);

  const pickDoctor = (id) => {
    setSearchParams({ doctor: id }, { replace: true });
  };

  const startConsultation = async (entry) => {
    setStartingId(entry.appointmentId);
    try {
      await api(`/appointments/${entry.appointmentId}/start`, { method: 'POST' });
      toast.success('Consultation started', `${entry.patient?.name || 'Patient'} is now with you.`);
      queueRes.reload();
      setWorkspace(entry.appointmentId);
    } catch (error) {
      toast.error('Could not start the consultation', error.message);
      queueRes.reload();
    } finally {
      setStartingId('');
    }
  };

  if (doctorsRes.error && !doctorsRes.data) {
    return <div className="card card-pad"><ErrorState message={doctorsRes.error} onRetry={doctorsRes.reload} /></div>;
  }

  if (doctorsRes.loading && !doctorsRes.data) {
    return (
      <div className="stack-lg">
        <div className="card card-pad"><Skeleton style={{ height: 120, borderRadius: 18 }} /></div>
        <div className="queue-grid">
          <div className="card card-pad"><SkeletonRows rows={3} /></div>
          <div className="card card-pad"><SkeletonRows rows={4} /></div>
        </div>
      </div>
    );
  }

  if (!activeDoctor) {
    return (
      <div className="card card-pad">
        <EmptyState
          icon={Stethoscope}
          title={isDoctor ? 'No doctor profile is linked' : 'No doctors available yet'}
          description={isDoctor
            ? 'Ask an administrator to link your doctor profile to this account, then the live queue will appear here.'
            : 'Once an administrator adds an active doctor with working hours, their live queue will be shown here.'}
        />
      </div>
    );
  }

  const nextUp = waiting[0];
  const doctorName = activeDoctor.user?.name || 'Doctor';
  const isStaff = user.role === 'receptionist' || user.role === 'admin';

  return (
    <div className="queue-page stack-lg">
      {!isDoctor && (
        <section className="card card-pad queue-picker-card">
          <div className="card-head">
            <div className="card-head-title">
              <span className="card-head-icon"><Users size={17} aria-hidden="true" /></span>
              <div>
                <h3>Choose a doctor</h3>
                <p className="card-sub">Every doctor runs their own live queue. Pick one to follow along.</p>
              </div>
            </div>
            <Badge tone={connected ? 'green' : 'amber'} dot>{connected ? 'Realtime connected' : 'Reconnecting…'}</Badge>
          </div>
          <div className="queue-doc-row" role="tablist" aria-label="Doctors">
            {doctors.map((doctor) => {
              const active = doctor._id === doctorId;
              return (
                <button
                  key={doctor._id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={cx('queue-doc-chip', active && 'is-active')}
                  onClick={() => pickDoctor(doctor._id)}
                >
                  <Avatar name={doctor.user?.name || 'Doctor'} size="sm" />
                  <span>
                    <strong>{doctor.user?.name}</strong>
                    <small>{doctor.specialization}{doctor.room ? ` · Room ${doctor.room}` : ''}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="queue-hero card">
        <div className="queue-hero-main">
          <div className="queue-hero-doctor">
            <Avatar name={doctorName} size="lg" />
            <div>
              <span className="eyebrow">
                {connected ? <span className="live-dot" aria-hidden="true" /> : <WifiOff size={13} aria-hidden="true" />}
                {connected ? 'Live queue' : 'Queue · reconnecting'}
              </span>
              <h2>{doctorName}</h2>
              <p>
                {activeDoctor.specialization}
                {activeDoctor.room ? ` · Room ${activeDoctor.room}` : ''}
                {activeDoctor.clinic?.name ? ` · ${activeDoctor.clinic.name}` : ''}
              </p>
            </div>
          </div>
          <div className="queue-hero-side">
            <span className="queue-date"><CalendarDays size={15} aria-hidden="true" /> {formatDate(queue?.date || today, { weekday: true, year: true })}</span>
            <div className="queue-hero-actions">
              {isStaff && (
                <>
                  <Button variant="light" size="sm" icon={UserPlus} onClick={() => navigate(`/front-desk?walkin=${doctorId}`)}>
                    Add walk-in
                  </Button>
                  <Button variant="ghost-light" size="sm" icon={ListOrdered} onClick={() => navigate('/appointments')}>
                    Check in patients
                  </Button>
                </>
              )}
              <Button
                variant={isStaff ? 'ghost-light' : 'light'}
                size="sm"
                icon={RefreshCw}
                className={cx(queueRes.refreshing && 'is-spinning')}
                onClick={queueRes.reload}
              >
                Refresh
              </Button>
            </div>
          </div>
        </div>
        <div className="queue-hero-art" aria-hidden="true">
          <span className="hero-ring hero-ring-1" />
          <span className="hero-ring hero-ring-2" />
        </div>
      </section>

      <div className="queue-metrics">
        <div className={cx('queue-metric', current && 'is-violet')}>
          <span className="queue-metric-icon"><Stethoscope size={18} aria-hidden="true" /></span>
          <div>
            <span>In the room</span>
            <strong>{current ? current.patient.name : 'Room is free'}</strong>
            <small>{current ? (current.type === 'walk_in' ? 'Walk-in' : 'Scheduled') : 'Ready for the next patient'}</small>
          </div>
        </div>
        <div className={cx('queue-metric', waiting.length > 0 && 'is-amber')}>
          <span className="queue-metric-icon"><Users size={18} aria-hidden="true" /></span>
          <div>
            <span>Waiting now</span>
            <strong>{waiting.length} patient{waiting.length === 1 ? '' : 's'}</strong>
            <small>{waiting.length ? `${waiting.filter((entry) => entry.type === 'walk_in').length} walk-in` : 'Nobody in the waiting room'}</small>
          </div>
        </div>
        <div className="queue-metric is-teal">
          <span className="queue-metric-icon"><Hourglass size={18} aria-hidden="true" /></span>
          <div>
            <span>Next up</span>
            <strong>{nextUp ? nextUp.patient.name : '—'}</strong>
            <small>{nextUp ? `Token ${pad2(nextUp.position)} · estimated ${nextUp.estimatedWait.label}` : 'Queue is empty'}</small>
          </div>
        </div>
        <div className="queue-metric is-blue">
          <span className="queue-metric-icon"><Timer size={18} aria-hidden="true" /></span>
          <div>
            <span>Consultation time</span>
            <strong className="mono">{current ? clock(current.startedAt, now) : '00:00'}</strong>
            <small>{current ? `Started at ${formatTime(current.startedAt)}` : 'Timer starts with the visit'}</small>
          </div>
        </div>
      </div>

      {queueRes.error && !queue ? (
        <div className="card card-pad"><ErrorState message={queueRes.error} onRetry={queueRes.reload} /></div>
      ) : (
        <div className="queue-grid">
          <section className="card card-pad room-panel">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><DoorOpen size={17} aria-hidden="true" /></span>
                <div>
                  <h3>In the room</h3>
                  <p className="card-sub">The consultation happening right now</p>
                </div>
              </div>
              {current && <Badge tone="violet" dot>In progress</Badge>}
            </div>

            {queueRes.loading && !queue ? (
              <SkeletonRows rows={2} />
            ) : queueRes.error ? (
              <ErrorState message={queueRes.error} onRetry={queueRes.reload} compact />
            ) : !current ? (
              <EmptyState
                icon={current ? DoorOpen : CheckCircle2}
                tone="green"
                title="The room is free"
                description={waiting.length
                  ? 'Start the consultation for the next patient in line whenever they are ready.'
                  : 'When someone is checked in by the front desk, they will appear in the waiting room instantly.'}
              />
            ) : (
              <div className="room-card">
                <div className="room-patient">
                  <span className="room-avatar">
                    <Avatar name={current.patient.name} size="xl" />
                    <span className="room-live" aria-hidden="true" />
                  </span>
                  <div className="room-patient-copy">
                    <h3>{current.patient.name}</h3>
                    <div className="room-tags">
                      <Badge tone={current.type === 'walk_in' ? 'amber' : 'blue'}>
                        {current.type === 'walk_in' ? 'Walk-in' : 'Scheduled'}
                      </Badge>
                      {current.position == null && waiting.length > 0 && <Badge tone="slate">{waiting.length} waiting</Badge>}
                    </div>
                    <p className="muted small">
                      {current.type === 'walk_in' ? 'Joined the queue at ' : 'Checked in at '}
                      {formatTime(current.checkedInAt || current.startedAt)}
                      {' · '}Scheduled {formatTime(current.startAt)}
                    </p>
                  </div>
                </div>

                <div className="room-timer">
                  <span className="room-timer-label"><span className="live-dot" aria-hidden="true" /> Elapsed time</span>
                  <strong className="mono">{clock(current.startedAt, now)}</strong>
                  <small>Started at {formatTime(current.startedAt)}</small>
                </div>

                <div className="room-actions">
                  {isDoctor ? (
                    <>
                      <Button icon={Stethoscope} onClick={() => setWorkspace(current.appointmentId)}>
                        Open consultation
                      </Button>
                      <span className="muted small">Notes, prescription and completion live inside the consultation workspace.</span>
                    </>
                  ) : (
                    <>
                      <Badge tone="violet" dot>{doctorName} is consulting</Badge>
                      <span className="muted small">Patients can follow their position live from their own portal.</span>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="card card-pad waiting-panel">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><ListOrdered size={17} aria-hidden="true" /></span>
                <div>
                  <h3>Waiting room</h3>
                  <p className="card-sub">Ordered by check-in time · first come, first served</p>
                </div>
              </div>
              <Badge tone={waiting.length ? 'amber' : 'slate'} dot>{waiting.length} waiting</Badge>
            </div>

            {queueRes.loading && !queue ? (
              <SkeletonRows rows={4} />
            ) : waiting.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No one is waiting"
                description={isStaff
                  ? 'Check in arriving patients from the appointments board and they will join this queue instantly.'
                  : 'New check-ins will appear here automatically — no need to refresh.'}
                action={isStaff
                  ? <Button size="sm" variant="secondary" icon={CalendarDays} onClick={() => navigate('/appointments')}>Open appointments</Button>
                  : null}
              />
            ) : (
              <>
                <ol className="waiting-list">
                  {waiting.map((entry) => {
                    const isNext = entry.position === 1;
                    const canStart = isDoctor && isNext && !current;
                    return (
                      <li className={cx('waiting-item', isNext && 'is-next')} key={entry.appointmentId}>
                        <span className="waiting-token">
                          <small>Token</small>
                          {pad2(entry.position)}
                        </span>
                        <Avatar name={entry.patient.name} size="md" />
                        <div className="waiting-copy">
                          <div className="waiting-name">
                            <strong>{entry.patient.name}</strong>
                            {entry.type === 'walk_in' && <Badge tone="amber">Walk-in</Badge>}
                            {isNext && <Badge tone="teal" dot>Next up</Badge>}
                          </div>
                          <small>
                            <Clock3 size={13} aria-hidden="true" /> Checked in {formatTime(entry.checkedInAt || entry.queueOrderAt || entry.startAt)}
                            {' · '}Scheduled {formatTime(entry.startAt)}
                          </small>
                          <span className="waiting-est">
                            <Hourglass size={13} aria-hidden="true" /> Est. wait {entry.estimatedWait.label}
                          </span>
                        </div>
                        <div className="waiting-action">
                          {isDoctor ? (
                            isNext ? (
                              <Button
                                size="sm"
                                icon={Stethoscope}
                                disabled={Boolean(current) || Boolean(startingId)}
                                loading={startingId === entry.appointmentId}
                                title={current ? 'Complete the current consultation before starting the next' : undefined}
                                onClick={() => startConsultation(entry)}
                              >
                                Start
                              </Button>
                            ) : (
                              <span className="waiting-queued">Queued</span>
                            )
                          ) : (
                            <span className="waiting-pos">#{entry.position} in line</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
                <p className="queue-disclaimer">
                  <Info size={14} aria-hidden="true" />
                  {nextUp?.estimatedWait?.disclaimer || 'Estimates are approximate and based on recent consultation times.'}
                </p>
              </>
            )}
          </section>
        </div>
      )}

      {workspace && (
        <ConsultationWorkspace
          appointmentId={workspace}
          open
          onClose={() => setWorkspace(null)}
          onChanged={queueRes.reload}
        />
      )}
    </div>
  );
}
